/**
 * 앱 안에서만 쓰는 작은 서버. 127.0.0.1에서 두 가지를 한다.
 * 포트는 늘 같은 번호를 쓴다. 화면이 저장하는 것(내 이름, 팀 키, 마지막 캔버스)이 주소별로 따로 보관되기 때문이다.
 *
 * - 빌드한 웹 화면(web/dist)을 내준다.
 * - /api 요청을 제품 API 서버로 넘긴다. 화면 코드는 브라우저에서와 똑같이 같은 주소의 /api를 부른다.
 *
 * 다른 PC에서는 접속할 수 없다(127.0.0.1에만 연다).
 */

const fs = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const path = require('node:path')

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}

function proxy(req, res, apiUrl) {
  const target = new URL(req.url, apiUrl)
  const headers = { ...req.headers, host: target.host }
  const send = (target.protocol === 'https:' ? https : http).request(target, { method: req.method, headers }, (from) => {
    res.writeHead(from.statusCode || 502, from.headers)
    from.pipe(res)
  })
  send.on('error', () => {
    if (res.headersSent) return res.destroy()
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ detail: '서버에 연결하지 못했습니다.' }))
  })
  req.pipe(send)
}

function serveFile(res, root, urlPath) {
  let rel
  try {
    rel = decodeURIComponent(urlPath)
  } catch {
    res.writeHead(400).end()
    return
  }
  let file = path.join(root, rel)
  // 화면 폴더 밖은 내주지 않는다.
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403).end()
    return
  }
  // 파일이 없으면 화면 첫 페이지를 내준다. (확장자가 있는 주소는 그대로 404)
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(rel)) {
      res.writeHead(404).end()
      return
    }
    file = path.join(root, 'index.html')
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream'
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' })
  fs.createReadStream(file).pipe(res)
}

/** 서버를 켜고 { url, close }를 돌려준다. */
function start({ webDir, apiUrl, port = 0 }) {
  const root = path.resolve(webDir)
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    return Promise.reject(new Error(`웹 화면이 없습니다: ${root} (web 폴더에서 npm run build를 먼저 실행하세요)`))
  }
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0]
    if (urlPath === '/api' || urlPath.startsWith('/api/')) return proxy(req, res, apiUrl)
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
    serveFile(res, root, urlPath)
  })
  return new Promise((resolve, reject) => {
    const up = () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(() => done())),
      })
    // 정해 둔 포트를 다른 프로그램이 쓰고 있으면 빈 포트로 연다. (이때는 저장해 둔 이름과 팀 키가 보이지 않는다)
    server.once('error', (err) => {
      if (err.code !== 'EADDRINUSE' || !port) return reject(err)
      server.once('error', reject)
      server.listen(0, '127.0.0.1', up)
    })
    server.listen(port, '127.0.0.1', up)
  })
}

module.exports = { start }
