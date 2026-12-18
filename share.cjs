/**
 * 다른 네트워크의 팀원이 접속할 수 있게 한다. `node start.cjs --share`가 쓴다.
 *
 *   팀원의 앱 ──https·wss──▶ Cloudflare 임시 주소 ──▶ 이 PC의 중계(127.0.0.1) ─┬▶ API 서버 (/api/…)
 *                                                                             └▶ 동기화 서버 (그 외 실시간 연결, /access)
 *
 * - 터널은 주소 하나에 포트 하나만 열 수 있어서, 서버 둘을 중계 하나로 묶는다.
 * - 임시 주소(https://….trycloudflare.com)는 가입 없이 쓰는 대신 켤 때마다 바뀐다.
 * - 터널로 들어온 요청은 서버에게 이 PC(127.0.0.1)에서 온 것처럼 보인다. 로컬 모드(팀 키 없음)라면 누구나 통과한다.
 *   그래서 두 서버가 키 없는 요청을 실제로 거절하는지 확인한 뒤에만 주소를 연다. (requiresKey)
 * - 실시간 연결 주소에는 팀 키가 들어 있다. 요청 주소를 기록하지 않는다.
 */

const { spawn } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const path = require('node:path')

/** 인터넷에 여는 주소라 같은 네트워크에서 쓸 때(8자)보다 길어야 한다. */
const MIN_SHARE_KEY = 12
const KEY_HEADER = 'x-studiobridge-key'
const ROOM = 'studio-bridge/main'

const newKey = () => crypto.randomBytes(18).toString('base64url')

/** 팀 키를 server/.env에 적는다. 이미 있는 내용은 건드리지 않고 끝에 붙인다. */
function appendKey(file, name, key) {
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  const gap = text && !text.endsWith('\n') ? '\n' : ''
  fs.appendFileSync(file, `${gap}${name}=${key}\n`, { mode: 0o600 })
}

// ---------- 중계 ----------

const isApi = (url) => url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')
const isAccess = (url) => url === '/access' || url.startsWith('/access?')

/** 중계를 켜고 { port, close }를 돌려준다. 이 PC 안에서만 열린다. */
function startGateway({ apiPort, syncPort, port = 0 }) {
  const forward = (req, res, to) => {
    const send = http.request(
      { host: '127.0.0.1', port: to, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${to}` } },
      (from) => {
        res.writeHead(from.statusCode || 502, from.headers)
        from.pipe(res)
      },
    )
    send.on('error', () => {
      if (res.headersSent) return res.destroy()
      res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ detail: '서버에 연결하지 못했습니다.' }))
    })
    res.on('close', () => send.destroy())
    req.pipe(send)
  }

  const server = http.createServer((req, res) => {
    const url = req.url || '/'
    if (isApi(url)) return forward(req, res, apiPort)
    if (isAccess(url)) return forward(req, res, syncPort)
    // API 문서 화면 같은 나머지 주소는 밖에 내주지 않는다.
    res.writeHead(url === '/' ? 200 : 404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(url === '/' ? 'Studio Bridge 서버입니다. 앱의 설정 → 서버 주소에 이 주소를 넣으세요.' : '없는 주소입니다.')
  })

  const open = new Set()
  server.on('upgrade', (req, socket, head) => {
    const send = http.request({
      host: '127.0.0.1',
      port: syncPort,
      path: req.url,
      method: 'GET',
      headers: { ...req.headers, host: `127.0.0.1:${syncPort}` },
    })
    const drop = () => {
      socket.destroy()
      send.destroy()
    }
    open.add(socket)
    socket.on('close', () => {
      open.delete(socket)
      send.destroy()
    })
    socket.on('error', drop)
    send.on('error', drop)
    const headLines = (from) => {
      const lines = [`HTTP/1.1 ${from.statusCode} ${from.statusMessage}`]
      for (let i = 0; i < from.rawHeaders.length; i += 2) lines.push(`${from.rawHeaders[i]}: ${from.rawHeaders[i + 1]}`)
      return lines.join('\r\n') + '\r\n\r\n'
    }
    send.on('upgrade', (from, upstream, first) => {
      upstream.on('error', drop)
      upstream.on('close', () => socket.destroy())
      socket.on('close', () => upstream.destroy())
      socket.setNoDelay(true)
      upstream.setNoDelay(true)
      socket.write(headLines(from))
      if (first.length) socket.write(first)
      if (head.length) upstream.write(head)
      upstream.pipe(socket)
      socket.pipe(upstream)
    })
    // 거절(401·403)은 그대로 돌려주고 끊는다.
    send.on('response', (from) => {
      from.resume()
      socket.end(headLines(from))
    })
    send.end()
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () =>
      resolve({
        port: server.address().port,
        close: () =>
          new Promise((done) => {
            for (const socket of open) socket.destroy()
            server.close(() => done())
            server.closeAllConnections()
          }),
      }),
    )
  })
}

/** 중계를 거친 키 없는 요청을 두 서버가 모두 거절하고, 맞는 키는 받는지 확인한다. */
async function requiresKey(gatewayPort, key) {
  const status = async (url, headers) => {
    const res = await fetch(`http://127.0.0.1:${gatewayPort}${url}`, { headers, signal: AbortSignal.timeout(5000) })
    await res.arrayBuffer()
    return res.status
  }
  const sync = `/access?room=${encodeURIComponent(ROOM)}`
  try {
    if ((await status('/api/projects/check/access', {})) !== 401) return false
    if ((await status(sync, {})) !== 401) return false
    return (await status(sync, { [KEY_HEADER]: key })) === 200
  } catch {
    return false
  }
}

// ---------- 터널 ----------

/** cloudflared 실행 파일을 찾는다. 없으면 ''. */
function findCloudflared(env = process.env) {
  if (env.STUDIO_BRIDGE_CLOUDFLARED) return fs.existsSync(env.STUDIO_BRIDGE_CLOUDFLARED) ? env.STUDIO_BRIDGE_CLOUDFLARED : ''
  const name = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared'
  const dirs = (env.PATH || env.Path || '').split(path.delimiter)
  if (process.platform === 'win32') {
    // winget은 Program Files나 WinGet\Links에 둔다. 설치한 창의 PATH가 아직 옛것이어도 찾게 직접 본다.
    const local = env.LOCALAPPDATA || env.LocalAppData
    dirs.push(
      path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared'),
      path.join(env.ProgramFiles || 'C:\\Program Files', 'cloudflared'),
      ...(local ? [path.join(local, 'Microsoft', 'WinGet', 'Links')] : []),
    )
  }
  else dirs.push('/opt/homebrew/bin', '/usr/local/bin')
  return dirs.filter(Boolean).map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file)) || ''
}

