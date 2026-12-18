#!/usr/bin/env node
/**
 * 명세용 MCP 서버. AI 에이전트가 Studio Bridge의 기능 명세를 읽고, 구현한 결과를 명세에 돌려 적는다.
 *
 * - 명세는 동기화 서버의 문서(`v2.spec`, `v2.specMeta`)에 있다. 이 프로세스는 웹 화면과 똑같이 그 문서에 접속한다.
 *   그래서 여기서 적은 것은 열려 있는 화면에 바로 나타난다.
 * - Roblox Studio에 코드를 넣는 일은 하지 않는다. 그건 에이전트가 Roblox용 MCP로 한다.
 * - 칸 이름과 textOf 규칙은 web/src/features/spec/specStore.ts와 같아야 한다. 한쪽을 바꾸면 다른 쪽도 바꾼다.
 *
 * 환경변수
 *   SYNC_URL                 동기화 서버 주소 (기본 ws://127.0.0.1:1234)
 *   STUDIO_BRIDGE_TEAM_KEY   공유 모드의 팀 키. 없으면 server/.env에서 읽는다. 값은 출력하지 않는다.
 *   STUDIO_BRIDGE_CONNECTION_FILE  데스크톱 앱이 적어 두는 접속 파일({ syncUrl, teamKey }).
 *                            앱이 등록할 때 쓴다. 위 두 변수가 있으면 그쪽이 먼저다.
 *   STUDIO_BRIDGE_AGENT      구현 기록에 남길 이름 (기본 AI)
 *
 * MCP는 표준 출력으로 말한다. 사람이 볼 기록은 표준 오류(console.error)로만 낸다.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import WS from 'ws'
import { WebsocketProvider } from 'y-websocket'
import * as Y from 'yjs'
import { z } from 'zod'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 데스크톱 앱이 적어 둔 접속 파일. 없거나 읽지 못하면 null. */
function connectionFile() {
  const file = process.env.STUDIO_BRIDGE_CONNECTION_FILE
  if (!file) return null
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    return { syncUrl: typeof data.syncUrl === 'string' ? data.syncUrl : '', teamKey: typeof data.teamKey === 'string' ? data.teamKey.trim() : '' }
  } catch {
    return { syncUrl: '', teamKey: '' }
  }
}
const FROM_APP = connectionFile()
const SYNC_URL = process.env.SYNC_URL || FROM_APP?.syncUrl || 'ws://127.0.0.1:1234'
const ROOM = 'studio-bridge/main'
const AGENT = (process.env.STUDIO_BRIDGE_AGENT || 'AI').slice(0, 40)
const MAX_LINES = 30

function teamKey() {
  const name = 'STUDIO_BRIDGE_TEAM_KEY'
  if (name in process.env) return process.env[name].trim()
  // 앱이 등록한 경우에는 앱이 아는 키만 쓴다. (저장소의 server/.env를 찾지 않는다)
  if (FROM_APP) return FROM_APP.teamKey
  try {
    const text = fs.readFileSync(path.join(ROOT, 'server', '.env'), 'utf8').replace(/^﻿/, '')
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim().replace(/^export /, '')
      const at = line.indexOf('=')
      if (line.startsWith('#') || at <= 0 || line.slice(0, at).trim() !== name) continue
      return line
        .slice(at + 1)
        .trim()
        .replace(/^['"]|['"]$/g, '')
    }
  } catch {
    // .env가 없으면 팀 키 없이 (혼자 쓰는 모드)
  }
  return ''
}

// ---------- 동기화 문서 ----------
const doc = new Y.Doc()
const key = teamKey()
const provider = new WebsocketProvider(SYNC_URL, ROOM, doc, { WebSocketPolyfill: WS, disableBc: true, params: key ? { key } : {} })
const features = doc.getMap('v2.spec')
const meta = doc.getMap('v2.specMeta')

let synced = false
const waiting = new Set()
provider.on('sync', (ok) => {
  if (!ok) return
  synced = true
  waiting.forEach((resolve) => resolve())
  waiting.clear()
})

/** 문서를 한 번이라도 다 받을 때까지 기다린다. 받기 전에는 "명세가 비어 있다"고 답하지 않는다. */
function ready() {
  if (synced) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      waiting.delete(done)
      reject(new Error(`Studio Bridge의 동기화 서버(${SYNC_URL})에 연결하지 못했습니다. Studio Bridge 서버가 켜져 있는지, 공유 모드라면 팀 키가 맞는지 확인하세요.`))
    }, 8000)
    waiting.add(done)
  })
}

const lines = (value) => (Array.isArray(value) ? value.map(String) : [])

