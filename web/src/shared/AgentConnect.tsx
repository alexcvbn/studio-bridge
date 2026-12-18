import { useEffect, useState } from 'react'
import { Plug, Unplug } from 'lucide-react'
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

  const tone = !status ? 'var(--warn)' : status.connected && !status.moved ? 'var(--ok)' : status.moved ? 'var(--warn)' : 'var(--quiet)'
  const text = !status
    ? '확인 중…'
    : !status.claude
      ? 'Claude Code를 찾지 못함'
      : status.moved
        ? '다시 연결 필요 (앱 위치가 바뀜)'
        : status.connected
          ? '연결됨'
          : '연결 안 됨'

  return (
    <>
      <h4>AI 에이전트</h4>
      <ul className="status-list status-agent">
        <li>
          <i style={{ background: tone }} />
          <span>Claude Code</span>
          <strong data-testid="agent-status">{text}</strong>
        </li>
      </ul>
      <p className="settings-note">
        {status?.connected && !status.moved
          ? '새로 연 Claude Code에서 이 앱의 명세를 읽을 수 있습니다. 예: "명세의 기능 목록 보여 줘"'
          : '연결하면 Claude Code가 이 앱의 기능 명세를 읽고, 구현한 결과를 명세에 적을 수 있습니다.'}
      </p>
      {status?.error && <p role="alert">{status.error}</p>}
      <div className="settings-agent">
        <button type="button" disabled={busy || !status || !status.claude || !status.mcpReady} onClick={() => void act(agent.connect)}>
          <Plug /> {busy ? '처리 중…' : status?.connected ? '다시 연결' : '에이전트에 연결'}
        </button>
        {status?.connected && (
          <button type="button" disabled={busy} onClick={() => void act(agent.disconnect)}>
            <Unplug /> 연결 끊기
          </button>
        )}
      </div>
    </>
  )
}
