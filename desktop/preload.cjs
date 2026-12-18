/**
 * 화면에 "데스크톱 앱 안"이라는 것과 동기화 서버 주소, 서버 주소 설정, 에이전트 연결 기능만 알려 준다.
 * 화면 코드는 Node 기능을 쓰지 못한다(격리된 채로 여기 적힌 것만 쓴다).
 */

const { contextBridge, ipcRenderer } = require('electron')

const PREFIX = '--studio-bridge-sync='
const arg = process.argv.find((a) => a.startsWith(PREFIX))

contextBridge.exposeInMainWorld('studioBridgeDesktop', {
  syncUrl: arg ? arg.slice(PREFIX.length) : '',
  server: {
    get: () => ipcRenderer.invoke('server:get'),
    /** 저장에 성공하면 앱이 곧 다시 켜진다. */
    set: (value) => ipcRenderer.invoke('server:set', { apiUrl: String(value?.apiUrl ?? ''), syncUrl: String(value?.syncUrl ?? '') }),
  },
  agent: {
    status: () => ipcRenderer.invoke('agent:status'),
    connect: () => ipcRenderer.invoke('agent:connect'),
    disconnect: () => ipcRenderer.invoke('agent:disconnect'),
    /** 화면에서 저장한 팀 키를 MCP도 쓰게 알려 준다. 돌려받는 값은 없다. */
    setTeamKey: (key) => ipcRenderer.invoke('agent:teamKey', String(key ?? '')),
  },
})