function read(id, map) {
  return {
    id,
    title: String(map.get('title') ?? ''),
    summary: String(map.get('summary') ?? ''),
    rules: lines(map.get('rules')),
    decided: lines(map.get('decided')),
    open: lines(map.get('open')),
    choices: lines(map.get('choices')),
    built: map.get('built') ?? null,
    order: Number(map.get('order')) || 0,
  }
}
const all = () => [...features.entries()].map(([id, map]) => read(id, map)).sort((a, b) => a.order - b.order)

// specStore.ts의 textOf, statusOf와 같다.
const textOf = (f) => JSON.stringify([f.title, f.summary, f.rules, f.decided, f.open])
const statusOf = (f) => (!f.built ? 'none' : f.built.text === textOf(f) ? 'built' : 'stale')
const STATUS = { none: '미구현', built: '구현됨', stale: '다시 구현 필요 (구현한 뒤에 명세가 바뀜)' }

const bullet = (list) => (list.length ? list.map((line) => `- ${line}`).join('\n') : '(없음)')

/** 마지막으로 구현했을 때와 지금 명세의 차이. 에이전트가 바뀐 부분만 다시 만들 수 있게 한다. */
function changesSince(feature) {
  let old
  try {
    const [title, summary, rules, decided, open] = JSON.parse(feature.built.text)
    old = { title, summary, rules: lines(rules), decided: lines(decided), open: lines(open) }
  } catch {
    return '지난 구현 때의 명세를 읽지 못했습니다. 기능 전체를 다시 확인하세요.'
  }
  const out = []
  if (old.title !== feature.title) out.push(`이름: "${old.title}" → "${feature.title}"`)
  if (old.summary !== feature.summary) out.push(`설명이 바뀜. 전: ${old.summary}`)
  for (const [field, label] of [
    ['rules', '규칙과 수치'],
    ['decided', '정한 것'],
    ['open', '아직 안 정한 것'],
  ]) {
    const added = feature[field].filter((line) => !old[field].includes(line))
    const removed = old[field].filter((line) => !feature[field].includes(line))
    for (const line of added) out.push(`${label}에 추가: ${line}`)
    for (const line of removed) out.push(`${label}에서 빠짐: ${line}`)
  }
  return out.length ? bullet(out) : '(차이를 찾지 못했습니다)'
}

function describe(feature, index) {
  const status = statusOf(feature)
  const parts = [
    `# ${String(index + 1).padStart(2, '0')} ${feature.title}`,
    `id: ${feature.id}`,
    `구현 상태: ${STATUS[status]}`,
    '',
    '## 플레이어가 겪는 일',
    feature.summary || '(없음)',
    '',
    '## 규칙과 수치 (그대로 지킨다)',
    bullet(feature.rules),
    '',
    '## 정한 것 (회의에서 고른 것과 이유. 구현 범위를 정한다)',
    bullet(feature.decided),
    '',
    '## 아직 안 정한 것 (사람이 답하지 않은 질문)',
    bullet(feature.open),
  ]
  if (feature.open.length) {
    parts.push(
      '',
      '안 정한 것이 남아 있습니다. 사용자에게 먼저 물어볼 수 있으면 물어보세요. 물을 수 없으면 기획의 의도에 맞게 스스로 정해 구현하고, 정한 값을 report_implementation의 choices에 빠짐없이 적으세요.',
    )
  }
  if (feature.choices.length) {
    parts.push('', '## 지난번에 AI가 정했고 사람이 아직 확인하지 않은 것 (사람이 바꾸지 않는 한 그대로 둔다)', bullet(feature.choices))
  }
  if (status === 'stale') parts.push('', '## 지난 구현 뒤에 바뀐 것 (이 부분을 다시 구현한다)', changesSince(feature))
  if (feature.built?.notes) parts.push('', '## 지난 구현 메모', feature.built.notes)
  return parts.join('\n')
}

const text = (value) => ({ content: [{ type: 'text', text: value }] })
const failure = (value) => ({ content: [{ type: 'text', text: value }], isError: true })

async function guarded(run) {
  try {
    await ready()
    return await run()
  } catch (err) {
    return failure(err instanceof Error ? err.message : String(err))
  }
}

// ---------- MCP ----------
const server = new McpServer(
  { name: 'studio-bridge-spec', version: '0.1.0' },
  {
    instructions: [
      'Studio Bridge의 기능 명세입니다. 팀이 기획 회의에서 정한 것을 기능 단위로 정리한 문서이고, 이 명세대로 Roblox 게임을 구현합니다.',
      '순서: (1) list_features로 전체와 구현 상태를 본다. (2) 구현할 기능마다 get_feature로 규칙을 읽는다. 상태가 "미구현"이거나 "다시 구현 필요"인 기능만 만든다.',
      '(3) Roblox Studio용 MCP로 구현한다. 이 서버는 Studio를 건드리지 않는다. (4) 기능 하나를 끝낼 때마다 report_implementation으로 보고한다.',
      '명세에 적힌 규칙과 수치는 바꾸지 않는다. 명세에 없어서 스스로 정한 값·동작과 명세와 다르게 만든 부분은 모두 choices에 적는다. 사람이 그것을 읽고 받아들이거나 고친다.',
    ].join('\n'),
  },
)