const INSTALL_HINT =
  process.platform === 'darwin'
    ? 'brew install cloudflared'
    : process.platform === 'win32'
      ? 'winget install --id Cloudflare.cloudflared  (설치한 뒤 터미널을 새로 여세요)'
      : 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/'

/** cloudflared가 적는 줄에서 임시 주소를 꺼낸다. (api.trycloudflare.com은 주소를 받아 오는 곳이라 뺀다) */
function tunnelUrl(line) {
  const found = line.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i)
  return found ? found[0].toLowerCase() : ''
}

/** 터널을 연다. 주소가 나오면 onUrl(주소), 꺼지면 onExit(마지막 오류 줄). 자식 프로세스를 돌려준다. */
function startTunnel({ bin, port, onUrl, onExit }) {
  // QUIC(UDP)이 막힌 망에서는 STUDIO_BRIDGE_TUNNEL_PROTOCOL=http2로 TCP를 쓴다.
  const protocol = /^(quic|http2|auto)$/.test(process.env.STUDIO_BRIDGE_TUNNEL_PROTOCOL || '') ? ['--protocol', process.env.STUDIO_BRIDGE_TUNNEL_PROTOCOL] : []
  const child = spawn(bin, ['tunnel', '--no-autoupdate', ...protocol, '--url', `http://127.0.0.1:${port}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
  })
  let url = ''
  let lastError = ''
  let rest = ''
  const read = (chunk) => {
    const lines = (rest + chunk).split(/\r?\n/)
    rest = lines.pop()
    for (const line of lines) {
      if (/\bERR\b|error/i.test(line)) lastError = line.trim()
      if (url) continue
      url = tunnelUrl(line)
      if (url) onUrl(url)
    }
  }
  child.stdout.setEncoding('utf8').on('data', read)
  child.stderr.setEncoding('utf8').on('data', read)
  let ended = false
  const end = (why) => {
    if (ended) return
    ended = true
    onExit(why)
  }
  child.on('error', (err) => end(err.message))
  child.on('close', () => end(lastError))
  return child
}

/**
 * 새 주소는 인터넷에 이름이 퍼지기까지 1~3분 걸린다. (Windows에서 재 보니 168초)
 * 이 PC의 DNS로 너무 일찍 물어보면 "없는 주소"라는 답을 몇 분 동안 기억해서, 열린 뒤에도 이 PC에서만 안 열린다.
 * 그래서 이름은 Cloudflare DNS(https)에 직접 묻고, 받은 IP로 /api/health를 불러 실제로 답하는지 본다.
 */
async function resolveOutside(hostname) {
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(5000),
    })
    const answer = (await res.json()).Answer || []
    return answer.find((a) => a.type === 1)?.data || ''
  } catch {
    return ''
  }
}

function healthVia(url, ip) {
  const { hostname } = new URL(url)
  return new Promise((resolve) => {
    const req = https.get(
      {
        host: hostname,
        servername: hostname,
        path: '/api/health',
        timeout: 5000,
        // 이 PC의 DNS를 거치지 않고 위에서 받은 IP로 바로 붙는다.
        lookup: (_host, options, cb) => (options && options.all ? cb(null, [{ address: ip, family: 4 }]) : cb(null, ip, 4)),
      },
      (res) => {
        res.resume()
        resolve(res.statusCode === 200)
      },
    )
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(false))
  })
}

async function waitUntilOpen(url, { tries = 60, delay = 4000, stopped = () => false } = {}) {
  const { hostname } = new URL(url)
  for (let i = 0; i < tries && !stopped(); i++) {
    await new Promise((resolve) => setTimeout(resolve, delay))
    const ip = await resolveOutside(hostname)
    if (ip && (await healthVia(url, ip))) return true
  }
  return false
}

module.exports = {
  MIN_SHARE_KEY,
  INSTALL_HINT,
  newKey,
  appendKey,
  startGateway,
  requiresKey,
  findCloudflared,
  tunnelUrl,
  startTunnel,
  waitUntilOpen,
}
