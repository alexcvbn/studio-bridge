#!/usr/bin/env node
/**
 * 시연용 예시 게임 "와르르 층층"의 기획 캔버스 한 장을 Studio Bridge에 기록한다.
 *
 *     node demo/record-tumble.cjs put     # 캔버스를 기록한다 (다시 돌리면 원래대로 되돌린다)
 *     node demo/record-tumble.cjs clear   # 기록한 캔버스와 항목을 지운다
 *
 * - 접속할 곳: SYNC_URL과 STUDIO_BRIDGE_TEAM_KEY를 주면 그 값을 쓴다.
 *   주지 않으면 데스크톱 앱이 남긴 접속 파일(agent-connection.json)을 읽어 앱과 같은 팀 방에 쓴다.
 * - 팀 키는 출력하지 않는다.
 * - 이 스크립트가 만든 것(ID가 tumble-로 시작)만 고친다. 다른 캔버스와 항목은 건드리지 않는다.
 * - 채팅과 코멘트는 넣지 않는다. 실제로 나눈 대화가 아니기 때문이다.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const SYNC = path.join(__dirname, '..', 'sync')
const Y = require(SYNC + '/node_modules/yjs')
const { WebsocketProvider } = require(SYNC + '/node_modules/y-websocket')
const WS = require(SYNC + '/node_modules/ws')

const ROOM = 'studio-bridge/main'
const PREFIX = 'tumble-'
const CANVAS = { id: `${PREFIX}1`, name: '와르르 층층 · 기획', created: new Date(2026, 11, 20, 3, 0).getTime() }

// 화면(web/src/features/plan/store.ts)과 같은 색. record-meetings.cjs와 같다.
const FILL = { yellow: '#fff3bf', orange: '#ffd8c9', green: '#d5edd9', blue: '#d2e4f8', purple: '#e5dbf6', white: '#ffffff', gray: '#e9e5dc' }
const INK = { black: '#25221e', gray: '#948c7f' }

/** 접속 주소와 팀 키. 환경 변수가 먼저고, 없으면 앱의 접속 파일. */
function connection() {
  if (process.env.SYNC_URL) return { url: process.env.SYNC_URL, key: (process.env.STUDIO_BRIDGE_TEAM_KEY || '').trim(), from: '환경 변수' }
  const dir =
    process.platform === 'win32'
      ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Studio Bridge')
      : process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support', 'Studio Bridge')
        : path.join(os.homedir(), '.config', 'Studio Bridge')
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'agent-connection.json'), 'utf8'))
    if (saved.syncUrl) return { url: saved.syncUrl, key: (saved.teamKey || '').trim(), from: '앱의 접속 파일' }
  } catch {
    /* 없으면 로컬 서버로 */
  }
  return { url: 'ws://127.0.0.1:1234', key: (process.env.STUDIO_BRIDGE_TEAM_KEY || '').trim(), from: '기본값' }
}

