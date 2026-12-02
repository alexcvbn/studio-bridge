// 제출 버전 재확인: 카드 색·크기, 카드 연결선, 메모를 두 클라이언트에서 바꾸고
// 재접속·서버 재시작·저장 폴더 읽기(board-dump) 뒤에도 같은 최종 상태인지 본다. (12회차 #46, B)
//
//   node check-final.cjs
//
// check-converge.cjs(카드 이동·제거·메모·접속 거절)에 없는 항목만 다룬다. 새 기능은 없다.
// 임시 저장 폴더와 1240번 포트에 공유 모드 서버를 직접 띄우므로 실제 보드(sync/data)를 건드리지 않는다.
// 웹(boardSync.ts)의 purge 규칙(제거 기록이 있는 카드·연결선은 지움)을 흉내 낸다. 하나라도 실패하면 종료 코드 1.
const path = require('path'), os = require('os'), fs = require('fs')
const { spawn, spawnSync } = require('child_process')
const SYNC = __dirname
const Y = require(SYNC + '/node_modules/yjs')
const { WebsocketProvider } = require(SYNC + '/node_modules/y-websocket')
const WS = require(SYNC + '/node_modules/ws')

const KEY = 'team-key-1234'
const PORT = 1240
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sb12-'))
const ROOM = 'studio-bridge/main'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, ok, detail = '') => { results.push([name, ok]); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`) }

let server
const startServer = async () => {
  server = spawn('node', [path.join(SYNC, 'start.cjs')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', YPERSISTENCE: DATA, STUDIO_BRIDGE_TEAM_KEY: KEY },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stderr.on('data', (d) => process.stderr.write('[server] ' + d))
  await sleep(2000)
}
const stopServer = async () => { server.kill(); await sleep(1500) }

const client = () => {
  const doc = new Y.Doc()
  const cards = doc.getMap('cards'), removed = doc.getMap('removedCardIds')
  const conns = doc.getMap('connections'), removedConns = doc.getMap('removedConnectionIds')
  const memo = doc.getText('memo')
  const p = new WebsocketProvider(`ws://127.0.0.1:${PORT}`, ROOM, doc, { WebSocketPolyfill: WS, disableBc: true, params: { key: KEY } })
  const purge = () => {
    doc.transact(() => {
      ;[...cards.keys()].filter((i) => removed.has(i)).forEach((i) => cards.delete(i))
      ;[...conns.entries()]
        .filter(([id, c]) => removedConns.has(id) || removed.has(c.source) || removed.has(c.target))
        .forEach(([id]) => conns.delete(id))
    })
  }
  cards.observe(purge); removed.observe(purge); conns.observe(purge); removedConns.observe(purge)
  const state = () => JSON.stringify({
    cards: [...cards.entries()].sort(([a], [b]) => a.localeCompare(b)),
    conns: [...conns.entries()].sort(([a], [b]) => a.localeCompare(b)),
    memo: memo.toString(),
  })
  const synced = () => new Promise((r) => (p.synced ? r() : p.once('sync', r)))
  return { doc, cards, removed, conns, removedConns, memo, p, state, synced, purge }
}

const card = (id, x, y) => ({ card_id: id, kind: 'feature', target_id: 'f' + id, position: { x, y } })
const link = (id, source, target) => ({ connection_id: id, source, target, relation: '1:N', label: '' })

