#!/usr/bin/env node
/** 앱 안 서버(local-server.cjs)와 설정(settings.cjs) 확인. 실행: node check.cjs */

const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const localServer = require('./local-server.cjs')
const settings = require('./settings.cjs')
const agentModule = require('./agent.cjs')

let pass = 0
let fail = 0
const ok = (name, cond) => {
  console.log(`${cond ? '✔' : '✘'} ${name}`)
  cond ? pass++ : fail++
}

// 주소를 정리하지 않고 그대로 보낸다. (fetch는 ../를 미리 지운다)
const raw = (base, p, method = 'GET') =>
  new Promise((resolve, reject) => {
    const u = new URL(base)
    const req = http.request({ host: u.hostname, port: u.port, path: p, method }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode, body, type: res.headers['content-type'] || '' }))
    })
    req.on('error', reject)
    req.end()
  })

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-desktop-'))
  const web = path.join(dir, 'web')
  fs.mkdirSync(path.join(web, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>화면</title>')
  fs.writeFileSync(path.join(web, 'assets', 'a.js'), 'console.log(1)')
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret')

  const seen = []
  const api = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, key: req.headers['x-studiobridge-key'], body })
      res.writeHead(req.url.includes('missing') ? 404 : 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
  })
  await new Promise((r) => api.listen(0, '127.0.0.1', r))
  const apiUrl = `http://127.0.0.1:${api.address().port}`

  const srv = await localServer.start({ webDir: web, apiUrl })

  let r = await raw(srv.url, '/')
  ok('첫 화면을 내준다', r.status === 200 && r.body.includes('화면') && r.type.startsWith('text/html'))
  r = await raw(srv.url, '/assets/a.js')
  ok('화면 파일을 종류에 맞게 내준다', r.status === 200 && r.type.startsWith('text/javascript'))
  r = await raw(srv.url, '/some/page')
  ok('없는 주소는 첫 화면으로', r.status === 200 && r.body.includes('화면'))
  r = await raw(srv.url, '/assets/none.js')
  ok('없는 파일은 404', r.status === 404)
  r = await raw(srv.url, '/../secret.txt')
  ok('화면 폴더 밖 파일은 내주지 않는다 (../)', r.status !== 200 || !r.body.includes('secret'))
  r = await raw(srv.url, '/%2e%2e/secret.txt')
  ok('화면 폴더 밖 파일은 내주지 않는다 (%2e%2e)', r.status !== 200 || !r.body.includes('secret'))
  r = await raw(srv.url, '/', 'POST')
  ok('화면 주소에는 GET만', r.status === 405)

  const res = await fetch(srv.url + '/api/projects/x/spec?a=1', {
    method: 'POST',
    headers: { 'X-StudioBridge-Key': 'test-key', 'content-type': 'application/json' },
    body: JSON.stringify({ hello: '안녕' }),
  })
  const got = seen.at(-1)
  ok('/api는 서버로 넘긴다 (주소·방식·본문·팀 키 헤더 그대로)',
    res.status === 200 && got.method === 'POST' && got.url === '/api/projects/x/spec?a=1' && got.key === 'test-key' && got.body.includes('안녕'))
  r = await raw(srv.url, '/api/missing')
  ok('서버의 응답 코드를 그대로 돌려준다', r.status === 404)

  await new Promise((r2) => api.close(r2))
  api.closeAllConnections?.()
  r = await raw(srv.url, '/api/health')
  ok('서버가 꺼져 있으면 502와 안내', r.status === 502 && r.body.includes('연결'))
  await srv.close()

  const first = await localServer.start({ webDir: web, apiUrl, port: 0 })
  const fixed = Number(new URL(first.url).port)
  const second = await localServer.start({ webDir: web, apiUrl, port: fixed })
  ok('정해 둔 포트가 쓰이고 있으면 빈 포트로 연다', second.url !== first.url && (await raw(second.url, '/')).status === 200)
  await first.close()
  await second.close()
  const again = await localServer.start({ webDir: web, apiUrl, port: fixed })
  ok('정해 둔 포트가 비어 있으면 그 포트로 연다', again.url === first.url)
  await again.close()

  let failed = false
  try {
    await localServer.start({ webDir: path.join(dir, 'none'), apiUrl })
  } catch {
    failed = true
  }
  ok('웹 화면이 없으면 켜지 않고 이유를 알린다', failed)

  const d = settings.load(dir, {})
  ok('설정이 없으면 팀 서버 주소', d.apiUrl === `http://${settings.TEAM_HOST}:8000` && d.syncUrl === `ws://${settings.TEAM_HOST}:1234` && settings.hostShown(d) === settings.TEAM_HOST)
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ apiUrl: 'http://10.0.0.5:8000/', syncUrl: 'javascript:alert(1)' }))
  const f = settings.load(dir, {})
  ok('설정 파일의 주소를 쓰고, 이상한 주소는 버린다', f.apiUrl === 'http://10.0.0.5:8000' && f.syncUrl === settings.DEFAULTS.syncUrl)
  const e = settings.load(dir, { STUDIO_BRIDGE_SYNC_URL: 'ws://10.0.0.5:1234' })
  ok('환경 변수가 설정 파일보다 먼저', e.syncUrl === 'ws://10.0.0.5:1234')

  const sdir = path.join(dir, 'save')
  const saved = settings.save(sdir, { host: ' 10.0.0.7 ' })
  ok('컴퓨터 주소 하나로 서버·실시간 주소를 만들어 저장한다', !saved.error && settings.load(sdir, {}).apiUrl === 'http://10.0.0.7:8000' && settings.load(sdir, {}).syncUrl === 'ws://10.0.0.7:1234')
  const hosts = { 'my-mac.local': 'my-mac.local', 'http://10.0.0.7:8000/': '10.0.0.7', 'ws://10.0.0.7:1234': '10.0.0.7', '10.0.0.7:8000': '10.0.0.7', '2001:db8::1': '[2001:db8::1]', '[2001:db8::1]': '[2001:db8::1]', 'http://[2001:db8::1]:8000': '[2001:db8::1]' }
  ok('앞머리·포트가 붙어 있어도, IPv6에 대괄호가 없어도 알아본다', Object.entries(hosts).every(([input, want]) => settings.hostOf(input) === want))
  const v6 = settings.save(sdir, { host: '2001:db8::1' })
  ok('IPv6 주소는 대괄호로 감싸 저장한다', v6.apiUrl === 'http://[2001:db8::1]:8000' && v6.syncUrl === 'ws://[2001:db8::1]:1234' && settings.hostShown(v6) === '2001:db8::1')
  ok('알아볼 수 없는 주소는 저장하지 않는다', ['a b', 'http://', 'user:pw@host', '::::'].every((bad) => Boolean(settings.save(sdir, { host: bad }).error)) && settings.load(sdir, {}).apiUrl === 'http://[2001:db8::1]:8000')
  ok('빈 칸으로 저장하면 이 PC의 서버를 쓴다 (팀 서버로 돌아가지 않는다)', settings.save(sdir, { host: '' }).apiUrl === settings.LOCAL.apiUrl && settings.load(sdir, {}).syncUrl === settings.LOCAL.syncUrl && settings.hostShown(settings.load(sdir, {})) === '')
  ok('팀 서버 주소를 넣으면 팀 서버로 돌아간다', settings.save(sdir, { host: settings.TEAM_HOST }).apiUrl === settings.DEFAULTS.apiUrl)
  const net = settings.save(sdir, { host: ' https://a-b-c.trycloudflare.com/ ' })
  const netLoaded = settings.load(sdir, {})
  ok('인터넷 주소(https)는 포트 없이 서버·실시간에 같이 쓴다', !net.error && netLoaded.apiUrl === 'https://a-b-c.trycloudflare.com' && netLoaded.syncUrl === 'wss://a-b-c.trycloudflare.com')
  ok('저장한 인터넷 주소를 그대로 보여 준다', settings.hostShown(netLoaded) === 'https://a-b-c.trycloudflare.com')
  ok('https://를 빼고 넣은 임시 주소도 알아본다', settings.save(sdir, { host: 'a-b-c.trycloudflare.com' }).syncUrl === 'wss://a-b-c.trycloudflare.com')
  ok('암호화되지 않는 http 주소를 https로 바꿔 적지 않는다', settings.save(sdir, { host: 'http://10.0.0.7' }).apiUrl === 'http://10.0.0.7:8000' && settings.internetOrigin('https://u:p@host') === '')
  ok('환경 변수로 고정된 주소를 알려 준다', settings.locked({ STUDIO_BRIDGE_API_URL: 'http://a:1' }).apiUrl && !settings.locked({}).syncUrl)

  // ---------- 에이전트 연결 (가짜 claude로) ----------
  // npm이 Windows에 만드는 claude.cmd와 같은 모양의 가짜를 쓴다. 어느 OS에서든 .cmd 안의 cli.js를 셸 없이 켜는 길을 확인한다.
  {
    const log = path.join(dir, 'claude.log')
    const npmDir = path.join(dir, 'npm')
    const cli = path.join(npmDir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js')
    fs.mkdirSync(path.dirname(cli), { recursive: true })
    // 받은 인자를 한 줄에 하나씩 적는다. FAIL 파일이 있으면 add-json이 실패한다.
    fs.writeFileSync(
      cli,
      `const fs = require('fs')\nconst a = process.argv.slice(2)\nfs.appendFileSync(${JSON.stringify(log)}, a.join('\\n') + '\\n--\\n')\n` +
        `if (a[1] === 'add-json' && fs.existsSync(${JSON.stringify(path.join(dir, 'FAIL'))})) { console.error('boom'); process.exit(1) }\n`,
    )
    const fake = path.join(npmDir, 'claude.cmd')
    fs.writeFileSync(
      fake,
      [
        '@ECHO off',
        'GOTO start',
        ':find_dp0',
        'SET dp0=%~dp0',
        'EXIT /b',
        ':start',
        'SETLOCAL',
        'CALL :find_dp0',
        'IF EXIST "%dp0%\\node.exe" (',
        '  SET "_prog=%dp0%\\node.exe"',
        ') ELSE (',
        '  SET "_prog=node"',
        ')',
        'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*',
        '',
      ].join('\r\n'),
    )
    const shim = agentModule.unwrapCmd(fake)
    ok('npm의 claude.cmd가 가리키는 cli.js를 찾아 셸 없이 켠다', shim && shim.args[0] === cli && shim.file === process.execPath)
    const user = path.join(dir, 'user data')
    const script = path.join(dir, 'server.mjs')
    fs.writeFileSync(script, '')
    const make = (command, env) => agentModule.create({ dir: user, command, script, env })
    const a = make('/Apps/Studio Bridge', { STUDIO_BRIDGE_CLAUDE_BIN: fake })

    ok('처음에는 연결 안 됨', a.status().claude && !a.status().connected && a.status().mcpReady)
    a.saveConnection({ syncUrl: 'ws://10.0.0.5:1234' })
    a.saveConnection({ teamKey: ' secret-key ' })
    const conn = JSON.parse(fs.readFileSync(a.connectionFile, 'utf8'))
    ok('접속 파일에 주소와 키를 따로 고쳐 적는다', conn.syncUrl === 'ws://10.0.0.5:1234' && conn.teamKey === 'secret-key')
    if (process.platform !== 'win32') ok('접속 파일은 나만 읽을 수 있다', (fs.statSync(a.connectionFile).mode & 0o077) === 0)

    const done = await a.connect()
    const calls = fs.readFileSync(log, 'utf8').split('--\n').filter(Boolean).map((c) => c.trimEnd().split('\n'))
    const add = calls.find((c) => c[1] === 'add-json')
    const json = add ? JSON.parse(add[3]) : {}
    ok('연결하면 Claude Code에 사용자 범위로 등록한다', !done.error && done.connected && add && add[2] === agentModule.NAME && add[4] === '--scope' && add[5] === 'user')
    ok('등록 내용: 앱 실행 파일을 Node로 돌려 MCP를 켠다', json.command === '/Apps/Studio Bridge' && json.args[0] === script && json.env.ELECTRON_RUN_AS_NODE === '1' && json.env.STUDIO_BRIDGE_CONNECTION_FILE === a.connectionFile)
    ok('등록 내용에 팀 키와 주소를 넣지 않는다', !add[3].includes('secret-key') && !add[3].includes('10.0.0.5'))
    ok('돌려주는 상태에 팀 키가 없다', !JSON.stringify(done).includes('secret-key'))
    ok('앱 자리가 바뀌면 다시 연결이 필요하다고 알린다', make('/Other/Studio Bridge', { STUDIO_BRIDGE_CLAUDE_BIN: fake }).status().moved && !a.status().moved)

    const off = await a.disconnect()
    ok('연결을 끊으면 등록을 지운다', !off.connected && fs.readFileSync(log, 'utf8').trimEnd().split('--\n').filter(Boolean).at(-1).startsWith('mcp\nremove\n' + agentModule.NAME))

    fs.writeFileSync(path.join(dir, 'FAIL'), '')
    const bad = await a.connect()
    ok('등록에 실패하면 이유를 알리고 연결됨으로 적지 않는다', Boolean(bad.error) && !bad.connected)
    const none = await make('/Apps/Studio Bridge', { STUDIO_BRIDGE_CLAUDE_BIN: path.join(dir, 'nope') }).connect()
    ok('Claude Code가 없으면 설치하라고 알린다', !none.claude && /Claude Code/.test(none.error || ''))
  }

  fs.rmSync(dir, { recursive: true, force: true })
  console.log(`\n${pass}개 통과, ${fail}개 실패`)
  process.exit(fail ? 1 : 0)
}

main()
