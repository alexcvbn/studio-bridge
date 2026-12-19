// 기획방·채팅·코드 묶음이 두 사람 사이에서 실제로 도착하고 서로 지우지 않는지 확인한다.
//
//   node check-converge.cjs
//
// 임시 저장 폴더와 1247번 포트에 서버를 직접 띄우므로 실제 데이터(sync/data)를 건드리지 않는다.
// 두 클라이언트는 BroadcastChannel을 끄고(disableBc) 서버를 거쳐서만 서로 본다.
// 웹(web/src/features/plan/store.ts 등)과 같은 이름·같은 모양으로 쓴다. 하나라도 실패하면 종료 코드 1.
const path = require('path'), os = require('os'), fs = require('fs')
const { spawn } = require('child_process')
const SYNC = __dirname
const Y = require(SYNC + '/node_modules/yjs')
const { WebsocketProvider } = require(SYNC + '/node_modules/y-websocket')
const WS = require(SYNC + '/node_modules/ws')

const PORT = 1247
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-v2-'))
const ROOM = 'studio-bridge/main'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '통과' : '실패'}  ${name}${detail ? '  ' + detail : ''}`) }

let server
const startServer = async () => {
  server = spawn(process.execPath, [path.join(SYNC, 'start.cjs')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', YPERSISTENCE: DATA, STUDIO_BRIDGE_TEAM_KEY: '' },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  server.stderr.on('data', (d) => process.stderr.write('[server] ' + d))
  await sleep(2000)
}
const stopServer = async () => { server.kill(); await sleep(1500) }

const client = () => {
  const doc = new Y.Doc()
  const p = new WebsocketProvider(`ws://127.0.0.1:${PORT}`, ROOM, doc, { WebSocketPolyfill: WS, disableBc: true })
  return { doc, p, items: doc.getMap('v2.items'), canvases: doc.getMap('v2.canvases'), chat: doc.getArray('v2.chat'), groups: doc.getMap('v2.groups') }
}
const connected = (c) => new Promise((res) => (c.p.wsconnected ? res() : c.p.on('status', ({ status }) => status === 'connected' && res())))
const until = async (test, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (test()) return Date.now() - t0; await sleep(5) } return -1 }

// 웹의 addItem과 같은 모양: 항목 하나가 칸들을 담은 작은 지도다.
const addItem = (c, id, fields) => c.doc.transact(() => { const m = new Y.Map(); for (const [k, v] of Object.entries(fields)) m.set(k, v); c.items.set(id, m) })
const field = (c, id, key) => c.items.get(id)?.get(key)

