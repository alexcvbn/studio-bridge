/**
 * 앱이 접속할 서버 주소를 정한다.
 *
 * 앱은 항상 팀 서버(deploy/로 클라우드에 올린 서버) 하나에 붙는다. 화면에서 주소를 고르지 않는다.
 * 여러 팀이 이 서버 하나를 나눠 쓰고, 어느 팀인지는 팀 키로 정해진다. (sync/start.cjs, server/app/access.py)
 *
 * 개발할 때만 환경 변수로 바꾼다.
 *   STUDIO_BRIDGE_API_URL   제품 API 서버 (예: http://127.0.0.1:8000)
 *   STUDIO_BRIDGE_SYNC_URL  동기화 서버 (예: ws://127.0.0.1:1234)
 *
 * 예전 버전이 사용자 데이터 폴더에 남긴 settings.json은 읽지 않는다. (주소 칸이 없어져 고칠 길이 없으므로)
 * 팀 키는 여기서 다루지 않는다. 화면의 연결 패널에서 넣고 앱 안에만 저장된다.
 */

/** 팀 서버. 서버를 옮기면 이 주소만 바꾼다. */
const TEAM_HOST = '136.115.208.113'
const DEFAULTS = { apiUrl: `http://${TEAM_HOST}:8000`, syncUrl: `ws://${TEAM_HOST}:1234` }

function valid(value, schemes) {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value.trim())
    return schemes.includes(url.protocol) ? value.trim().replace(/\/+$/, '') : ''
  } catch {
    return ''
  }
}

function load(env = process.env) {
  return {
    apiUrl: valid(env.STUDIO_BRIDGE_API_URL, ['http:', 'https:']) || DEFAULTS.apiUrl,
    syncUrl: valid(env.STUDIO_BRIDGE_SYNC_URL, ['ws:', 'wss:']) || DEFAULTS.syncUrl,
  }
}

module.exports = { load, DEFAULTS, TEAM_HOST }