server.registerTool(
  'list_features',
  {
    title: '기능 목록',
    description: '게임 소개와 모든 기능의 id, 이름, 구현 상태(미구현 / 구현됨 / 다시 구현 필요), 안 정한 것의 수를 돌려준다. 작업을 시작할 때 먼저 부른다.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  () =>
    guarded(() => {
      const list = all()
      if (list.length === 0) return text('명세가 비어 있습니다. Studio Bridge의 명세 화면에서 먼저 "AI로 정리"로 명세를 만들어야 합니다.')
      const rows = list.map((f, i) => {
        const open = f.open.length ? ` · 안 정한 것 ${f.open.length}개` : ''
        return `${String(i + 1).padStart(2, '0')} ${f.title} — ${STATUS[statusOf(f)]}${open}\n   id: ${f.id}\n   ${f.summary}`
      })
      const overview = String(meta.get('overview') ?? '').trim()
      const head = overview ? [`게임 소개: ${overview}`, ''] : []
      return text([...head, `기능 ${list.length}개`, '', ...rows].join('\n'))
    }),
)

server.registerTool(
  'get_feature',
  {
    title: '기능 하나 읽기',
    description:
      '기능 하나의 명세 전체를 돌려준다: 플레이어가 겪는 일, 규칙과 수치, 정한 것, 아직 안 정한 것. "다시 구현 필요"인 기능은 지난 구현 뒤에 무엇이 바뀌었는지도 함께 준다. 구현하기 직전에 부른다.',
    inputSchema: { id: z.string().describe('list_features가 준 기능 id') },
    annotations: { readOnlyHint: true },
  },
  ({ id }) =>
    guarded(() => {
      const list = all()
      const index = list.findIndex((f) => f.id === id)
      if (index < 0) return failure(`id가 ${id}인 기능이 없습니다. list_features로 id를 다시 확인하세요.`)
      return text(describe(list[index], index))
    }),
)

server.registerTool(
  'report_implementation',
  {
    title: '구현 보고',
    description:
      '기능 하나의 구현을 마쳤다고 명세에 적는다. 기능이 "구현됨"으로 바뀌고, choices는 사람이 확인할 "AI가 구현하며 정한 것"에 쌓인다. Roblox Studio에 실제로 구현하고 나서 부른다.',
    inputSchema: {
      id: z.string().describe('구현한 기능의 id'),
      choices: z
        .array(z.string().min(1).max(400))
        .max(MAX_LINES)
        .default([])
        .describe(
          '명세에 없어서 스스로 정한 값과 동작, 명세와 다르게 만든 부분. 한 줄에 하나, 기획자가 읽을 한국어 문장으로 (예: "돌진 쿨타임은 3초로 했다"). 코드 용어를 쓰지 않는다. 없으면 빈 배열.',
        ),
      notes: z.string().max(600).default('').describe('기획자에게 남길 짧은 메모. 예: 아직 못 만든 부분, 플레이할 때 확인해 달라는 것. 없으면 빈 문자열.'),
    },
  },
  ({ id, choices, notes }) =>
    guarded(() => {
      const map = features.get(id)
      if (!map) return failure(`id가 ${id}인 기능이 없습니다. list_features로 id를 다시 확인하세요.`)
      const feature = read(id, map)
      const added = [...new Set(choices.map((line) => line.trim()).filter(Boolean))].filter(
        (line) => !feature.choices.includes(line) && !feature.rules.includes(line),
      )
      doc.transact(() => {
        if (added.length) map.set('choices', [...feature.choices, ...added].slice(-MAX_LINES))
        // 지금 명세 내용을 같이 적어 둔다. 나중에 명세가 바뀌면 화면과 이 서버가 "다시 구현 필요"로 본다.
        map.set('built', { at: Date.now(), by: AGENT, text: textOf(feature), notes: notes.trim() })
      }, 'mcp')
      const open = feature.open.length ? ` 안 정한 것 ${feature.open.length}개가 남아 있었습니다. 그것을 어떻게 정했는지 choices에 모두 들어갔는지 확인하세요.` : ''
      return text(`"${feature.title}"을 구현됨으로 적었습니다. 사람이 확인할 "AI가 정한 것" ${added.length}개를 더했습니다.${open}`)
    }),
)

await server.connect(new StdioServerTransport())
console.error(`[studio-bridge-spec] 준비됨. 동기화 서버: ${SYNC_URL}`)
