#!/usr/bin/env node
/**
 * 서버·동기화·웹을 한꺼번에 켠다. 저장소 최상위 폴더에서:
 *
 *     node start.cjs            이 PC(팀 키가 있으면 같은 네트워크)에서 쓴다
 *     node start.cjs --share    어느 네트워크에서나 접속할 수 있는 인터넷 주소도 같이 연다 (share.cjs)
 *
 * - Ctrl+C 한 번으로 셋이 같이 꺼진다. 하나가 먼저 꺼지면 나머지도 끈다.
 * - server/.env에 STUDIO_BRIDGE_TEAM_KEY가 있으면 공유 모드로 켠다(동기화에도 같은 키, 웹은 다른 PC에서 열 수 있게).
 * - 키 값은 화면에 출력하지 않는다.
 */

const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const readline = require('node:readline')
const share = require('./share.cjs')

const ROOT = __dirname
const WINDOWS = process.platform === 'win32'
const KEY = 'STUDIO_BRIDGE_TEAM_KEY'
const SHARE = process.argv.includes('--share')

const say = (text) => console.log(`\n▶ ${text}`)

/**
 * npm·uv를 켠다. Windows에서는 npm이 .cmd라 셸을 거쳐야 하는데, 셸에 인자를 따로 넘기면
 * 새 Node(24~)가 경고(DEP0190)를 띄운다. 그래서 Windows에서는 명령 한 줄로 합쳐 넘긴다. (인자는 모두 이 파일에 적힌 값)
 */
const command = (cmd, args) => (WINDOWS ? [[cmd, ...args].join(' '), []] : [cmd, args])
const runSync = (cmd, args, options = {}) => spawnSync(...command(cmd, args), { ...options, shell: WINDOWS })
const runChild = (cmd, args, options = {}) => spawn(...command(cmd, args), { ...options, shell: WINDOWS })
const stop = (text) => {
  console.error(`\n실행 중단: ${text}`)
  process.exit(1)
}

// 서버는 server/.env를 스스로 읽지만 동기화 서버는 읽지 않는다. 팀 키만 여기서 읽어 같이 넘긴다.
// 터미널에서 이미 준 값이 있으면(빈 값 포함) 그 값이 우선이다. 서버가 읽는 규칙과 같다.
function teamKey() {
  if (KEY in process.env) return process.env[KEY].trim()
  let text
  try {
    text = fs.readFileSync(path.join(ROOT, 'server', '.env'), 'utf8').replace(/^﻿/, '')
  } catch {
    return ''
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^export /, '')
    if (line.startsWith('#') || !line.includes('=')) continue
    const at = line.indexOf('=')
    if (line.slice(0, at).trim() !== KEY) continue
    let value = line.slice(at + 1).trim()
    if (value.length >= 2 && value[0] === value.at(-1) && `'"`.includes(value[0])) value = value.slice(1, -1)
    return value.trim()
  }
  return ''
}

// 이 PC 안에서 그 포트가 열렸는지 본다. Windows의 Vite는 localhost를 IPv6(::1)로만 열 때가 있어 둘 다 본다.
const listeningOn = (port, host) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host })
    const done = (answer) => {
      socket.destroy()
      resolve(answer)
    }
    socket.setTimeout(500)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
const listening = async (port) => (await listeningOn(port, '127.0.0.1')) || listeningOn(port, '::1')

