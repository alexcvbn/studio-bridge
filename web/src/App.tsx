import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Blocks, FolderTree, Moon, PanelLeftClose, PanelLeftOpen, PenLine, Radio, Sun, TriangleAlert, Users } from 'lucide-react'
import './App.css'
import { ChatStrip } from './features/chat/ChatStrip'
import { CodeTab } from './features/code/CodeTab'
import { PlanTab } from './features/plan/PlanTab'
import { useCanvases } from './features/plan/store'
import { ConnectionPanel } from './shared/ConnectionPanel'
import { initials, setMyName, setWhere, useMe, usePeers } from './shared/me'
import { useSyncAccess, useSyncStatus } from './shared/sync'
import { describeSync } from './shared/syncAccess'
import { setTheme, useTheme } from './shared/theme'

type Tab = 'plan' | 'code'
const CANVAS_KEY = 'studio-bridge.canvas'
const SIDE_KEY = 'studio-bridge.sideOpen'

function rememberedSide(): boolean {
  try {
    return localStorage.getItem(SIDE_KEY) !== 'false'
  } catch {
    return true
  }
}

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
  const theme = useTheme()
  // 왼쪽 목록(캔버스·묶음)을 접고 펴기. 고른 값은 이 브라우저에 기억한다.
  const [sideOpen, setSideOpen] = useState(rememberedSide)
  const toggleSide = useCallback(
    () =>
      setSideOpen((open) => {
        try {
          localStorage.setItem(SIDE_KEY, String(!open))
        } catch {
          // 기억하지 못해도 지금 화면에서는 바뀐다.
        }
        return !open
      }),
    [],
  )
  // Ctrl+\ (Mac은 ⌘+\)로도 접고 편다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault()
        toggleSide()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleSide])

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

  const placeName = (p: (typeof peers)[number]) =>
    p.tab === 'code' ? '코드 트리' : (canvases.find((c) => c.id === p.canvas)?.name ?? '기획방')

  return (
    <div className="app" data-tab={tab} data-side={sideOpen ? 'open' : 'closed'}>

      <nav className="activity" aria-label="화면">
        <button
          className="rail-logo"
          title={sideOpen ? '목록 접기 (Ctrl+\\)' : '목록 펴기 (Ctrl+\\)'}
          aria-label={sideOpen ? '목록 접기' : '목록 펴기'}
          aria-expanded={sideOpen}
          onClick={toggleSide}
        >
          <Blocks className="rail-logo-mark" aria-hidden />
          {sideOpen ? <PanelLeftClose className="rail-logo-hover" aria-hidden /> : <PanelLeftOpen className="rail-logo-hover" aria-hidden />}
        </button>
        <button aria-pressed={tab === 'plan'} title="기획방" aria-label="기획방" onClick={() => setTab('plan')}>
          <PenLine />
        </button>
        <button aria-pressed={tab === 'code'} title="코드 트리" aria-label="코드 트리" onClick={() => setTab('code')}>
          <FolderTree />
        </button>
        <i className="activity-gap" />
        <button
          title={theme === 'dark' ? '밝은 테마로 바꾸기' : '어두운 테마로 바꾸기'}
          aria-label={theme === 'dark' ? '밝은 테마로 바꾸기' : '어두운 테마로 바꾸기'}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          {theme === 'dark' ? <Sun /> : <Moon />}
        </button>
        <ConnectionPanel />
      </nav>

      <div className="side-brand" aria-hidden={!sideOpen}>
        <b>Studio Bridge</b>
        <button className="icon" title="목록 접기 (Ctrl+\)" aria-label="목록 접기" tabIndex={sideOpen ? 0 : -1} onClick={toggleSide}>
          <PanelLeftClose />
        </button>
      </div>

      <main className="stage">
        {tab === 'plan' ? (
          <PlanTab canvasId={canvas?.id ?? null} onOpenCanvas={openCanvas} onOpenGroup={openGroup} />
        ) : (
          <CodeTab groupId={groupId} onChooseGroup={setGroupId} onOpenCanvas={openCanvas} />
        )}
      </main>

      {canvas && <ChatStrip key={canvas.id} canvasId={canvas.id} canvasName={canvas.name} />}

      <footer className="statusbar" data-tone={sync.tone}>
        <span className="status-remote" title="실시간 연결">
          {sync.tone === 'fail' ? <TriangleAlert aria-hidden /> : <Radio aria-hidden />} {sync.text}
        </span>
        {sync.tone === 'fail' && <span role="alert">지금 바꾼 내용은 다른 사람에게 보이지 않습니다</span>}
        <i className="status-gap" />
        {peers.length > 0 && (
          <span className="people" aria-label="같이 보고 있는 사람">
            {peers.map((p) => (
              <span key={p.clientId} className="avatar" style={{ background: p.user.color }} title={`${p.user.name} · ${placeName(p)} 보는 중`}>
                {initials(p.user.name)}
              </span>
            ))}
          </span>
        )}
        <span title={peers.map((p) => `${p.user.name} · ${placeName(p)}`).join('\n') || '혼자 보는 중'}>
          <Users aria-hidden /> {peers.length + 1}명 접속
        </span>
        <span title="내 이름 (설정에서 바꿉니다)">
          <i className="dot" style={{ background: me.color }} /> {me.name || '이름 없음'}
        </span>
      </footer>

      {me.name === '' && <NamePrompt />}
    </div>
  )
}
