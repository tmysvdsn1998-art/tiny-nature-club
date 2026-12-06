import { useEffect, useRef, useState } from 'react'
import { Camera, Image as ImageIcon, RotateCcw, Send } from 'lucide-react'
import { Btn, CategoryIcon, Chips, Panel, PhotoFrame, ScreenHeader, SectionLabel, Tag } from '../components'
import { DEMO_PHOTO } from '../data'
import { go } from '../router'
import { useApp } from '../state'
import { classify, type ClassifyOut } from '../api'

/** In-app camera only: there is deliberately no upload from the photo library. */
function CameraModal({ onClose, onCapture }: { onClose: () => void; onCapture: (dataUrl: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [shot, setShot] = useState<string | null>(null)

  useEffect(() => {
    let stream: MediaStream | null = null
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        stream = s
        if (video.current) video.current.srcObject = s
      })
      .catch(() => setError('Camera isn’t available here. Check permissions, or use the demo photo.'))
    if (!navigator.mediaDevices) setError('Camera isn’t available in this browser. Use the demo photo instead.')
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [])

  const capture = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    // Downscale so photos fit in local storage.
    const scale = Math.min(1, 900 / v.videoWidth)
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * scale)
    c.height = Math.round(v.videoHeight * scale)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    setShot(c.toDataURL('image/jpeg', 0.72))
  }

  return (
    <div className="camera">
      <ScreenHeader title="Camera" onClose={onClose} />
      <div className="camera-view">
        {error ? <p className="camera-error">{error}</p> : shot ? <img src={shot} alt="Your photo" /> : <video ref={video} autoPlay playsInline muted />}
      </div>
      <div className="camera-actions">
        {shot ? (
          <div className="row-2">
            <Btn icon={<RotateCcw size={14} />} onClick={() => setShot(null)}>
              Retake
            </Btn>
            <Btn variant="primary" onClick={() => onCapture(shot)}>
              Use photo
            </Btn>
          </div>
        ) : (
          <button className="shutter" onClick={capture} disabled={!!error} aria-label="Take photo" />
        )}
      </div>
    </div>
  )
}

