import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Blocks, FileText, Moon, PanelBottom, PanelLeft, PanelLeftClose, PanelLeftOpen, PanelRight, PenLine, Radio, Sun, TriangleAlert, Users } from 'lucide-react'
import './App.css'
import { ChatStrip } from './features/chat/ChatStrip'
import { PlanTab } from './features/plan/PlanTab'
import { useCanvases } from './features/plan/store'
import { SpecTab } from './features/spec/SpecTab'
import type { SpecSource } from './features/spec/specStore'
import { ConnectionPanel } from './shared/ConnectionPanel'
import { initials, setMyName, setWhere, useMe, usePeers } from './shared/me'
import { useSyncAccess, useSyncStatus } from './shared/sync'
import { describeSync } from './shared/syncAccess'
import { setTheme, useTheme } from './shared/theme'
import { shortcut } from './shared/keys'

export interface FocusTarget {
  canvasId: string
  itemId: string | null
  messageId?: string | null
  text?: string
  seq: number
}

type Tab = 'plan' | 'spec'
const CANVAS_KEY = 'studio-bridge.canvas'
const SIDE_KEY = 'studio-bridge.sideOpen'
const CHAT_KEY = 'studio-bridge.chatDock'

/** 채팅을 어디에 둘지: 에디터 아래, 오른쪽 패널, 또는 숨김 */
export type ChatDock = 'bottom' | 'right' | 'hidden'
const rememberedChat = (): { dock: ChatDock; last: 'bottom' | 'right' } => {
  try {
    const v = localStorage.getItem(CHAT_KEY) ?? ''
    const [dock, last] = v.split(':')
    const okLast = last === 'right' ? 'right' : 'bottom'
    return { dock: dock === 'right' || dock === 'hidden' ? dock : 'bottom', last: dock === 'right' ? 'right' : okLast }
  } catch {
    return { dock: 'bottom', last: 'bottom' }
  }
}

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
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null)
  const focusSeq = useRef(0)
  const canvases = useCanvases()
  const me = useMe()
  const peers = usePeers()
  const sync = describeSync(useSyncStatus(), useSyncAccess())
  const theme = useTheme()
  // 왼쪽 목록(캔버스·기능)을 접고 펴기. 고른 값은 이 브라우저에 기억한다.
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
  // 채팅 자리: 아래 · 오른쪽 · 숨김. 숨겼다가 다시 열면 마지막 자리로 돌아간다.
  const [chat, setChat] = useState(rememberedChat)
  const placeChat = useCallback((dock: ChatDock) => {
    setChat((cur) => {
      const next = { dock, last: dock === 'hidden' ? cur.last : dock }
      try {
        localStorage.setItem(CHAT_KEY, `${next.dock}:${next.last}`)
      } catch {
        // 기억하지 못해도 지금 화면에서는 바뀐다.
      }
      return next
    })
  }, [])
  /** 아래·오른쪽 버튼: 이미 그 자리에 있으면 숨기고, 아니면 그 자리로 옮긴다 */
  const toggleChat = useCallback(
    (dock: 'bottom' | 'right') => placeChat(chat.dock === dock ? 'hidden' : dock),
    [chat.dock, placeChat],
  )

  // Ctrl+\ (Mac은 ⌘+\)로 목록을, Ctrl+J (⌘+J)로 채팅을 접고 편다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.key === '\\') {
        e.preventDefault()
        toggleSide()
      } else if (e.key.toLowerCase() === 'j' && !e.shiftKey) {
        e.preventDefault()
        placeChat(chat.dock === 'hidden' ? chat.last : 'hidden')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleSide, placeChat, chat])

  // 기억해 둔 캔버스가 지워졌으면 첫 캔버스를 연다.
  const canvas = canvases.find((c) => c.id === canvasId) ?? canvases[0] ?? null

  useEffect(() => {
    setWhere(tab, canvas?.id ?? null)
  }, [tab, canvas?.id])

  const openCanvas = (id: string) => {
    setCanvasId(id)
    setTab('plan')
    setFocusTarget(null)
    try {
      localStorage.setItem(CANVAS_KEY, id)
    } catch {
      // 기억하지 못해도 이번 화면에서는 열린다.
    }
  }

  const openSource = (source: SpecSource) => {
    setCanvasId(source.canvas)
    setTab('plan')
    try {
      localStorage.setItem(CANVAS_KEY, source.canvas)
    } catch {
      // 기억하지 못해도 이번 화면에서는 열린다.
    }
    // 채팅 근거인데 채팅을 숨겨 두었으면 마지막 자리로 다시 연다.
    if (!source.item && chat.dock === 'hidden') placeChat(chat.last)
    focusSeq.current += 1
    setFocusTarget({
      canvasId: source.canvas,
      itemId: source.item,
      messageId: source.message ?? null,
      text: source.text,
      seq: focusSeq.current,
    })
  }

  const clearFocus = useCallback((seq: number) => {
    setFocusTarget((cur) => (cur?.seq === seq ? null : cur))
  }, [])

  const placeName = (p: (typeof peers)[number]) =>
    p.tab === 'spec' ? '명세' : (canvases.find((c) => c.id === p.canvas)?.name ?? '기획방')

  return (
    <div className="app" data-tab={tab} data-side={sideOpen ? 'open' : 'closed'} data-chat={canvas ? chat.dock : 'hidden'}>

      <nav className="activity" aria-label="화면">
        <button
          className="rail-logo"
          title={`${sideOpen ? '목록 접기' : '목록 펴기'} (${shortcut('\\')})`}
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
        <button aria-pressed={tab === 'spec'} title="명세" aria-label="명세" onClick={() => setTab('spec')}>
          <FileText />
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
        <button className="icon" title={`목록 접기 (${shortcut('\\')})`} aria-label="목록 접기" tabIndex={sideOpen ? 0 : -1} onClick={toggleSide}>
          <PanelLeftClose />
        </button>
      </div>

      <main className="stage">
        <div className="layout-toggles" role="toolbar" aria-label="화면 배치">
          <button
            type="button"
            aria-pressed={sideOpen}
            title={`${sideOpen ? '왼쪽 목록 접기' : '왼쪽 목록 펴기'} (${shortcut('\\')})`}
            aria-label="왼쪽 목록"
            onClick={toggleSide}
          >
            <PanelLeft />
          </button>
          <button
            type="button"
            aria-pressed={chat.dock === 'bottom'}
            disabled={!canvas}
            title={chat.dock === 'bottom' ? `채팅 숨기기 (${shortcut('J')})` : '채팅을 아래에 두기'}
            aria-label="채팅 아래에"
            onClick={() => toggleChat('bottom')}
          >
            <PanelBottom />
          </button>
          <button
            type="button"
            aria-pressed={chat.dock === 'right'}
            disabled={!canvas}
            title={chat.dock === 'right' ? `채팅 숨기기 (${shortcut('J')})` : '채팅을 오른쪽에 두기'}
            aria-label="채팅 오른쪽에"
            onClick={() => toggleChat('right')}
          >
            <PanelRight />
          </button>
        </div>
        {tab === 'plan' ? (
          <PlanTab
            canvasId={canvas?.id ?? null}
            onOpenCanvas={openCanvas}
            focusTarget={focusTarget}
            onFocusConsumed={clearFocus}
          />
        ) : (
          <SpecTab onOpenSource={openSource} />
        )}
      </main>

      {canvas && chat.dock !== 'hidden' && (
        <ChatStrip
          key={canvas.id}
          canvasId={canvas.id}
          canvasName={canvas.name}
          dock={chat.dock}
          onDock={placeChat}
          focusTarget={focusTarget}
          onFocusConsumed={clearFocus}
        />
      )}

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
