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

/**
 * 사람이 넣은 "서버 컴퓨터 주소"에서 호스트만 꺼낸다. 알아볼 수 없으면 ''.
 * 받는 모양: 192.168.0.10 · my-mac.local · 2001:db8::1 · [2001:db8::1] · http://192.168.0.10:8000 (앞머리와 포트는 버린다)
 */
function hostOf(input) {
  let text = typeof input === 'string' ? input.trim() : ''
  if (!text) return ''
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0]
  // 대괄호 없는 IPv6는 콜론이 둘 이상이다. 그대로 감싼다. (포트를 붙였을 수 없다)
  if (!text.startsWith('[') && (text.match(/:/g) || []).length >= 2) text = `[${text}]`
  try {
    const url = new URL(`http://${text}`)
    return url.username || url.password ? '' : url.hostname
  } catch {
    return ''
  }
}

/** 지금 주소가 "한 컴퓨터의 기본 포트"면 그 컴퓨터 주소를, 이 PC면 ''을 돌려준다. (화면의 칸에 보여 줄 값) */
function hostShown(conf) {
  try {
    const host = new URL(conf.apiUrl).hostname
    return ['127.0.0.1', 'localhost', '[::1]'].includes(host) ? '' : host.replace(/^\[|\]$/g, '')
  } catch {
    return ''
  }
}

/**
 * 화면에서 받은 서버 컴퓨터 주소를 설정 파일에 적는다. 서버는 8000번, 실시간은 1234번으로 정한다.
 * 빈 칸은 이 PC. 알아볼 수 없는 주소면 적지 않고 이유를 돌려준다.
 * (포트를 바꿔 쓰는 경우는 settings.json이나 환경 변수로 두 주소를 직접 적는다)
 */
function save(dir, input) {
  const text = typeof input?.host === 'string' ? input.host.trim() : ''
  const host = text === '' ? '' : hostOf(text)
  if (text !== '' && !host) return { error: '주소를 알아볼 수 없습니다. 서버를 켠 컴퓨터의 IP를 넣으세요. (예: 192.168.0.10)' }
  const apiUrl = host ? `http://${host}:8000` : DEFAULTS.apiUrl
  const syncUrl = host ? `ws://${host}:1234` : DEFAULTS.syncUrl
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ apiUrl, syncUrl }, null, 2))
  } catch {
    return { error: '설정을 저장하지 못했습니다.' }
  }
  return { apiUrl, syncUrl }
}

module.exports = { load, save, locked, hostOf, hostShown, DEFAULTS }