;(async () => {
  await startServer()
  const A = client(), B = client()
  await Promise.all([connected(A), connected(B)]); await sleep(800)

  // 1. 만든 항목이 상대에게 도착
  addItem(A, 'i1', { canvas: 'first', type: 'image', x: 10, y: 10, w: 300, h: 200, image: 'a'.repeat(32) + '.png', text: '' })
  const arrive = await until(() => B.items.has('i1'))
  check('1 A가 만든 항목이 B에 도착', arrive >= 0, `${arrive}ms`)

  // 2. 옮길 때 가는 양: 위치 숫자만 간다 (사진은 file_id뿐이라 다시 가지 않는다)
  let bytes = 0
  const meter = (update, origin) => { if (origin !== A.p) bytes += update.length }
  A.doc.on('update', meter)
  A.doc.transact(() => { A.items.get('i1').set('x', 111); A.items.get('i1').set('y', 222) })
  A.doc.off('update', meter)
  const moved = await until(() => field(B, 'i1', 'x') === 111 && field(B, 'i1', 'y') === 222)
  check('2 사진 항목을 옮기면 위치만 전송', moved >= 0 && bytes < 120, `${bytes}바이트, ${moved}ms 뒤 도착`)

  // 3. 끄는 동안 30ms 간격으로 60번 보내도 모두 따라온다
  for (let i = 0; i < 60; i++) { A.items.get('i1').set('x', 200 + i); await sleep(30) }
  const dragged = await until(() => field(B, 'i1', 'x') === 259)
  check('3 끄는 동안의 위치가 끝까지 도착', dragged >= 0, `마지막 값 ${dragged}ms 뒤`)

  // 4. 한 사람이 옮기는 동안 다른 사람이 글을 고쳐도 둘 다 남는다 (칸별 저장)
  addItem(A, 'i2', { canvas: 'first', type: 'shape', x: 0, y: 0, w: 160, h: 100, text: '처음', color: '#fff3bf' })
  await until(() => B.items.has('i2'))
  A.items.get('i2').set('x', 500); B.items.get('i2').set('text', 'B가 고친 글')
  await sleep(800)
  const both = [A, B].every((c) => field(c, 'i2', 'x') === 500 && field(c, 'i2', 'text') === 'B가 고친 글')
  check('4 동시에 옮기기와 글 고치기: 둘 다 남음', both, JSON.stringify([A, B].map((c) => [field(c, 'i2', 'x'), field(c, 'i2', 'text')])))

  // 5. 치는 동안 0.3초 간격으로 보낸 글이 중간에도 보인다
  const seen = new Set()
  B.items.observeDeep(() => { const t = field(B, 'i2', 'text'); if (t) seen.add(t) })
  for (const t of ['보', '보스', '보스 등', '보스 등장']) { A.items.get('i2').set('text', t); await sleep(300) }
  await sleep(300)
  check('5 치는 중간 글이 상대에게 보임', ['보', '보스', '보스 등', '보스 등장'].every((t) => seen.has(t)), [...seen].join(' → '))

  // 6. 지운 항목은 늦게 온 수정이 되살리지 못한다
  B.p.disconnect(); await sleep(300)
  B.items.get('i2').set('x', 999)              // B는 끊긴 동안 옮김
  A.doc.transact(() => A.items.delete('i2'))   // 그 사이 A가 지움
  B.p.connect(); await connected(B); await sleep(1200)
  check('6 지운 항목이 늦은 이동으로 되살아나지 않음', !A.items.has('i2') && !B.items.has('i2'))

  // 7. 되돌리기는 내가 한 것만 되돌린다
  const undoA = new Y.UndoManager(A.items, { trackedOrigins: new Set(['local']) })
  A.doc.transact(() => A.items.get('i1').set('color', 'red'), 'local')
  B.items.get('i1').set('text', 'B의 글'); await sleep(600)
  undoA.undo(); await sleep(600)
  check('7 A의 되돌리기가 B의 변경을 건드리지 않음', [A, B].every((c) => field(c, 'i1', 'color') === undefined && field(c, 'i1', 'text') === 'B의 글'))

  // 8. 채팅: 두 사람이 동시에 보내도 둘 다 남고, 캔버스별로 나뉜다
  A.chat.push([{ id: 'm1', canvas: 'first', author: { name: 'A', color: '#000' }, text: 'A의 말', at: 1 }])
  B.chat.push([{ id: 'm2', canvas: 'first', author: { name: 'B', color: '#000' }, text: 'B의 말', at: 2 }])
  B.chat.push([{ id: 'm3', canvas: 'other', author: { name: 'B', color: '#000' }, text: '다른 캔버스', at: 3 }])
  await sleep(800)
  const ids = (c, canvas) => c.chat.toArray().filter((m) => m.canvas === canvas).map((m) => m.id).sort().join()
  check('8 동시에 보낸 채팅이 모두 남고 캔버스별로 나뉨', [A, B].every((c) => ids(c, 'first') === 'm1,m2' && ids(c, 'other') === 'm3'))

  // 9. 묶음: 한 사람이 폴더를 넣는 동안 다른 사람이 캔버스를 연결해도 둘 다 남는다
  A.doc.transact(() => { const g = new Y.Map(); g.set('name', '전투'); g.set('folders', new Y.Map()); g.set('canvases', new Y.Map()); A.groups.set('g1', g) })
  await until(() => B.groups.has('g1'))
  A.groups.get('g1').get('folders').set('ServerScriptService\u0001전투', { sig: 'abc' })
  B.groups.get('g1').get('canvases').set('first', true)
  await sleep(800)
  check('9 묶음에 폴더 넣기와 캔버스 연결이 동시에 일어나도 둘 다 남음', [A, B].every((c) => c.groups.get('g1').get('folders').size === 1 && c.groups.get('g1').get('canvases').has('first')))

  // 10. 서버를 껐다 켜도 남아 있다
  A.p.destroy(); B.p.destroy(); await sleep(500)
  await stopServer(); await startServer()
  const C = client(); await connected(C)
  const back = await until(() => C.items.has('i1') && C.chat.length === 3 && C.groups.has('g1'), 5000)
  check('10 서버를 다시 켠 뒤 새로 접속해도 항목·채팅·묶음이 남아 있음', back >= 0)
  C.p.destroy()

  await stopServer()
  fs.rmSync(DATA, { recursive: true, force: true })
  const passed = results.filter(Boolean).length
  console.log(`\n${passed}/${results.length} 통과`)
  process.exit(passed === results.length ? 0 : 1)
})().catch((err) => { console.error(err); server?.kill(); process.exit(1) })
