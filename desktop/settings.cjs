/**
 * 앱이 접속할 서버 주소를 정한다.
 *
 * 우선순위: 환경 변수 → 설정 파일(사용자 데이터 폴더의 settings.json) → 기본값(이 PC).
 *   STUDIO_BRIDGE_API_URL   제품 API 서버 (기본 http://127.0.0.1:8000)
 *   STUDIO_BRIDGE_SYNC_URL  동기화 서버 (기본 ws://127.0.0.1:1234)
 *
 * 팀 키는 여기서 다루지 않는다. 화면의 연결 패널에서 넣고 앱 안에만 저장된다.
 */

const fs = require('node:fs')
const path = require('node:path')

const DEFAULTS = { apiUrl: 'http://127.0.0.1:8000', syncUrl: 'ws://127.0.0.1:1234' }

function valid(value, schemes) {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value.trim())
    return schemes.includes(url.protocol) ? value.trim().replace(/\/+$/, '') : ''
  } catch {
    return ''
  }
}

function load(dir, env = process.env) {
  let file = {}
  try {
    file = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
  } catch {
    /* 파일이 없거나 깨졌으면 기본값을 쓴다 */
  }
  return {
    apiUrl: valid(env.STUDIO_BRIDGE_API_URL, ['http:', 'https:']) || valid(file.apiUrl, ['http:', 'https:']) || DEFAULTS.apiUrl,
    syncUrl: valid(env.STUDIO_BRIDGE_SYNC_URL, ['ws:', 'wss:']) || valid(file.syncUrl, ['ws:', 'wss:']) || DEFAULTS.syncUrl,
  }
}

/** 환경 변수로 고정된 주소는 화면에서 바꿀 수 없다. */
function locked(env = process.env) {
  return {
    apiUrl: valid(env.STUDIO_BRIDGE_API_URL, ['http:', 'https:']) !== '',
    syncUrl: valid(env.STUDIO_BRIDGE_SYNC_URL, ['ws:', 'wss:']) !== '',
  }
}

/** 화면에서 받은 주소를 설정 파일에 적는다. 잘못된 주소면 적지 않고 이유를 돌려준다. 빈 칸은 기본값(이 PC). */
function save(dir, input) {
  const text = (value) => (typeof value === 'string' ? value.trim() : '')
  const apiUrl = text(input?.apiUrl) === '' ? DEFAULTS.apiUrl : valid(input.apiUrl, ['http:', 'https:'])
  const syncUrl = text(input?.syncUrl) === '' ? DEFAULTS.syncUrl : valid(input.syncUrl, ['ws:', 'wss:'])
  if (!apiUrl) return { error: '서버 주소는 http:// 또는 https:// 로 시작해야 합니다.' }
  if (!syncUrl) return { error: '실시간 주소는 ws:// 또는 wss:// 로 시작해야 합니다.' }
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ apiUrl, syncUrl }, null, 2))
  } catch {
    return { error: '설정을 저장하지 못했습니다.' }
  }
  return { apiUrl, syncUrl }
}

module.exports = { load, save, locked, DEFAULTS }
