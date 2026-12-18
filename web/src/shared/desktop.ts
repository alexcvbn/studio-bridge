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

export type ServerAddress = {
  apiUrl: string
  syncUrl: string
  /** 앱을 켤 때 환경 변수로 정해져 화면에서 바꿀 수 없는 주소 */
  locked?: { apiUrl: boolean; syncUrl: boolean }
  error?: string
}

export type Desktop = {
  syncUrl: string
  server?: {
    get: () => Promise<ServerAddress>
    /** 저장에 성공하면 앱이 곧 다시 켜진다. */
    set: (value: { apiUrl: string; syncUrl: string }) => Promise<ServerAddress>
  }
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