;(async () => {
  await startServer()
  const a = client(), b = client()
  await a.synced(); await b.synced(); await sleep(1500)

  // 1) 한쪽에서 카드 3장과 연결선, 다른 쪽에서 색·크기·메모
  a.cards.set('c1', card('c1', 0, 0)); a.cards.set('c2', card('c2', 300, 0)); a.cards.set('c3', card('c3', 600, 0))
  await sleep(500)
  a.conns.set('k1', link('k1', 'c1', 'c2'))
  b.conns.set('k2', link('k2', 'c2', 'c3'))
  b.cards.set('c1', { ...b.cards.get('c1'), color: 'blue' })
  a.cards.set('c2', { ...a.cards.get('c2'), size: { width: 320, height: 180 } })
  a.memo.insert(0, 'A가 쓴 줄\n'); b.memo.insert(0, 'B가 쓴 줄\n')
  await sleep(1500)
  check('1 색·크기·연결선·메모가 두 클라이언트에서 같음', a.state() === b.state())
  check('1b 색과 크기가 둘 다 남음', b.cards.get('c1').color === 'blue' && b.cards.get('c2').size.width === 320)
  check('1c 연결선 2개와 메모 두 줄이 남음', a.conns.size === 2 && a.memo.toString().includes('A가 쓴 줄') && a.memo.toString().includes('B가 쓴 줄'))

  // 2) 연결선 제거 + 상대의 늦은 수정(관계 이름 바꾸기)이 와도 되살아나지 않음
  a.doc.transact(() => { a.conns.delete('k1'); a.removedConns.set('k1', true) })
  b.conns.set('k1', { ...link('k1', 'c1', 'c2'), label: '늦은 수정' })
  await sleep(1500)
  check('2 제거한 연결선이 늦은 수정으로 되살아나지 않고 수렴', !a.conns.has('k1') && !b.conns.has('k1') && a.state() === b.state())

  // 3) 카드 제거 → 그 카드에 붙은 연결선도 함께 사라짐
  a.doc.transact(() => { a.cards.delete('c3'); a.removed.set('c3', true) })
  await sleep(1500)
  check('3 카드 c3 제거 시 c2-c3 연결선도 두 화면에서 사라짐', !a.cards.has('c3') && !a.conns.has('k2') && !b.conns.has('k2') && a.state() === b.state())

  // 4) 서버가 꺼진 동안 양쪽이 각자 수정 → 재시작 뒤 합쳐짐
  a.p.disconnect(); b.p.disconnect()
  await stopServer()
  a.cards.set('c1', { ...a.cards.get('c1'), position: { x: 10, y: 20 } })
  b.cards.set('c2', { ...b.cards.get('c2'), color: 'green' })
  a.memo.insert(a.memo.length, 'A 오프라인 줄\n')
  b.memo.insert(b.memo.length, 'B 오프라인 줄\n')
  await startServer()
  a.p.connect(); b.p.connect()
  await sleep(4000)
  const merged = a.state() === b.state()
  const m = a.memo.toString()
  check('4 서버 재시작 뒤 양쪽 변경이 합쳐져 같은 상태', merged)
  check('4b 이동·색·메모(양쪽)가 모두 남음', a.cards.get('c1').position.x === 10 && a.cards.get('c2').color === 'green' && a.cards.get('c2').size.width === 320 && m.includes('A 오프라인 줄') && m.includes('B 오프라인 줄'))
  const finalState = a.state()
  a.p.destroy(); b.p.destroy()
  await sleep(500)

  // 5) 새 클라이언트(다른 브라우저 재접속에 해당)가 저장된 최종 상태를 읽음
  const c = client(); await c.synced(); await sleep(1500)
  check('5 새 접속이 최종 상태와 같은 것을 읽음', c.state() === finalState)
  check('5b 제거한 c3, 연결선 k1·k2는 재접속 뒤에도 없음', !c.cards.has('c3') && !c.conns.has('k1') && !c.conns.has('k2'))
  c.p.destroy()
  await sleep(500)

  // 6) 서버를 끄고 저장 폴더를 읽는 도구(board-dump)가 같은 카드·메모를 보여 줌
  await stopServer()
  const dump = spawnSync('node', [path.join(SYNC, 'board-dump.cjs'), DATA], { encoding: 'utf8' })
  let dumped = null
  try { dumped = JSON.parse(dump.stdout) } catch {}
  const dumpedText = dump.stdout || ''
  check('6 board-dump가 저장 폴더를 읽음', dump.status === 0 && dumped !== null, dump.status === 0 ? '' : (dump.stderr || '').trim().slice(0, 120))
  check('6b 덤프에 최종 카드(c1·c2)와 메모가 있고 제거한 c3는 없음',
    dumpedText.includes('"c1"') && dumpedText.includes('"c2"') && !/"c3":\s*\{\s*"kind"/.test(dumpedText) && dumpedText.includes('B 오프라인 줄'))

  fs.rmSync(DATA, { recursive: true, force: true })
  const failed = results.filter(([, ok]) => !ok).length
  console.log(`\n${results.length - failed}/${results.length} 통과`)
  process.exit(failed ? 1 : 0)
})().catch((e) => { console.error(e); try { server.kill() } catch {} process.exit(1) })