/** 캔버스에 올릴 항목을 순서대로 모은다. 먼저 넣은 것이 뒤에 깔린다. */
function build() {
  const items = []
  const id = (key) => `${PREFIX}1-${key}`
  const add = (key, fields) => items.push({ id: id(key), canvas: CANVAS.id, rot: 0, color: '', text: '', w: 0, h: 0, ...fields })
  // 글자 너비를 어림해 줄이 바뀌지 않을 만큼 넓게 잡는다. (한글은 글자 크기만큼, 그 밖은 0.6배)
  const widthOf = (line, size) => [...line].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e7f ? size : size * 0.6), 0)
  const text = (key, x, y, body, { size = 16, color = INK.black } = {}) => {
    const lines = body.split('\n')
    const w = Math.ceil(Math.max(...lines.map((l) => widthOf(l, size))) * 1.08) + 16
    add(key, { type: 'text', x, y, w, h: Math.ceil(lines.length * size * 1.35) + 8, text: body, size, color })
  }
  const shape = (key, x, y, w, h, body, { color = FILL.white, shape: kind = 'round' } = {}) => add(key, { type: 'shape', x, y, w, h, text: body, color, shape: kind })
  const section = (key, x, y, w, h, title, { color = FILL.gray } = {}) => add(key, { type: 'section', x, y, w, h, text: title, color })
  const arrow = (key, from, to) => add(key, { type: 'arrow', x: 0, y: 0, from: { item: id(from) }, to: { item: id(to) }, color: INK.black })

  text('title', 40, 16, '와르르 층층 (가제)', { size: 30 })
  text('sub', 43, 62, '밟으면 떨어지는 발판 서바이벌 · 컨셉, 규칙, 움직임, 아이템', { size: 14, color: INK.gray })

  // 왼쪽: 컨셉, 한 판의 흐름, 움직임
  section('s-concept', 40, 136, 620, 104, '한 줄 컨셉', { color: FILL.yellow })
  shape('concept', 58, 152, 584, 72, '밟은 발판은 잠시 뒤 떨어진다.\n끝까지 안 떨어진 사람이 이긴다.', { color: FILL.yellow })

  section('s-loop', 40, 296, 620, 284, '한 판의 흐름')
  shape('l1', 62, 322, 168, 76, '① 대기실에 모인다\n인원이 차면 시작', { color: FILL.blue })
  shape('l2', 266, 322, 168, 76, '② 맨 위층에서\n다 같이 출발', { color: FILL.blue })
  shape('l3', 470, 322, 168, 76, '③ 밟은 발판이\n흔들리다 떨어진다', { color: FILL.orange })
  shape('l4', 470, 478, 168, 76, '④ 구멍에 빠지면\n아래층에 떨어진다', { color: FILL.orange })
  shape('l5', 266, 478, 168, 76, '⑤ 맨 아래층 밑으로\n떨어지면 탈락', { color: FILL.orange })
  shape('l6', 62, 478, 168, 76, '⑥ 마지막 한 명이\n우승, 대기실로', { color: FILL.green })
  for (const [a, b] of [['l1', 'l2'], ['l2', 'l3'], ['l3', 'l4'], ['l4', 'l5'], ['l5', 'l6'], ['l6', 'l1']]) arrow(`a-${a}`, a, b)

  section('s-move', 40, 636, 620, 150, '움직임', { color: FILL.blue })
  shape('m1', 58, 658, 180, 76, '걷기 · 점프\n기본 조작 그대로', { color: FILL.white })
  shape('m2', 254, 658, 180, 76, '이단 점프\n공중에서 한 번 더', { color: FILL.blue })
  text('m-note', 452, 664, '구멍을 건너뛰거나\n떨어지는 중에 방향을\n틀 때 쓴다', { size: 13 })

  // 가운데: 발판 규칙, 아이템
  section('s-tile', 700, 136, 520, 210, '발판 규칙')
  shape('t1', 716, 156, 220, 84, '밟으면 색이 바뀌고\n흔들리기 시작한다', { color: FILL.white })
  shape('t2', 984, 156, 220, 84, '잠시 뒤 떨어진다\n다시 생기지 않는다', { color: FILL.orange })
  arrow('t-a', 't1', 't2')
  text('t-note', 718, 258, '발판이 깔린 층이 위아래로 여러 장 겹쳐 있다.\n한 자리에 서 있을 수 없어서 계속 움직여야 한다.', { size: 13 })

  section('s-item', 700, 402, 520, 384, '아이템', { color: FILL.purple })
  shape('i1', 716, 424, 220, 84, '슈퍼 점프\n잠깐 동안 훨씬 높이 뛴다', { color: FILL.purple })
  shape('i2', 984, 424, 220, 84, '이속 증가\n잠깐 동안 빨리 달린다', { color: FILL.purple })
  shape('i3', 716, 548, 220, 84, '생성\n게임 중간중간\n발판 위 아무 데나 생긴다', { color: FILL.white })
  shape('i4', 984, 548, 220, 84, '획득\n닿으면 바로 발동한다', { color: FILL.white })
  arrow('i-a', 'i3', 'i4')
  text('i-note', 718, 664, '두 아이템 모두 효과는 잠깐만 간다.\n생기는 간격과 지속 시간은 아직 안 정했다.', { size: 13 })

  // 오른쪽: 정한 것, 안 정한 것
  section('s-decided', 1260, 136, 400, 210, '정한 것', { color: FILL.green })
  text(
    'decided',
    1274,
    152,
    [
      '· 발판 층이 여러 장 겹쳐 있다',
      '· 밟은 발판은 잠시 뒤 떨어지고 다시 안 생긴다',
      '· 마지막까지 남은 한 명이 이긴다',
      '· 이단 점프가 있다',
      '· 아이템은 슈퍼 점프, 이속 증가 두 가지',
      '· 아이템은 게임 도중에 계속 생긴다',
    ].join('\n'),
    { size: 14 },
  )

  section('s-open', 1260, 402, 400, 384, '아직 안 정한 것', { color: FILL.gray })
  const open = [
    '발판은 밟고 몇 초 뒤에 떨어지나?',
    '층은 몇 장?\n한 층에 발판은 몇 개, 어떤 모양?',
    '아이템은 몇 초마다 생기고,\n효과는 몇 초 가나?',
    '슈퍼 점프로 위층에\n다시 올라갈 수 있나?',
    '몇 명이 모여야 시작하나?\n혼자서도 시작되나?',
  ]
  open.forEach((body, i) => shape(`o${i + 1}`, 1278, 422 + i * 72, 364, 62, body, { color: FILL.white }))

  return items
}

