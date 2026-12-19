#!/usr/bin/env node
/**
 * 명세용 MCP 검사: 실제 MCP 클라이언트로 server.mjs를 띄워 도구를 불러 보고, 동기화 문서에 맞게 적히는지 확인한다.
 *
 *     SYNC_URL=ws://127.0.0.1:1234 node check.mjs      (앱을 켜 둔 상태에서, mcp 폴더에서)
 *
 * 검사용 기능 하나를 만들어 쓰고 끝나면 지운다. 다른 기능은 건드리지 않는다.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import WS from 'ws'
import { WebsocketProvider } from 'y-websocket'
import * as Y from 'yjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SYNC_URL = process.env.SYNC_URL || 'ws://127.0.0.1:1234'
const KEY = (process.env.STUDIO_BRIDGE_TEAM_KEY || '').trim()
const ID = 'mcp-check-feature'

const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '통과' : '실패'}  ${name}${ok || !detail ? '' : `\n      ${detail}`}`)
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// 화면 역할: 같은 문서에 따로 접속해 검사용 기능을 만들고, MCP가 적은 것을 읽는다.
const doc = new Y.Doc()
const provider = new WebsocketProvider(SYNC_URL, 'studio-bridge/main', doc, { WebSocketPolyfill: WS, disableBc: true, params: KEY ? { key: KEY } : {} })
const synced = await new Promise((resolve) => {
  const timer = setTimeout(() => resolve(false), 6000)
  provider.on('sync', (ok) => ok && (clearTimeout(timer), resolve(true)))
})
if (!synced) {
  console.error(`동기화 서버(${SYNC_URL})에 연결하지 못했습니다. 앱을 켜 둔 뒤 다시 실행하세요.`)
  process.exit(1)
}
const features = doc.getMap('v2.spec')
doc.transact(() => {
  const map = new Y.Map()
  map.set('title', 'MCP 검사용 기능')
  map.set('summary', '검사가 끝나면 지워진다.')
  map.set('rules', ['규칙 하나'])
  map.set('decided', [])
  map.set('open', ['안 정한 질문?'])
  map.set('order', 9999)
  map.set('source', 'human')
  features.set(ID, map)
})
await wait(500)

const client = new Client({ name: 'studio-bridge-check', version: '0.0.0' })
await client.connect(
  new StdioClientTransport({ command: process.execPath, args: [path.join(HERE, 'server.mjs')], env: { ...process.env, SYNC_URL, STUDIO_BRIDGE_AGENT: '검사' } }),
)
const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args })
  return { text: result.content?.[0]?.text ?? '', error: result.isError === true }
}

try {
  const tools = (await client.listTools()).tools.map((t) => t.name).sort()
  check('도구 3개가 보인다', tools.join() === 'get_feature,list_features,report_implementation', tools.join())

  let r = await call('list_features')
  check('list_features: 검사용 기능이 미구현으로 나온다', !r.error && r.text.includes(ID) && /MCP 검사용 기능 — 미구현/.test(r.text), r.text.slice(-200))

  r = await call('get_feature', { id: ID })
  check('get_feature: 규칙과 안 정한 것이 나온다', !r.error && r.text.includes('- 규칙 하나') && r.text.includes('- 안 정한 질문?'), r.text)
  check('get_feature: 안 정한 것이 있으면 choices에 적으라고 알려 준다', r.text.includes('choices'))

  r = await call('get_feature', { id: 'no-such-id' })
  check('get_feature: 없는 id는 오류', r.error)

  r = await call('report_implementation', { id: ID, choices: ['쿨타임은 3초로 했다', '쿨타임은 3초로 했다', '규칙 하나'], notes: '메모' })
  await wait(500)
  const map = features.get(ID)
  const built = map.get('built')
  check('report: 구현됨으로 적힌다', !r.error && built?.by === '검사' && built?.notes === '메모', JSON.stringify(built))
  check('report: 겹친 것과 이미 규칙인 것은 빼고 choices에 쌓인다', JSON.stringify(map.get('choices')) === '["쿨타임은 3초로 했다"]', JSON.stringify(map.get('choices')))
  check(
    'report: 그때의 명세 내용을 화면과 같은 모양으로 적는다',
    built?.text === JSON.stringify(['MCP 검사용 기능', '검사가 끝나면 지워진다.', ['규칙 하나'], [], ['안 정한 질문?']]),
    built?.text,
  )

  r = await call('list_features')
  check('list_features: 구현됨으로 바뀐다', /MCP 검사용 기능 — 구현됨/.test(r.text))

  // 사람이 명세를 고친다.
  doc.transact(() => map.set('rules', ['규칙 하나', '새 규칙']))
  await wait(500)
  r = await call('get_feature', { id: ID })
  check('명세가 바뀌면 다시 구현 필요와 바뀐 줄이 나온다', r.text.includes('다시 구현 필요') && r.text.includes('규칙과 수치에 추가: 새 규칙'), r.text)
  check('지난번에 정한 것도 같이 나온다', r.text.includes('- 쿨타임은 3초로 했다'))
} finally {
  doc.transact(() => features.delete(ID))
  await wait(500)
  await client.close()
  provider.destroy()
}

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 통과`)
process.exit(passed === results.length ? 0 : 1)
