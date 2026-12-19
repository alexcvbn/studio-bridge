import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Copy, KeyRound, Plus, RefreshCw, Settings, Trash2, User, X } from 'lucide-react'
import { AgentConnect } from './AgentConnect'
import { apiFetch, getTeamKey, makeTeamKey, saveTeamKey } from './connection'
import { desktop } from './desktop'
import { setMyName, useMe } from './me'
import { useSyncAccess, useSyncStatus } from './sync'
import { describeSync } from './syncAccess'

/**
 * 설정: 내 이름, 서버·실시간 연결 상태, 팀 키 (+ 데스크톱 앱에서는 AI 에이전트).
 * 액티비티 바 맨 아래에 톱니바퀴와 상태 점만 둔다. 점 색: 초록 = 모두 연결, 노랑 = 확인 중, 빨강 = 하나라도 실패.
 * 서버 주소는 고르지 않는다. 앱은 항상 팀 서버 하나에 붙고, 팀 키가 곧 팀(방)이다.
 * 팀장은 "새 팀 만들기"로 키를 만들어 팀원에게 전하고, 팀원은 그 키를 넣는다.
 * 저장된 팀 키 값은 화면에 다시 보여주지 않는다. (복사만 된다)
 */

type Check =
  | { phase: 'checking' }
  | { phase: 'ok'; mode: 'shared' | 'local' }
  | { phase: 'key'; message: string } // 401: 키 필요·틀림
  | { phase: 'fail'; message: string } // 서버 꺼짐·403·그 밖의 오류

const TONE_COLOR = { ok: 'var(--ok)', wait: 'var(--warn)', fail: 'var(--danger)' } as const
type Tone = keyof typeof TONE_COLOR

const DOWN = '서버에 연결할 수 없습니다. 서버 실행 상태를 확인하세요.'

async function checkServer(): Promise<Check> {
  try {
    const health = await fetch('/api/health')
    // Vite가 서버에 닿지 못하면 502 등 5xx를 돌려준다.
    if (!health.ok) return { phase: 'fail', message: `${DOWN} (${health.status})` }
  } catch {
    return { phase: 'fail', message: DOWN }
  }
  let res: Response
  try {
    res = await apiFetch('/api/projects/studio-bridge/access')
  } catch {
    return { phase: 'fail', message: '서버에 연결할 수 없습니다.' }
  }
  const body = await res.json().catch(() => null)
  if (res.ok && (body?.mode === 'shared' || body?.mode === 'local')) {
    return { phase: 'ok', mode: body.mode }
  }
  const message: string = body?.detail?.message ?? `요청에 실패했습니다. (${res.status})`
  if (res.status === 401) return { phase: 'key', message }
  return { phase: 'fail', message }
}

