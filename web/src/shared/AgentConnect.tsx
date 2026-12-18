import { useEffect, useState } from 'react'
import { Cpu, Plug, Unplug } from 'lucide-react'
import { getTeamKey } from './connection'
import { desktop, type AgentStatus } from './desktop'

/**
 * 설정 창의 "AI 에이전트" 칸. 데스크톱 앱 안에서만 보인다.
 * 버튼을 누르면 앱이 Claude Code에 명세용 MCP를 등록한다. 그 뒤로 에이전트가 이 앱의 명세를 읽을 수 있다.
 */
export function AgentConnect() {
  const agent = desktop()?.agent
  const [status, setStatus] = useState<AgentStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!agent) return
    let alive = true
    // 에이전트의 MCP도 화면과 같은 팀 키로 접속하게 알려 준다.
    void agent
      .setTeamKey(getTeamKey())
      .catch(() => undefined)
      .then(() => agent.status())
      .then((next) => alive && setStatus(next))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [agent])

  if (!agent) return null

  const act = async (run: () => Promise<AgentStatus>) => {
    setBusy(true)
    try {
      setStatus(await run())
    } catch {
      setStatus((now) => (now ? { ...now, error: '요청에 실패했습니다.' } : now))
    } finally {
      setBusy(false)
    }
  }

  const ready = Boolean(status?.connected && !status.moved)
  const pillTone = !status ? 'wait' : ready ? 'ok' : status.moved ? 'wait' : 'idle'
  const text = !status
    ? '확인 중…'
    : !status.claude
      ? 'Claude Code 미설치'
      : status.moved
        ? '다시 연결 필요'
        : status.connected
          ? '연결됨'
          : '연결 안 됨'

  return (
    <div className="settings-card settings-card-agent" data-connected={ready || undefined}>
      <div className="settings-card-head">
        <Cpu aria-hidden />
        <h4>AI 에이전트 · MCP</h4>
        <strong className="settings-pill" data-tone={pillTone} data-testid="agent-status">
          <i />
          {text}
        </strong>
      </div>
      <p className="settings-desc">
        {ready
          ? '새로 연 Claude Code에서 이 앱의 명세를 바로 읽고 구현 결과를 보고할 수 있습니다.'
          : status?.moved
            ? '앱 위치가 바뀌었습니다. 아래 버튼으로 다시 연결해 주세요.'
            : 'Claude Code에 명세용 MCP를 등록해 명세 읽기·구현 보고를 연결합니다.'}
      </p>
      {status?.error && (
        <p className="settings-alert" role="alert">
          {status.error}
        </p>
      )}
      <div className="settings-agent">
        <button
          type="button"
          className="primary"
          disabled={busy || !status || !status.claude || !status.mcpReady}
          onClick={() => void act(agent.connect)}
        >
          <Plug aria-hidden /> {busy ? '처리 중…' : status?.connected ? '다시 연결' : '에이전트에 연결'}
        </button>
        {status?.connected && (
          <button type="button" className="settings-btn-danger" disabled={busy} onClick={() => void act(agent.disconnect)}>
            <Unplug aria-hidden /> 연결 끊기
          </button>
        )}
      </div>
    </div>
  )
}
