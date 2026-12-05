#!/usr/bin/env node
/**
 * 서버·동기화·웹을 한꺼번에 켠다. 저장소 최상위 폴더에서:
 *
 *     node start.cjs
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

const ROOT = __dirname
const WINDOWS = process.platform === 'win32'
const KEY = 'STUDIO_BRIDGE_TEAM_KEY'

const say = (text) => console.log(`\n▶ ${text}`)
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

const listening = (port) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' })
    const done = (answer) => {
      socket.destroy()
      resolve(answer)
    }
    socket.setTimeout(500)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })

async function main() {
  const key = teamKey()
  const shared = key !== ''
  const apiPort = Number.parseInt(process.env.STUDIO_BRIDGE_PORT || '8000', 10)
  const syncPort = Number.parseInt(process.env.PORT || '1234', 10)
  const webPort = 5173

  if (spawnSync('uv', ['--version'], { shell: WINDOWS }).status !== 0) {
    stop('uv가 없습니다. https://docs.astral.sh/uv/ 에서 설치한 뒤 터미널을 새로 열어 다시 실행하세요.')
  }

  const parts = [
    { name: '서버', dir: 'server', port: apiPort, cmd: 'uv', args: ['run', 'python', '-m', 'app.serve'] },
    { name: '동기화', dir: 'sync', port: syncPort, cmd: 'npm', args: ['start'] },
    { name: '웹', dir: 'web', port: webPort, cmd: 'npm', args: ['run', shared ? 'dev:shared' : 'dev'] },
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
    const done = spawnSync('npm', ['install'], { cwd: path.join(ROOT, dir), stdio: 'inherit', shell: WINDOWS })
    if (done.status !== 0) stop(`${dir} 폴더에서 npm install이 실패했습니다.`)
  }

  const env = { ...process.env, PYTHONUNBUFFERED: '1' }
  if (shared) env[KEY] = key
  if (apiPort !== 8000 && !env.STUDIO_BRIDGE_API_TARGET) env.STUDIO_BRIDGE_API_TARGET = `http://127.0.0.1:${apiPort}`
  if (syncPort !== 1234 && !env.VITE_SYNC_URL && !shared) env.VITE_SYNC_URL = `ws://localhost:${syncPort}`

  say(shared ? '공유 모드로 켭니다 (팀 키 있음). 주소는 아래 [서버] 줄에 나옵니다.' : '이 PC에서만 쓰는 로컬 모드로 켭니다.')

  let stopping = false
  let exitCode = 0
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
    for (const child of children) kill(child, 'SIGTERM')
    setTimeout(() => children.forEach((child) => kill(child, 'SIGKILL')), 5000).unref()
  }

  for (const part of parts) {
    const child = spawn(part.cmd, part.args, {
      cwd: path.join(ROOT, part.dir),
      env,
      shell: WINDOWS,
      detached: !WINDOWS,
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
      if (!stopping) {
        console.error(`${tag} 먼저 꺼졌습니다 (종료 코드 ${code ?? '없음'}). 위 ${tag} 줄에 이유가 있습니다. 나머지도 끕니다.`)
        exitCode = 1
        stopAll()
      }
      if (children.every((c) => c.exitCode !== null || c.signalCode !== null)) {
        console.log('■ 모두 껐습니다.')
        process.exit(exitCode)
      }
    })
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stopAll)

  const deadline = Date.now() + 90_000
  while (!stopping && Date.now() < deadline) {
    const up = await Promise.all(parts.map((part) => listening(part.port)))
    if (up.every(Boolean)) {
      console.log(`\n✔ 모두 켜졌습니다 → http://localhost:${webPort}`)
      console.log('  끄려면 이 창에서 Ctrl+C')
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  if (!stopping) console.log('\n아직 다 켜지지 않았습니다. 위에 나온 줄을 확인하세요. (끄려면 Ctrl+C)')
}

main()
