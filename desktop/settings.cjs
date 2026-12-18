/**
 * 앱이 접속할 서버 주소를 정한다.
 *
 * 우선순위: 환경 변수 → 설정 파일(사용자 데이터 폴더의 settings.json) → 기본값(팀 서버).
 *   STUDIO_BRIDGE_API_URL   제품 API 서버
 *   STUDIO_BRIDGE_SYNC_URL  동기화 서버
 *
 * 기본값은 팀이 클라우드에 올려 둔 서버(deploy/)다. 앱을 처음 깐 사람은 팀 키만 넣으면 된다.
 * 이 PC에서 켠 서버(node start.cjs)를 쓰려면 화면의 주소 칸을 비우고 저장한다.
 *
 * 팀 키는 여기서 다루지 않는다. 화면의 연결 패널에서 넣고 앱 안에만 저장된다.
 */

const fs = require('node:fs')
const path = require('node:path')

/** 팀 서버. 서버를 옮기면 이 주소만 바꾼다. */
const TEAM_HOST = '136.115.208.113'
const DEFAULTS = { apiUrl: `http://${TEAM_HOST}:8000`, syncUrl: `ws://${TEAM_HOST}:1234` }
/** 이 PC에서 켠 서버 */
const LOCAL = { apiUrl: 'http://127.0.0.1:8000', syncUrl: 'ws://127.0.0.1:1234' }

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

/**
 * 인터넷 주소(https)면 그 주소를, 아니면 ''을 돌려준다. `node start.cjs --share`가 알려 주는 주소가 이 모양이다.
 * 서버와 실시간이 한 주소에 묶여 있어 포트를 붙이지 않는다. trycloudflare.com은 https://를 빼고 넣어도 알아본다.
 */
function internetOrigin(input) {
  const text = typeof input === 'string' ? input.trim() : ''
  const full = /^wss:\/\//i.test(text) ? text.replace(/^wss/i, 'https') : /^[a-z0-9-]+\.trycloudflare\.com(\/|$)/i.test(text) ? `https://${text}` : text
  if (!/^https:\/\//i.test(full)) return ''
  try {
    const url = new URL(full)
    return url.username || url.password ? '' : url.origin
  } catch {
    return ''
  }
}

/** 지금 주소가 "한 컴퓨터의 기본 포트"면 그 컴퓨터 주소를, 이 PC면 ''을 돌려준다. (화면의 칸에 보여 줄 값) */
function hostShown(conf) {
  try {
    const { protocol, origin, hostname: host } = new URL(conf.apiUrl)
    if (protocol === 'https:') return origin
    return ['127.0.0.1', 'localhost', '[::1]'].includes(host) ? '' : host.replace(/^\[|\]$/g, '')
  } catch {
    return ''
  }
}

/**
 * 화면에서 받은 서버 주소를 설정 파일에 적는다.
 * 인터넷 주소(https)는 서버와 실시간이 같은 주소다. 컴퓨터 주소(IP)는 서버 8000번, 실시간 1234번으로 정한다.
 * 빈 칸은 이 PC(설정 파일에 그렇게 적는다). 알아볼 수 없는 주소면 적지 않고 이유를 돌려준다.
 * (포트를 바꿔 쓰는 경우는 settings.json이나 환경 변수로 두 주소를 직접 적는다)
 */
function save(dir, input) {
  const text = typeof input?.host === 'string' ? input.host.trim() : ''
  const internet = internetOrigin(text)
  const host = text === '' || internet ? '' : hostOf(text)
  if (text !== '' && !internet && !host) return { error: '주소를 알아볼 수 없습니다. 서버를 켠 사람이 알려 준 주소를 그대로 넣으세요. (예: https://….trycloudflare.com)' }
  const apiUrl = internet || (host ? `http://${host}:8000` : LOCAL.apiUrl)
  const syncUrl = internet ? internet.replace(/^https/, 'wss') : host ? `ws://${host}:1234` : LOCAL.syncUrl
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ apiUrl, syncUrl }, null, 2))
  } catch {
    return { error: '설정을 저장하지 못했습니다.' }
  }
  return { apiUrl, syncUrl }
}

module.exports = { load, save, locked, hostOf, internetOrigin, hostShown, DEFAULTS, LOCAL, TEAM_HOST }