export function ConnectionPanel() {
  const [check, setCheck] = useState<Check>({ phase: 'checking' })
  const sync = useSyncStatus()
  const access = useSyncAccess()
  const me = useMe()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLElement>(null)
  const [keyInput, setKeyInput] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  // 방금 만든 새 팀 키. 팀원에게 전할 수 있게 저장하기 전까지 보여 준다.
  const [newKey, setNewKey] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const hasKey = getTeamKey() !== ''

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(null), 1800)
    } catch {
      setSaveError('복사하지 못했습니다. 키를 직접 선택해 복사하세요.')
    }
  }

  const startNewTeam = (event: FormEvent) => {
    event.preventDefault()
    if (!newKey) return
    if (!saveTeamKey(newKey)) {
      setSaveError('이 브라우저에 키를 저장하지 못했습니다. 브라우저의 사이트 데이터 설정을 확인하세요.')
      return
    }
    location.reload()
  }

  const applyResult = useCallback((result: Check) => {
    setCheck(result)
    if (result.phase === 'key') setOpen(true)
  }, [])

  const runCheck = useCallback(async () => {
    setCheck({ phase: 'checking' })
    applyResult(await checkServer())
  }, [applyResult])

  useEffect(() => {
    // 첫 화면에서 바로 확인한다. 처음 상태가 이미 '확인 중'이라 결과만 반영한다.
    let alive = true
    void checkServer().then((result) => {
      if (alive) applyResult(result)
    })
    return () => {
      alive = false
    }
  }, [applyResult])

  // 설정 창 밖을 누르거나 Esc를 누르면 닫는다.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!saveTeamKey(keyInput)) {
      // 입력값은 그대로 두고 실패를 알린다.
      setSaveError('이 브라우저에 키를 저장하지 못했습니다. 브라우저의 사이트 데이터 설정을 확인하세요.')
      return
    }
    // 실시간 연결은 연결할 때의 키를 쓰므로 새 키로 다시 연결하려고 새로고침한다.
    location.reload()
  }

  const clear = () => {
    if (!saveTeamKey('')) {
      setSaveError('저장된 키를 지우지 못했습니다.')
      return
    }
    location.reload()
  }

  const summary =
    check.phase === 'checking'
      ? '확인 중…'
      : check.phase === 'ok'
        ? check.mode === 'shared'
          ? '공유 모드'
          : '로컬 모드'
        : check.phase === 'key'
          ? '팀 키 필요'
          : '연결 실패'
  const serverTone: Tone = check.phase === 'ok' ? 'ok' : check.phase === 'checking' ? 'wait' : 'fail'
  const syncInfo = describeSync(sync, access)
  const syncTone: Tone = syncInfo.tone === 'ok' ? 'ok' : syncInfo.tone === 'fail' ? 'fail' : 'wait'
  const overall: Tone =
    serverTone === 'fail' || syncTone === 'fail' ? 'fail' : serverTone === 'ok' && syncTone === 'ok' ? 'ok' : 'wait'
  const overallText = overall === 'ok' ? '모두 연결됨' : overall === 'wait' ? '확인 중' : '연결 확인 필요'

  return (
    <section className="connection settings" ref={root}>
      <button
        className="settings-toggle"
        title={'설정 · ' + overallText}
        aria-label={'설정 · ' + overallText}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Settings />
        <i className="settings-dot" style={{ background: TONE_COLOR[overall] }} />
      </button>
      {open && (
        <div className="connection-popup settings-popup" role="dialog" aria-label="설정">
          <div className="settings-head">
            <div className="settings-head-title">
              <h3>설정</h3>
              <span className="settings-pill" data-tone={overall}>
                <i />
                {overallText}
              </span>
            </div>
            <div className="settings-head-actions">
              <button
                type="button"
                className="icon-btn settings-recheck-icon"
                title="연결 상태 다시 확인"
                aria-label="연결 상태 다시 확인"
                onClick={() => void runCheck()}
                disabled={check.phase === 'checking'}
                data-busy={check.phase === 'checking' || undefined}
              >
                <RefreshCw />
              </button>
              <button type="button" className="icon-btn" aria-label="설정 닫기" onClick={() => setOpen(false)}>
                <X />
              </button>
            </div>
          </div>

          <div className="settings-body">
            <div className="settings-card">
              <div className="settings-card-head">
                <User aria-hidden />
                <h4>프로필 · 연결 상태</h4>
              </div>
              <div className="settings-profile-row">
                <span className="settings-avatar-dot" style={{ background: me.color }} aria-hidden />
                <input
                  key={me.name}
                  defaultValue={me.name}
                  maxLength={20}
                  placeholder="다른 사람에게 보일 이름"
                  aria-label="내 이름"
                  onBlur={(e) => e.target.value.trim() && setMyName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
                />
              </div>
              <ul className="status-list settings-telemetry">
                <li data-tone={serverTone}>
                  <span>
                    <i style={{ background: TONE_COLOR[serverTone] }} />
                    서버
                  </span>
                  <strong>{summary}</strong>
                </li>
                <li data-tone={syncTone}>
                  <span>
                    <i style={{ background: TONE_COLOR[syncTone] }} />
                    실시간
                  </span>
                  <strong data-testid="sync-status">{syncInfo.text}</strong>
                </li>
              </ul>
              {check.phase !== 'ok' && check.phase !== 'checking' && (
                <p className="settings-alert" role="alert">
                  {check.message}
                </p>
              )}
              {syncInfo.note && syncTone !== 'ok' && <p className="settings-note">{syncInfo.note}</p>}
            </div>

            <div className="settings-card">
              <div className="settings-sub">
                <div className="settings-card-head">
                  <KeyRound aria-hidden />
                  <h4>팀 키</h4>
                  {hasKey && <span className="settings-tag">저장됨</span>}
                </div>
                <p className="settings-desc">
                  같은 팀 키를 넣은 사람끼리 같은 방을 씁니다. 키는 {desktop() ? '이 앱' : '이 브라우저'}에만 보관됩니다.
                </p>
                <form className="settings-key" onSubmit={save}>
                  <label>
                    <input
                      type="password"
                      autoComplete="off"
                      aria-label="팀 키"
                      value={keyInput}
                      placeholder={hasKey ? '저장된 키 있음 (다른 팀으로 가려면 입력)' : '팀장에게 받은 팀 키'}
                      onChange={(e) => {
                        setKeyInput(e.target.value)
                        setSaveError(null)
                      }}
                    />
                  </label>
                  <div className="settings-btn-row">
                    <button type="submit" className="primary" disabled={keyInput.trim() === ''}>
                      저장하고 다시 연결
                    </button>
                    {hasKey && (
                      <button
                        type="button"
                        onClick={() => void copy(getTeamKey(), 'saved')}
                        title="저장된 팀 키를 복사해 팀원에게 전하기"
                      >
                        <Copy aria-hidden /> {copied === 'saved' ? '복사됨' : '키 복사'}
                      </button>
                    )}
                    {hasKey && (
                      <button type="button" className="settings-btn-danger" onClick={clear} title="저장된 팀 키 지우기">
                        <Trash2 aria-hidden /> 지우기
                      </button>
                    )}
                  </div>
                </form>
                {newKey ? (
                  <form className="settings-key" onSubmit={startNewTeam}>
                    <p className="settings-desc">새 팀 키입니다. 팀원에게 이 키를 전하세요.</p>
                    <label>
                      <input
                        readOnly
                        aria-label="새 팀 키"
                        value={newKey}
                        onFocus={(e) => e.currentTarget.select()}
                        data-testid="new-team-key"
                      />
                    </label>
                    <div className="settings-btn-row">
                      <button type="submit" className="primary">
                        이 키로 새 팀 시작
                      </button>
                      <button type="button" onClick={() => void copy(newKey, 'new')}>
                        <Copy aria-hidden /> {copied === 'new' ? '복사됨' : '복사'}
                      </button>
                      <button type="button" onClick={() => setNewKey(null)}>
                        취소
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="settings-btn-row">
                    <button
                      type="button"
                      onClick={() => {
                        setNewKey(makeTeamKey())
                        setSaveError(null)
                      }}
                      title="팀장: 새 팀 키를 만들어 팀원에게 전합니다"
                    >
                      <Plus aria-hidden /> 새 팀 만들기
                    </button>
                  </div>
                )}
                {saveError && (
                  <p className="settings-alert" role="alert">
                    {saveError}
                  </p>
                )}
              </div>
            </div>

            <AgentConnect />
          </div>
        </div>
      )}
    </section>
  )
}
