/**
 * AI 에이전트(Claude Code)에 명세용 MCP를 등록한다.
 *
 * - MCP는 앱에 같이 들어 있다. 에이전트가 필요할 때 앱의 실행 파일을 Node로 돌려 켠다(ELECTRON_RUN_AS_NODE).
 *   그래서 사용자 PC에 Node가 없어도 된다.
 * - 등록은 Claude Code의 명령(`claude mcp add-json … --scope user`)으로 한다. 설정 파일을 직접 고치지 않는다.
 * - 동기화 주소와 팀 키는 등록 내용에 넣지 않는다. 앱의 사용자 데이터 폴더에 있는 접속 파일(나만 읽을 수 있음)에 두고,
 *   MCP가 켜질 때 그 파일을 읽는다. 그래서 주소나 키가 바뀌어도 다시 등록할 필요가 없다.
 */

const { execFile } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const NAME = 'studio-bridge-spec'
const CONNECTION = 'agent-connection.json'
const STATE = 'agent-state.json'

/** Claude Code 실행 파일을 찾는다. 화면에서 켠 앱은 터미널의 PATH를 모르므로 흔한 자리도 본다. */
function findClaude(env = process.env) {
  if (env.STUDIO_BRIDGE_CLAUDE_BIN) return fs.existsSync(env.STUDIO_BRIDGE_CLAUDE_BIN) ? env.STUDIO_BRIDGE_CLAUDE_BIN : ''
  const win = process.platform === 'win32'
  const names = win ? ['claude.exe', 'claude.cmd'] : ['claude']
  const home = os.homedir()
  const dirs = [
    ...(env.PATH || '').split(path.delimiter),
    path.join(home, '.local', 'bin'),
    path.join(home, '.claude', 'local'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...(win && env.APPDATA ? [path.join(env.APPDATA, 'npm')] : []),
  ]
  for (const dir of dirs) {
    if (!dir) continue
    for (const name of names) {
      const file = path.join(dir, name)
      try {
        if (fs.statSync(file).isFile()) return file
      } catch {
        /* 없으면 다음 자리 */
      }
    }
  }
  return ''
}

const run = (bin, args) =>
  new Promise((resolve) => {
    // .cmd는 셸을 거쳐야 실행된다(Windows). 그 밖에는 셸 없이 인자를 그대로 넘긴다.
    const shell = process.platform === 'win32' && /\.cmd$/i.test(bin)
    execFile(bin, args, { cwd: os.homedir(), timeout: 30_000, windowsHide: true, shell }, (error, stdout, stderr) => {
      resolve({ ok: !error, out: `${stdout || ''}${stderr || ''}`.trim() })
    })
  })

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function writePrivate(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 })
  try {
    fs.chmodSync(file, 0o600) // 이미 있던 파일도 나만 읽게
  } catch {
    /* Windows에서는 의미가 없다 */
  }
}

/**
 * dir: 사용자 데이터 폴더, command: 앱 실행 파일, script: MCP의 server.mjs.
 * 팀 키는 이 모듈 밖으로 돌려주지 않는다.
 */
function create({ dir, command, script, env = process.env }) {
  const connectionFile = path.join(dir, CONNECTION)
  const stateFile = path.join(dir, STATE)

  const entry = () => ({
    type: 'stdio',
    command,
    args: [script],
    env: { ELECTRON_RUN_AS_NODE: '1', STUDIO_BRIDGE_CONNECTION_FILE: connectionFile },
  })

  /** 접속 파일을 고친다. 준 것만 바꾸고 나머지는 그대로 둔다. */
  function saveConnection(change) {
    const now = readJson(connectionFile) || {}
    const next = {
      syncUrl: typeof change.syncUrl === 'string' ? change.syncUrl : now.syncUrl || '',
      teamKey: typeof change.teamKey === 'string' ? change.teamKey.trim() : now.teamKey || '',
    }
    writePrivate(connectionFile, next)
  }

  function status() {
    const state = readJson(stateFile)
    const connected = Boolean(state)
    return {
      claude: findClaude(env) !== '',
      connected,
      // 앱을 다른 폴더로 옮기면 등록해 둔 자리가 달라진다.
      moved: connected && (state.command !== command || state.script !== script),
      mcpReady: fs.existsSync(script),
    }
  }

  async function connect() {
    const bin = findClaude(env)
    if (!bin) return { ...status(), error: 'Claude Code를 찾지 못했습니다. 먼저 Claude Code를 설치하세요.' }
    if (!fs.existsSync(script)) return { ...status(), error: '앱 안에 명세용 MCP가 없습니다.' }
    if (!fs.existsSync(connectionFile)) saveConnection({})
    await run(bin, ['mcp', 'remove', NAME, '--scope', 'user']) // 전에 등록한 것이 있으면 바꾼다. 없으면 그냥 넘어간다.
    const added = await run(bin, ['mcp', 'add-json', NAME, JSON.stringify(entry()), '--scope', 'user'])
    if (!added.ok) return { ...status(), error: 'Claude Code에 등록하지 못했습니다.' + (added.out ? ` (${added.out.split('\n')[0].slice(0, 200)})` : '') }
    writePrivate(stateFile, { command, script })
    return status()
  }

  async function disconnect() {
    const bin = findClaude(env)
    if (bin) await run(bin, ['mcp', 'remove', NAME, '--scope', 'user'])
    fs.rmSync(stateFile, { force: true })
    return status()
  }

  return { status, connect, disconnect, saveConnection, entry, connectionFile }
}

module.exports = { create, findClaude, NAME }
