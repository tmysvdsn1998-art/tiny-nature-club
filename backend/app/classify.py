"""Photo check: does the photo plausibly answer the prompt, and was it taken outdoors?

Zero-shot with MobileCLIP2 (open_clip). The result is a suggestion shown to the user;
it never blocks posting.
"""
import io
import logging
import threading
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

from . import settings
from .ratelimit import rate_limit

log = logging.getLogger("tnc.classify")
router = APIRouter(prefix="/api", tags=["classify"])

# Short descriptions of what each category usually looks like. Used as gentle distractors:
# a sky photo should beat "a photo of a pet", but trees in a sky photo are fine.
CATEGORY_TEXTS = {
    "nature": ["a photo of a tree", "a photo of leaves", "a photo of plants"],
    "sky": ["a photo of the sky", "a photo of clouds"],
    "pets": ["a photo of a dog", "a photo of a cat"],
    "friends": ["a photo of people outdoors"],
    "movement": ["a photo of a path or trail", "a photo of a running track"],
    "location": ["a photo of a building or landmark"],
}
# Outdoor scene categories overlap (a tree photo shows sky; a walk passes trees), so they
# don't count against each other. Pets and people are distinct enough to compete.
SCENERY = {"nature", "sky", "movement", "location"}


def distractor_categories(category: str) -> list[str]:
    if category in SCENERY:
        return [c for c in CATEGORY_TEXTS if c not in SCENERY]
    return [c for c in CATEGORY_TEXTS if c != category]


NEGATIVES = [
    "a photo of a room indoors",
    "a screenshot of a phone or computer screen",
    "a photo of food on a plate",
    "a photo of a document with text",
    "a dark blurry photo",
]
PLACE_TEXTS = ["a photo taken outdoors", "a photo taken indoors", "a screenshot of a screen"]


class ClassifyOut(BaseModel):
    mode: Literal["model", "demo"]
    verdict: Literal["likely", "possible", "unlikely"]
    score: float
    outdoors: float | None
    message: str
    model: str | None = None


class _Clip:
    def __init__(self) -> None:
        self.state: Literal["off", "loading", "ready", "unavailable"] = "off" if settings.CLIP_MODEL.lower() == "off" else "loading"
        self.error: str | None = None
        self._lock = threading.Lock()
        self.model = self.preprocess = self.tokenizer = None
        self._text_cache: dict[str, object] = {}

    def load(self) -> None:
        if self.state == "off":
            return
        with self._lock:
            if self.model is not None:
                return
            try:
                import open_clip
                import torch

                torch.set_num_threads(max(1, min(4, torch.get_num_threads())))
                model, _, preprocess = open_clip.create_model_and_transforms(settings.CLIP_MODEL, pretrained=settings.CLIP_PRETRAINED)
                try:  # MobileCLIP image towers are faster after reparameterisation
                    from timm.utils import reparameterize_model

                    model = reparameterize_model(model.eval())
                except Exception:  # noqa: BLE001
                    pass
                self.model, self.preprocess = model.eval(), preprocess
                self.tokenizer = open_clip.get_tokenizer(settings.CLIP_MODEL)
                self.state = "ready"
                log.info("Loaded %s (%s)", settings.CLIP_MODEL, settings.CLIP_PRETRAINED)
            except Exception as e:  # noqa: BLE001
                self.state, self.error = "unavailable", str(e)
                log.warning("Photo check model unavailable, using demo answers: %s", e)

    def load_in_background(self) -> None:
        if self.state == "loading":
            threading.Thread(target=self.load, daemon=True).start()

    def _texts(self, texts: list[str]):
        import torch

        if len(self._text_cache) > 512:  # prompts come from clients, so keep the cache bounded
            self._text_cache.clear()
        missing = [t for t in texts if t not in self._text_cache]
        if missing:
            with torch.no_grad():
                emb = self.model.encode_text(self.tokenizer(missing))
                emb = emb / emb.norm(dim=-1, keepdim=True)
            for t, e in zip(missing, emb):
                self._text_cache[t] = e
        return torch.stack([self._text_cache[t] for t in texts])

    def score(self, img: Image.Image, targets: list[str], category: str) -> tuple[float, float]:
        import torch

        others = [t for c in distractor_categories(category) for t in CATEGORY_TEXTS[c] if t not in targets]
        labels = targets + others + NEGATIVES
        with torch.no_grad():
            ie = self.model.encode_image(self.preprocess(img).unsqueeze(0))
            ie = ie / ie.norm(dim=-1, keepdim=True)
            scale = self.model.logit_scale.exp()
            p = (scale * ie @ self._texts(labels).T).softmax(-1)[0]
            match = float(p[: len(targets)].sum())
            q = (scale * ie @ self._texts(PLACE_TEXTS).T).softmax(-1)[0]
        return match, float(q[0])


clip = _Clip()


def verdict_for(score: float) -> Literal["likely", "possible", "unlikely"]:
    if score >= 0.5:
        return "likely"
    if score >= 0.15:
        return "possible"
    return "unlikely"


MESSAGES = {
    "likely": "Looks like it matches the prompt.",
    "possible": "Might match the prompt. Hard to tell from the photo.",
    "unlikely": "This doesn’t look much like the prompt. You can still post it.",
}


@router.post("/classify", response_model=ClassifyOut, dependencies=[Depends(rate_limit("classify", 20))])
async def classify(
    file: UploadFile = File(...),
    prompt: str = Form(..., max_length=200),
    category: str = Form("nature"),
    targets: list[str] = Form(default=[]),
):
    raw = await file.read(settings.MAX_UPLOAD_BYTES + 1)
    if len(raw) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Photo is too large (max 4 MB)")
    try:
        img = Image.open(io.BytesIO(raw)).convert("RGB")
    except (UnidentifiedImageError, OSError):
        raise HTTPException(415, "That isn't an image")
    targets = [t.strip()[:120] for t in targets if t.strip()][:6] or CATEGORY_TEXTS.get(category, ["a photo taken outdoors"])

    if clip.state != "ready":
        return ClassifyOut(
            mode="demo",
            verdict="likely",
            score=1.0,
            outdoors=None,
            message="Looks like it broadly matches the prompt." + (" (Model still loading.)" if clip.state == "loading" else ""),
        )
    import anyio

    score, outdoors = await anyio.to_thread.run_sync(clip.score, img, targets, category)
    verdict = verdict_for(score)
    message = MESSAGES[verdict]
    if outdoors < 0.4:
        message += " It looks like it was taken indoors."
    return ClassifyOut(mode="model", verdict=verdict, score=round(score, 3), outdoors=round(outdoors, 3), message=message, model=settings.CLIP_MODEL)
