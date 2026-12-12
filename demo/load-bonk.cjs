#!/usr/bin/env node
/**
 * 예시 게임 "Bonk the Boss"를 사이트에 한 번에 넣는다. (발표 시연용)
 *
 *     node demo/load-bonk.cjs          # 넣기
 *     node demo/load-bonk.cjs clear    # 이 스크립트가 넣은 예시를 지우기 (코드 트리는 그대로 둔다)
 *
 * 하는 일 (node start.cjs로 서버를 켜 둔 상태에서 다른 창에서 실행)
 * 1. 기획방: 1·2·3차 회의 캔버스를 넣는다. (demo/record-meetings.cjs 3과 같다)
 * 2. 코드 트리: demo/bonk-the-boss/src의 스크립트를 Studio 플러그인이 보낸 것처럼 서버에 보낸다.
 *    파일 이름 규칙은 build.cjs와 같다. 이름.server.luau → Script, 이름.client.luau → LocalScript, 나머지 → ModuleScript.
 * 3. 의미 묶음: 게임 폴더를 뜻으로 묶고 회의 캔버스와 연결한다. (README의 "구조" 표 그대로)
 *
 * - 주소: API는 http://127.0.0.1:8000 (STUDIO_BRIDGE_PORT), 동기화는 ws://127.0.0.1:1234 (SYNC_URL).
 * - 팀 키: STUDIO_BRIDGE_TEAM_KEY 또는 server/.env의 같은 이름. 값은 출력하지 않는다.
 * - 이 스크립트가 만든 묶음은 ID가 bonk-로 시작한다. 직접 만든 묶음은 건드리지 않는다.
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

const ROOT = path.join(__dirname, '..')
const SRC = path.join(__dirname, 'bonk-the-boss', 'src')
const SYNC = path.join(ROOT, 'sync')
const Y = require(SYNC + '/node_modules/yjs')
const { WebsocketProvider } = require(SYNC + '/node_modules/y-websocket')
const WS = require(SYNC + '/node_modules/ws')

const API = `http://127.0.0.1:${process.env.STUDIO_BRIDGE_PORT || '8000'}/api/projects/studio-bridge/tree`
const SYNC_URL = process.env.SYNC_URL || 'ws://127.0.0.1:1234'
const ROOM = 'studio-bridge/main'
const PREFIX = 'bonk-'

function teamKey() {
  const name = 'STUDIO_BRIDGE_TEAM_KEY'
  if (name in process.env) return process.env[name].trim()
  try {
    const text = fs.readFileSync(path.join(ROOT, 'server', '.env'), 'utf8').replace(/^﻿/, '')
    for (const line of text.split(/\r?\n/)) {
      const at = line.indexOf('=')
      if (at > 0 && line.slice(0, at).trim() === name) return line.slice(at + 1).trim().replace(/^['"]|['"]$/g, '')
    }
  } catch {
    // .env가 없으면 팀 키 없이 (혼자 쓰는 모드)
  }
  return ''
}
const KEY = teamKey()

// ---------- 1. 코드 트리 ----------
// Studio 서비스의 클래스 이름. 나머지 폴더는 Folder.
const SERVICES = {
  Workspace: 'Workspace',
  ReplicatedStorage: 'ReplicatedStorage',
  ServerScriptService: 'ServerScriptService',
  StarterPlayer: 'StarterPlayer',
  StarterPlayerScripts: 'StarterPlayerScripts',
}

function buildTree() {
  const nodes = []
  const sources = {}
  const add = (parent, name, cls) => nodes.push([parent, name, cls]) - 1

  // 맵은 게임이 시작할 때 코드가 짓는다. 그래서 Workspace는 비어 있다.
  add(-1, 'Workspace', 'Workspace')

  const walk = (dir, parent, depth) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    // 폴더 먼저, 스크립트 다음 (Studio 탐색기와 비슷하게)
    for (const e of entries.filter((e) => e.isDirectory())) {
      const cls = depth <= 1 && SERVICES[e.name] ? SERVICES[e.name] : 'Folder'
      walk(path.join(dir, e.name), add(parent, e.name, cls), depth + 1)
    }
    for (const e of entries.filter((e) => e.isFile() && e.name.endsWith('.luau'))) {
      const base = e.name.slice(0, -'.luau'.length)
      const cls = base.endsWith('.server') ? 'Script' : base.endsWith('.client') ? 'LocalScript' : 'ModuleScript'
      const name = base.replace(/\.(server|client)$/, '')
      const source = fs.readFileSync(path.join(dir, e.name), 'utf8').replace(/\r\n/g, '\n')
      const lines = source.split('\n').length - (source.endsWith('\n') ? 1 : 0)
      const sig = crypto.createHash('sha1').update(source).digest('hex').slice(0, 16)
      const index = nodes.push([parent, name, cls, lines, sig]) - 1
      sources[String(index)] = source
    }
  }
  walk(SRC, -1, 0)
  return { nodes, sources }
}

async function sendTree() {
  const { nodes, sources } = buildTree()
  const body = {
    sync_id: crypto.randomUUID(),
    part: 1,
    parts: 1,
    place_name: 'Bonk the Boss',
    place_id: 0,
    truncated: false,
    nodes,
    sources,
  }
  const headers = { 'Content-Type': 'application/json' }
  if (KEY) headers['X-StudioBridge-Key'] = KEY
  let res
  try {
    res = await fetch(`${API}/sync`, { method: 'POST', headers, body: JSON.stringify(body) })
  } catch {
    throw new Error(`서버(${API})에 연결하지 못했습니다. node start.cjs로 켜 두었는지 확인하세요.`)
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.complete) throw new Error(`코드 트리를 보내지 못했습니다 (${res.status}): ${JSON.stringify(data?.detail ?? data)}`)
  const scripts = nodes.filter((n) => n.length === 5).length
  console.log(`코드 트리: 항목 ${nodes.length}개, 스크립트 ${scripts}개를 보냈습니다.`)
}

// ---------- 2. 의미 묶음 ----------
// 경로는 화면(web/src/features/code/groups.ts)과 같은 모양: 이름을 \u0001로 잇는다.
const SEP = '\u0001'
const P = (...names) => names.join(SEP)
const GROUPS = [
  {
    id: 'combat',
    name: '전투',
    summary: '충돌 규칙, 보스 두 마리의 패턴, 스킬 세 가지',
    color: '#d9482b',
    folders: [P('ReplicatedStorage', 'Bonk', 'Combat')],
    canvases: ['2'],
  },
  {
    id: 'arena',
    name: '보스전 진행',
    summary: '15초마다 시작하는 한 판, 보상과 덩어리 나르기',
    color: '#b7791f',
    folders: [P('ServerScriptService', 'Bonk', 'Arena'), P('ServerScriptService', 'Bonk', 'Loot')],
    canvases: ['2'],
  },
  {
    id: 'growth',
    name: '기지와 성장',
    summary: '거치대·강화대·진열대, 코인과 강화 단계',
    color: '#2e7d5b',
    folders: [P('ServerScriptService', 'Bonk', 'Base'), P('ServerScriptService', 'Bonk', 'Player')],
    canvases: ['3'],
  },
  {
    id: 'map',
    name: '맵',
    summary: '로비 → 방패 아레나 → 불 아레나 → 잠긴 문',
    color: '#2f6fb7',
    folders: [P('ServerScriptService', 'Bonk', 'Map')],
    canvases: ['3'],
  },
  {
    id: 'controls',
    name: '조작과 화면',
    summary: '당겼다 놓기 조준, 위에서 보는 카메라, 화면 표시',
    color: '#7a4fc0',
    folders: [P('StarterPlayer', 'StarterPlayerScripts', 'Bonk')],
    canvases: ['1'],
  },
]

async function connect() {
  const doc = new Y.Doc()
  const provider = new WebsocketProvider(SYNC_URL, ROOM, doc, { WebSocketPolyfill: WS, disableBc: true, params: KEY ? { key: KEY } : {} })
  const synced = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 6000)
    provider.on('sync', (ok) => {
      if (!ok) return
      clearTimeout(timer)
      resolve(true)
    })
  })
  if (!synced) throw new Error(`동기화 서버(${SYNC_URL})에 연결하지 못했습니다. node start.cjs로 켜 두었는지 확인하세요.`)
  return { doc, provider }
}

async function writeGroups(clear) {
  const { doc, provider } = await connect()
  const groups = doc.getMap('v2.groups')
  doc.transact(() => {
    for (const id of [...groups.keys()]) if (id.startsWith(PREFIX)) groups.delete(id)
    if (clear) return
    const others = [...groups.values()].map((g) => Number(g.get('order')) || 0)
    const base = others.length ? Math.max(...others) + 1 : 0
    GROUPS.forEach((g, i) => {
      const map = new Y.Map()
      map.set('name', g.name)
      map.set('summary', g.summary)
      map.set('color', g.color)
      map.set('order', base + i)
      map.set('source', 'human')
      const folders = new Y.Map()
      // 지문(sig)은 화면이 새 트리를 받을 때 같은 경로를 찾아 맞춰 준다.
      for (const f of g.folders) folders.set(f, { sig: '' })
      map.set('folders', folders)
      const canvases = new Y.Map()
      for (const c of g.canvases) canvases.set(PREFIX + c, true)
      map.set('canvases', canvases)
      groups.set(PREFIX + g.id, map)
    })
  })
  await new Promise((resolve) => setTimeout(resolve, 800))
  provider.destroy()
  console.log(clear ? '예시 묶음을 지웠습니다.' : `의미 묶음 ${GROUPS.length}개를 만들고 회의 캔버스와 연결했습니다.`)
}

// ---------- 실행 ----------
async function main() {
  const clear = process.argv[2] === 'clear'
  const meetings = spawnSync(process.execPath, [path.join(__dirname, 'record-meetings.cjs'), clear ? 'clear' : '3'], { stdio: 'inherit' })
  if (meetings.status !== 0) process.exit(meetings.status ?? 1)
  if (!clear) await sendTree()
  await writeGroups(clear)
  if (!clear) console.log('\n끝났습니다. 브라우저에서 http://localhost:5173 을 새로 고치세요.')
  process.exit(0)
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
