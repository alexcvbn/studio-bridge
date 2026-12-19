#!/usr/bin/env node
/**
 * 인터넷 주소로 여는 중계(share.cjs) 확인. 실행: node share-check.cjs
 * 실제 동기화 서버를 임시 폴더·빈 포트로 띄워 중계를 거쳐 접속해 본다. 실제 보드와 켜 둔 서버는 건드리지 않고, 인터넷에도 열지 않는다.
 */

const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const share = require('./share.cjs')

const SYNC = path.join(__dirname, 'sync')
const need = (name) => require(path.join(SYNC, 'node_modules', name))
const WebSocket = need('ws')
const Y = need('yjs')
const { WebsocketProvider } = need('y-websocket')

const KEY = 'check-key-0123456789'
let pass = 0
let fail = 0
const ok = (name, cond) => {
  console.log(`${cond ? '✔' : '✘'} ${name}`)
  cond ? pass++ : fail++
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (test, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await test()) return true
  return false
}
const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })

const startSync = async (dir, key) => {
  const port = await freePort()
  const child = spawn(process.execPath, ['start.cjs'], {
    cwd: SYNC,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', YPERSISTENCE: dir, STUDIO_BRIDGE_TEAM_KEY: key },
    stdio: 'ignore',
  })
  await until(() => fetch(`http://127.0.0.1:${port}/`).then((r) => r.ok, () => false))
  return { port, stop: () => new Promise((r) => (child.once('close', r), child.kill())) }
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-share-'))

  // API 서버 대신 쓰는 것. 실제 서버처럼 키가 없으면 401.
  const seen = []
  const api = http.createServer((req, res) => {
    const body = []
    req.on('data', (c) => body.push(c))
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, body: Buffer.concat(body) })
      const good = req.headers['x-studiobridge-key'] === KEY
      res.writeHead(good ? 200 : 401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ good }))
    })
  })
  await new Promise((r) => api.listen(0, '127.0.0.1', r))
  const apiPort = api.address().port
  const sync = await startSync(path.join(dir, 'shared'), KEY)
  const gate = await share.startGateway({ apiPort, syncPort: sync.port })
  const base = `http://127.0.0.1:${gate.port}`
  const ws = `ws://127.0.0.1:${gate.port}`

  const big = Buffer.alloc(3_000_000, 7)
  const sent = await fetch(`${base}/api/projects/x/uploads?a=1`, { method: 'POST', headers: { 'X-StudioBridge-Key': KEY }, body: big })
  ok('/api는 API 서버로 넘긴다 (주소·방식·큰 본문·키 그대로)', sent.status === 200 && seen.at(-1).method === 'POST' && seen.at(-1).url === '/api/projects/x/uploads?a=1' && seen.at(-1).body.equals(big))
  ok('키 없는 /api 요청은 서버의 401을 그대로 돌려준다', (await fetch(`${base}/api/x`)).status === 401)
  const before = seen.length
  ok('/api와 /access 말고는 밖에 내주지 않는다', (await fetch(`${base}/docs`)).status === 404 && (await fetch(`${base}/openapi.json`)).status === 404 && seen.length === before)
  ok('첫 주소는 안내만 보여 준다', (await (await fetch(`${base}/`)).text()).includes('Studio Bridge'))

  const refused = (url) => new Promise((resolve) => new WebSocket(url).on('unexpected-response', (_q, r) => resolve(r.statusCode)).on('open', () => resolve(0)).on('error', () => resolve(-1)))
  ok('실시간 연결: 키가 없거나 틀리면 401', (await refused(`${ws}/studio-bridge/main`)) === 401 && (await refused(`${ws}/studio-bridge/main?key=wrong-key-000`)) === 401)
  ok('실시간 연결: 다른 방은 403', (await refused(`${ws}/other/room?key=${KEY}`)) === 403)

  const join = () => {
    const doc = new Y.Doc()
    return { doc, provider: new WebsocketProvider(ws, 'studio-bridge/main', doc, { WebSocketPolyfill: WebSocket, disableBc: true, params: { key: KEY } }) }
  }
  const a = join()
  const b = join()
  ok('맞는 키로 두 사람이 중계를 거쳐 연결된다', await until(() => a.provider.synced && b.provider.synced))
  const long = '가'.repeat(400_000)
  a.doc.getMap('check').set('a', long)
  b.doc.getMap('check').set('b', '답')
  ok('한쪽에서 쓴 것이 다른 쪽에 나타난다 (긴 내용 포함, 양방향)', await until(() => b.doc.getMap('check').get('a') === long && a.doc.getMap('check').get('b') === '답'))
  a.provider.destroy()
  b.provider.destroy()

  ok('키를 확인하는 서버면 열어도 된다고 본다', await share.requiresKey(gate.port, KEY))
  ok('서버의 키가 다르면 열지 않는다', !(await share.requiresKey(gate.port, 'another-key-000')))
  const open = await startSync(path.join(dir, 'local'), '')
  const bad = await share.startGateway({ apiPort, syncPort: open.port })
  ok('동기화 서버가 키 없이 켜져 있으면 열지 않는다', !(await share.requiresKey(bad.port, KEY)))
  await bad.close()
  await open.stop()
  const lax = http.createServer((_req, res) => res.end('{}'))
  await new Promise((r) => lax.listen(0, '127.0.0.1', r))
  const bad2 = await share.startGateway({ apiPort: lax.address().port, syncPort: sync.port })
  ok('API 서버가 키를 확인하지 않으면 열지 않는다', !(await share.requiresKey(bad2.port, KEY)))
  await bad2.close()
  lax.close()

  await sync.stop()
  ok('서버가 꺼져 있으면 502를 주고 중계는 계속 산다', (await fetch(`${base}/access`)).status === 502 && (await refused(`${ws}/studio-bridge/main?key=${KEY}`)) === -1 && (await fetch(`${base}/`)).ok)
  await gate.close()
  api.close()

  ok('터널 기록에서 임시 주소만 꺼낸다', share.tunnelUrl('2026 INF |  https://Calm-sea-12.trycloudflare.com  |') === 'https://calm-sea-12.trycloudflare.com' && share.tunnelUrl('POST https://api.trycloudflare.com/tunnel') === '')
  const env = path.join(dir, '.env')
  fs.writeFileSync(env, 'ANTHROPIC_API_KEY=abc')
  const key = share.newKey()
  share.appendKey(env, 'K', key)
  ok('새 팀 키는 길고, .env의 원래 내용을 지우지 않고 적는다', key.length >= share.MIN_SHARE_KEY && fs.readFileSync(env, 'utf8') === `ANTHROPIC_API_KEY=abc\nK=${key}\n`)

  fs.rmSync(dir, { recursive: true, force: true })
  console.log(`\n${pass}개 통과, ${fail}개 실패`)
  process.exit(fail ? 1 : 0)
}

main()
