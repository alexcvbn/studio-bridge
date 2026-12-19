/**
 * 데스크톱 앱(desktop/) 안에서만 있는 기능. 브라우저에서 열면 desktop()은 null이다.
 * 앱의 preload.cjs가 window.studioBridgeDesktop에 넣어 준다.
 */

export type AgentStatus = {
  /** 이 PC에서 Claude Code를 찾았는지 */
  claude: boolean
  /** 명세용 MCP를 등록해 두었는지 */
  connected: boolean
  /** 등록한 뒤에 앱의 자리가 바뀌었는지 (다시 연결해야 함) */
  moved: boolean
  /** 앱 안에 명세용 MCP가 들어 있는지 */
  mcpReady: boolean
  error?: string
}

export type Desktop = {
  syncUrl: string
  agent?: {
    status: () => Promise<AgentStatus>
    connect: () => Promise<AgentStatus>
    disconnect: () => Promise<AgentStatus>
    setTeamKey: (key: string) => Promise<void>
  }
}

export function desktop(): Desktop | null {
  return (window as { studioBridgeDesktop?: Desktop }).studioBridgeDesktop ?? null
}