async function main() {
  let key = teamKey()
  let cloudflared = ''
  if (SHARE) {
    cloudflared = share.findCloudflared()
    if (!cloudflared) stop(`인터넷 주소를 열려면 cloudflared가 필요합니다. 한 번만 설치하고 다시 실행하세요.\n  ${share.INSTALL_HINT}`)
    if (!key) {
      if (KEY in process.env) stop(`${KEY}가 빈 값입니다. 인터넷에 열 때는 팀 키가 꼭 있어야 합니다.`)
      key = share.newKey()
      share.appendKey(path.join(ROOT, 'server', '.env'), KEY, key)
      say('팀 키를 새로 만들어 server/.env에 적었습니다.')
    }
    if (key.length < share.MIN_SHARE_KEY) stop(`인터넷에 열 때는 팀 키가 ${share.MIN_SHARE_KEY}자 이상이어야 합니다. (server/.env의 ${KEY})`)
  }
  const shared = key !== ''
  const apiPort = Number.parseInt(process.env.STUDIO_BRIDGE_PORT || '8000', 10)
  const syncPort = Number.parseInt(process.env.PORT || '1234', 10)
  const webPort = 5173

  if (runSync('uv', ['--version']).status !== 0) {
    stop('uv가 없습니다. https://docs.astral.sh/uv/ 에서 설치한 뒤 터미널을 새로 열어 다시 실행하세요.')
  }

  const parts = [
    { name: '서버', dir: 'server', port: apiPort, cmd: 'uv', args: ['run', 'python', '-m', 'app.serve'] },
    { name: '동기화', dir: 'sync', port: syncPort, cmd: 'npm', args: ['start'] },
    { name: '웹', dir: 'web', port: webPort, cmd: 'npm', args: ['run', shared && !SHARE ? 'dev:shared' : 'dev'] },
  ]

  for (const part of parts) {
    if (await listening(part.port)) {
      stop(
        `${part.port}번 포트를 이미 다른 프로그램이 쓰고 있습니다. (${part.name})\n` +
          '전에 켜 둔 터미널이 남아 있으면 거기서 Ctrl+C로 끄고 다시 실행하세요.',
      )
    }
  }

  for (const dir of ['sync', 'web']) {
    if (fs.existsSync(path.join(ROOT, dir, 'node_modules'))) continue
    say(`${dir} 폴더에 필요한 것을 처음 한 번 설치합니다…`)
    const done = runSync('npm', ['install'], { cwd: path.join(ROOT, dir), stdio: 'inherit' })
    if (done.status !== 0) stop(`${dir} 폴더에서 npm install이 실패했습니다.`)
  }

  // PYTHONUTF8: 한국어 Windows에서 서버의 한글 출력이 cp949로 나와 이 창에서 깨지지 않게 UTF-8로 맞춘다.
  const env = { ...process.env, PYTHONUNBUFFERED: '1', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
  if (shared) env[KEY] = key
  // 밖에서는 암호화된 인터넷 주소로만 들어오게 한다. 서버는 이 PC 안에서만 연다.
  if (SHARE) env.STUDIO_BRIDGE_HOST = env.HOST = '127.0.0.1'
  if (apiPort !== 8000 && !env.STUDIO_BRIDGE_API_TARGET) env.STUDIO_BRIDGE_API_TARGET = `http://127.0.0.1:${apiPort}`
  if (syncPort !== 1234 && !env.VITE_SYNC_URL && !shared) env.VITE_SYNC_URL = `ws://localhost:${syncPort}`

  if (SHARE) say('서버를 켜고 인터넷 주소를 엽니다…')
  else say(shared ? '공유 모드로 켭니다 (팀 키 있음). 주소는 아래 [서버] 줄에 나옵니다.' : '이 PC에서만 쓰는 로컬 모드로 켭니다.')

  let stopping = false
  let exitCode = 0
  let gateway = null
  const children = []

  const kill = (child, signal) => {
    if (child.exitCode !== null || child.signalCode !== null) return
    try {
      // npm·uv가 띄운 손자 프로세스까지 같이 끈다.
      if (WINDOWS) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
      else process.kill(-child.pid, signal)
    } catch {
      /* 이미 꺼졌다 */
    }
  }

  const stopAll = () => {
    if (stopping) return
    stopping = true
    console.log('\n■ 끄는 중…')
    if (gateway) void gateway.close()
    for (const child of children) kill(child, 'SIGTERM')
    setTimeout(() => children.forEach((child) => kill(child, 'SIGKILL')), 5000).unref()
  }

  const finish = () => {
    if (!children.every((c) => c.exitCode !== null || c.signalCode !== null)) return
    console.log('■ 모두 껐습니다.')
    process.exit(exitCode)
  }

  for (const part of parts) {
    const child = runChild(part.cmd, part.args, {
      cwd: path.join(ROOT, part.dir),
      env,
      detached: !WINDOWS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    children.push(child)
    const tag = `[${part.name}]`
    for (const stream of [child.stdout, child.stderr]) {
      readline.createInterface({ input: stream }).on('line', (line) => console.log(`${tag} ${line}`))
    }
    child.on('error', (err) => {
      console.error(`${tag} 켜지 못했습니다: ${err.message}`)
      exitCode = 1
      stopAll()
    })
    child.on('close', (code) => {
      // Windows의 Ctrl+C는 이 창의 모든 프로그램에 같이 간다. 자식이 먼저 꺼질 수 있어 잠깐 기다린 뒤 판단한다.
      setTimeout(() => {
        if (!stopping) {
          console.error(`${tag} 먼저 꺼졌습니다 (종료 코드 ${code ?? '없음'}). 위 ${tag} 줄에 이유가 있습니다. 나머지도 끕니다.`)
          exitCode = 1
          stopAll()
        }
        finish()
      }, WINDOWS ? 500 : 0)
    })
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stopAll)

  const openToInternet = async () => {
    gateway = await share.startGateway({ apiPort, syncPort })
    if (stopping) return void gateway.close()
    // 터널로 온 요청은 이 PC에서 온 것처럼 보인다. 두 서버가 키를 확인하는지 보고 나서 연다.
    if (!(await share.requiresKey(gateway.port, key))) {
      console.error('\n실행 중단: 서버가 팀 키를 확인하지 않아 인터넷 주소를 열지 않았습니다.')
      exitCode = 1
      return stopAll()
    }
    if (stopping) return
    let tunnelExited = false
    const tunnel = share.startTunnel({
      bin: cloudflared,
      port: gateway.port,
      onUrl: async (url) => {
        say('인터넷 주소를 받았습니다. 밖에서 열리기까지 보통 1~3분 걸립니다. 열리면 여기에 주소를 보여 줍니다…')
        const open = await share.waitUntilOpen(url, { stopped: () => stopping || tunnelExited })
        if (stopping || tunnelExited) return
        console.log('\n════════════════════════════════════════════════════')
        console.log(`  접속 주소   ${url}`)
        console.log(`  팀 키       server/.env의 ${KEY} 값`)
        console.log('════════════════════════════════════════════════════')
        console.log('  팀원: 앱 설정(톱니바퀴) → 서버 주소와 팀 키에 넣으면 어느 네트워크에서나 접속됩니다.')
        console.log('  이 PC: 서버 주소는 비워 두고 팀 키만 넣습니다.')
        console.log('  주소는 이 창을 끄면 닫히고, 다시 켜면 바뀝니다. 컴퓨터가 잠들어도 끊깁니다.')
        if (!open) console.log('  ※ 4분 동안 밖에서 답을 확인하지 못했습니다. 몇 분 뒤에 접속해 보고, 계속 안 되면 Ctrl+C 뒤 STUDIO_BRIDGE_TUNNEL_PROTOCOL=http2 로 다시 켜세요. (server/README.md)')
        if (WINDOWS) console.log('  ※ 이 PC 브라우저에서만 안 열리면 PowerShell에서 ipconfig /flushdns 를 한 번 실행하세요.')
      },
      onExit: (why) => {
        tunnelExited = true
        const idx = children.indexOf(tunnel)
        if (idx >= 0) children.splice(idx, 1)
        if (stopping) return finish()
        console.error(`\n[인터넷] 주소가 닫혔습니다. 이 PC에서는 계속 쓸 수 있습니다. 다시 열려면 Ctrl+C 뒤에 다시 실행하세요.${why ? `\n  ${why}` : ''}`)
      },
    })
    if (!tunnelExited) children.push(tunnel)
  }

  const deadline = Date.now() + 90_000
  while (!stopping && Date.now() < deadline) {
    const up = await Promise.all(parts.map((part) => listening(part.port)))
    if (up.every(Boolean)) {
      console.log(`\n✔ 모두 켜졌습니다 → http://localhost:${webPort}`)
      console.log('  끄려면 이 창에서 Ctrl+C')
      if (SHARE) {
        await openToInternet().catch((err) => {
          console.error(`\n실행 중단: 인터넷 주소를 열지 못했습니다. ${err.message}`)
          exitCode = 1
          stopAll()
        })
      }
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  if (!stopping) console.log('\n아직 다 켜지지 않았습니다. 위에 나온 줄을 확인하세요. (끄려면 Ctrl+C)')
}

main()
