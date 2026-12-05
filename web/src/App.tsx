import { useEffect, useState, type FormEvent } from 'react'
import { FolderTree, PenLine } from 'lucide-react'
import './App.css'
import { ChatStrip } from './features/chat/ChatStrip'
import { CodeTab } from './features/code/CodeTab'
import { PlanTab } from './features/plan/PlanTab'
import { useCanvases } from './features/plan/store'
import { ConnectionPanel } from './shared/ConnectionPanel'
import { initials, setMyName, setWhere, useMe, usePeers } from './shared/me'
import { useSyncAccess, useSyncStatus } from './shared/sync'
import { describeSync } from './shared/syncAccess'

type Tab = 'plan' | 'code'
const CANVAS_KEY = 'studio-bridge.canvas'

function remembered(): string | null {
  try {
    return localStorage.getItem(CANVAS_KEY)
  } catch {
    return null
  }
}

function NamePrompt() {
  const [name, setName] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) setMyName(name)
  }
  return (
    <div className="name-prompt" role="dialog" aria-label="이름 입력">
      <form onSubmit={submit}>
        <h2>이름을 알려 주세요</h2>
        <p>코멘트와 채팅, 커서 옆에 이 이름이 보입니다. 나중에 설정에서 바꿀 수 있습니다.</p>
        <input autoFocus value={name} maxLength={20} placeholder="예: 재민" aria-label="내 이름" onChange={(e) => setName(e.target.value)} />
        <button className="primary" type="submit" disabled={name.trim() === ''}>
          시작
        </button>
      </form>
    </div>
  )
}

export default function App() {
  const [tab, setTab] = useState<Tab>('plan')
  const [canvasId, setCanvasId] = useState<string | null>(remembered)
  const [groupId, setGroupId] = useState<string | null>(null)
  const canvases = useCanvases()
  const me = useMe()
  const peers = usePeers()
  const sync = describeSync(useSyncStatus(), useSyncAccess())

  // 기억해 둔 캔버스가 지워졌으면 첫 캔버스를 연다.
  const canvas = canvases.find((c) => c.id === canvasId) ?? canvases[0] ?? null

  useEffect(() => {
    setWhere(tab, canvas?.id ?? null)
  }, [tab, canvas?.id])

  const openCanvas = (id: string) => {
    setCanvasId(id)
    setTab('plan')
    try {
      localStorage.setItem(CANVAS_KEY, id)
    } catch {
      // 기억하지 못해도 이번 화면에서는 열린다.
    }
  }
  const openGroup = (id: string | null) => {
    setGroupId(id)
    setTab('code')
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1>Studio Bridge</h1>
        <nav className="tabs" aria-label="화면">
          <button aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>
            <PenLine /> 기획방
          </button>
          <button aria-pressed={tab === 'code'} onClick={() => setTab('code')}>
            <FolderTree /> 코드 트리
          </button>
        </nav>
        {sync.tone === 'fail' && (
          <p className="topbar-alert" role="alert">
            {sync.text} · 지금 바꾼 내용은 다른 사람에게 보이지 않습니다
          </p>
        )}
        <div className="people" aria-label="같이 보고 있는 사람">
          {peers.map((p) => (
            <span
              key={p.clientId}
              className="avatar"
              style={{ background: p.user.color }}
              title={`${p.user.name} · ${p.tab === 'code' ? '코드 트리' : (canvases.find((c) => c.id === p.canvas)?.name ?? '기획방')} 보는 중`}
            >
              {initials(p.user.name)}
            </span>
          ))}
          <span className="avatar me" style={{ background: me.color }} title={`${me.name || '이름 없음'} (나)`}>
            {initials(me.name)}
          </span>
        </div>
        <ConnectionPanel />
      </header>

      <main className="stage">
        {tab === 'plan' ? (
          <PlanTab canvasId={canvas?.id ?? null} onOpenCanvas={openCanvas} onOpenGroup={openGroup} />
        ) : (
          <CodeTab groupId={groupId} onChooseGroup={setGroupId} onOpenCanvas={openCanvas} />
        )}
      </main>

      {canvas && <ChatStrip key={canvas.id} canvasId={canvas.id} canvasName={canvas.name} />}
      {me.name === '' && <NamePrompt />}
    </div>
  )
}