export function Reflect() {
  const { state, actions } = useApp()
  const quest = state.quest
  const [photo, setPhoto] = useState<string | null>(null)
  const [demo, setDemo] = useState(false)
  const [camera, setCamera] = useState(false)
  const [journal, setJournal] = useState('')
  const [shareJournal, setShareJournal] = useState(false) // journals stay private unless you choose to share
  const [minutes, setMinutes] = useState<number | undefined>(15)
  const [locMode, setLocMode] = useState<'none' | 'place'>(quest?.destination ? 'place' : 'none')
  const [place, setPlace] = useState(quest?.destination?.name.replace(/ \(demo\)$/, '') ?? '')
  const [check, setCheck] = useState<ClassifyOut | 'loading' | null>(null)

  // Photo check: ask the backend's MobileCLIP model; fall back to a labelled demo answer.
  useEffect(() => {
    if (!photo || !quest) return setCheck(null)
    let live = true
    setCheck('loading')
    classify(photo, quest.prompt, quest.category, quest.targets ?? [])
      .then((r) => live && setCheck(r))
      .catch(() => live && setCheck({ mode: 'demo', verdict: 'likely', score: 1, outdoors: null, message: 'Looks like it broadly matches the prompt.', model: null }))
    return () => {
      live = false
    }
  }, [photo, quest])
  const [tree, setTree] = useState<string>('none')
  const [newTree, setNewTree] = useState('')

  if (!quest || quest.status !== 'active') {
    return (
      <div className="screen">
        <ScreenHeader title="Reflect & post" onBack />
        <div className="screen-body">
          <p className="body">No active quest right now.</p>
          <Btn variant="primary" onClick={() => go('today')}>
            Pick a quest
          </Btn>
        </div>
      </div>
    )
  }

  const approved = state.friends.filter((f) => f.status === 'approved').length
  const isTreeQuest = quest.category === 'nature'
  const suggestedTree = quest.needsTree ? state.trees[0] : undefined

  const submit = () => {
    if (!photo) return
    actions.post({
      photo,
      demoPhoto: demo,
      journal,
      shareJournal,
      minutes,
      place: locMode === 'place' ? place : undefined,
      treeId: tree !== 'none' && tree !== 'new' ? tree : undefined,
      newTreeName: tree === 'new' ? newTree : undefined,
    })
    go('done')
  }

  return (
    <div className="screen">
      <ScreenHeader title="Reflect & post" onBack />
      <div className="screen-body stack">
        <Panel className="prompt-banner">
          <CategoryIcon id={quest.category} />
          <span className="strong">{quest.prompt}</span>
        </Panel>

        <PhotoFrame src={photo ?? undefined} label={demo ? 'Demo photo' : undefined}>
          <div className="photo-empty">
            <Camera size={22} />
            <span>A new photo, taken now</span>
          </div>
        </PhotoFrame>

        <div className="row-2">
          <Btn small icon={<Camera size={14} />} onClick={() => setCamera(true)}>
            {photo && !demo ? 'Retake' : 'Take photo'}
          </Btn>
          <Btn
            small
            icon={<ImageIcon size={14} />}
            onClick={() => {
              setPhoto(DEMO_PHOTO[quest.category])
              setDemo(true)
            }}
          >
            Demo photo
          </Btn>
        </div>

        {photo && check && (
          <Panel tone={check !== 'loading' && check.mode === 'model' && check.verdict === 'unlikely' ? 'yellow' : 'grey'} className="stack-s">
            {check === 'loading' ? (
              <p className="small loading-dots">Checking your photo</p>
            ) : (
              <>
                <div className="check-head">
                  <Tag>{check.mode === 'model' ? 'AI photo check' : 'Demo AI suggestion'}</Tag>
                  {check.mode === 'model' && <span className={`verdict verdict-${check.verdict}`}>{check.verdict === 'likely' ? 'Match' : check.verdict === 'possible' ? 'Maybe' : 'Not sure'}</span>}
                </div>
                <p className="small">{check.message}</p>
                {check.mode === 'model' && (
                  <div className="meter" aria-label={`Match ${Math.round(check.score * 100)}%`}>
                    <span style={{ width: `${Math.max(4, Math.round(check.score * 100))}%` }} />
                  </div>
                )}
              </>
            )}
            {suggestedTree && (
              <p className="small">
                This might be <b>{suggestedTree.name}</b>.{' '}
                <button className="link" onClick={() => setTree(suggestedTree.id)}>
                  Use this label
                </button>
              </p>
            )}
            <p className="tiny muted">{check !== 'loading' && check.model ? `Checked on our server by ${check.model}. ` : ''}A suggestion only. No face recognition.</p>
          </Panel>
        )}

        <div>
          <SectionLabel>Journal</SectionLabel>
          <p className="body strong">{quest.journalPrompt}</p>
          <input className="input underline" placeholder="One line is plenty (or skip)" value={journal} maxLength={140} onChange={(e) => setJournal(e.target.value)} />
          <label className="check">
            <input type="checkbox" checked={shareJournal} onChange={(e) => setShareJournal(e.target.checked)} /> Add to my post
          </label>
        </div>

        <div>
          <SectionLabel>Minutes outside</SectionLabel>
          <Chips
            value={minutes}
            onChange={setMinutes}
            options={[
              { id: 5, label: '5' },
              { id: 15, label: '15' },
              { id: 30, label: '30' },
              { id: 60, label: '60+' },
            ]}
          />
        </div>

        {(isTreeQuest || state.trees.length > 0) && (
          <div>
            <SectionLabel>Same tree?</SectionLabel>
            <Chips
              value={tree}
              onChange={setTree}
              options={[{ id: 'none', label: 'No' }, ...state.trees.map((t) => ({ id: t.id, label: t.name })), { id: 'new', label: '+ New tree' }]}
            />
            {tree === 'new' && <input className="input" placeholder="e.g. Big oak by the station" value={newTree} onChange={(e) => setNewTree(e.target.value)} />}
            <p className="tiny muted">Tree labels are private. Only you see them, in your Journal.</p>
          </div>
        )}

        <div>
          <SectionLabel>Location</SectionLabel>
          <Chips
            value={locMode}
            onChange={setLocMode}
            options={[
              { id: 'none', label: 'No location' },
              { id: 'place', label: 'General place' },
            ]}
          />
          {locMode === 'place' && <input className="input" placeholder="e.g. Botanic Gardens" value={place} onChange={(e) => setPlace(e.target.value)} />}
        </div>

        <p className="small muted audience">
          Visible to your {approved} approved friends. Location: {locMode === 'place' && place.trim() ? place.trim() : 'none'}. Exact coordinates are never shared.
        </p>
      </div>
      <div className="screen-footer">
        <Btn variant="primary" icon={<Send size={14} />} onClick={submit} disabled={!photo || (tree === 'new' && !newTree.trim())}>
          Post to friends
        </Btn>
      </div>

      {camera && (
        <CameraModal
          onClose={() => setCamera(false)}
          onCapture={(d) => {
            setPhoto(d)
            setDemo(false)
            setCamera(false)
          }}
        />
      )}
    </div>
  )
}