async function main() {
  const mode = process.argv[2]
  if (!['put', 'clear'].includes(mode)) {
    console.error('쓰는 법: node demo/record-tumble.cjs <put|clear>')
    process.exit(1)
  }

  const { url, key, from } = connection()
  const doc = new Y.Doc()
  const provider = new WebsocketProvider(url, ROOM, doc, { WebSocketPolyfill: WS, disableBc: true, params: key ? { key } : {} })
  const synced = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 6000)
    provider.on('sync', (ok) => {
      if (!ok) return
      clearTimeout(timer)
      resolve(true)
    })
  })
  if (!synced) {
    console.error(`동기화 서버(${url}, ${from})에 연결하지 못했습니다. 서버가 켜져 있는지, 팀 키가 맞는지 확인하세요.`)
    process.exit(1)
  }
  // 서버는 연결 직후 빈 문서를 먼저 보내고 저장된 내용을 잠시 뒤 반영한다. (sync/README.md)
  await new Promise((resolve) => setTimeout(resolve, 1500))

  const canvases = doc.getMap('v2.canvases')
  const items = doc.getMap('v2.items')
  const wanted = mode === 'put' ? build() : []

  doc.transact(() => {
    if (mode === 'put') {
      const others = [...canvases.values()].filter((cv) => !cv.id.startsWith(PREFIX))
      const order = canvases.get(CANVAS.id)?.order ?? others.reduce((max, cv) => Math.max(max, cv.order), -1) + 1
      canvases.set(CANVAS.id, { id: CANVAS.id, name: CANVAS.name, order, created_at: CANVAS.created })
    } else {
      for (const id of [...canvases.keys()]) if (id.startsWith(PREFIX)) canvases.delete(id)
    }

    const next = new Map(wanted.map((item, z) => [item.id, { ...item, z: z + 1 }]))
    for (const id of [...items.keys()]) if (id.startsWith(PREFIX) && !next.has(id)) items.delete(id)
    for (const [id, fields] of next) {
      const map = new Y.Map()
      for (const [field, value] of Object.entries(fields)) if (field !== 'id' && value !== undefined) map.set(field, value)
      items.set(id, map)
    }
  })

  // 서버가 받아 적을 시간을 준다.
  await new Promise((resolve) => setTimeout(resolve, 800))
  provider.destroy()

  console.log(`접속: ${url} (${from})`)
  console.log(mode === 'put' ? `${CANVAS.name}: 항목 ${wanted.length}개를 기록했습니다.` : '와르르 층층 캔버스와 항목을 지웠습니다.')
  process.exit(0)
}

main()
