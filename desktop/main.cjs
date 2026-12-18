/**
 * Studio Bridge 데스크톱 앱.
 *
 * 창 하나에 웹 화면을 띄운다. 화면과 /api 중계는 앱 안의 작은 서버(local-server.cjs)가 맡고,
 * 제품 API 서버와 동기화 서버는 앱 밖(이 PC 또는 팀 서버)에 켜져 있어야 한다.
 * 명세용 MCP는 앱에 같이 들어 있고, 화면의 설정에서 AI 에이전트에 연결한다(agent.cjs).
 */

const path = require('node:path')
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron')
const agentModule = require('./agent.cjs')
const localServer = require('./local-server.cjs')
const settings = require('./settings.cjs')

// 같은 앱을 두 번 켜면 먼저 켠 창을 앞으로 가져온다.
if (!app.requestSingleInstanceLock()) app.quit()

// Windows: 작업 표시줄에서 설치한 앱과 같은 아이콘·이름으로 묶이게 한다. (package.json의 appId)
if (process.platform === 'win32') app.setAppUserModelId('dev.studiobridge.desktop')

// 앱 화면의 주소. 바꾸면 사용자가 저장해 둔 이름과 팀 키가 보이지 않게 된다.
const PORT = 47821

let win = null
let server = null
let agent = null

const webDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'web', 'dist'))

function createWindow(origin, syncUrl) {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Studio Bridge',
    backgroundColor: '#0d1018',
    show: false,
    // Windows·Linux: 창 위의 메뉴 줄(File Edit View…)을 숨긴다. Alt를 누르면 잠깐 보인다. 단축키는 그대로 된다.
    autoHideMenuBar: true,
    // 개발 모드에서도 작업 표시줄에 앱 아이콘이 보이게 한다. (설치한 앱은 exe 안의 아이콘을 쓴다)
    ...(process.platform !== 'darwin' && !app.isPackaged ? { icon: path.join(__dirname, 'assets', 'icon.png') } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [`--studio-bridge-sync=${syncUrl}`],
    },
  })
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => (win = null))

  // 앱 화면 밖의 주소는 창 안에서 열지 않고 기본 브라우저로 보낸다.
  const external = (url) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    external(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(origin + '/')) return
    event.preventDefault()
    external(url)
  })

  win.loadURL(origin + '/')
}

const mcpScript = () =>
  app.isPackaged ? path.join(process.resourcesPath, 'mcp', 'server.mjs') : path.join(__dirname, 'build', 'mcp', 'server.mjs')

/** 에이전트 연결 요청은 앱 화면에서 온 것만 받는다. */
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    const from = event.senderFrame?.url || ''
    if (!server || !from.startsWith(server.url + '/')) throw new Error('허용되지 않은 요청입니다.')
    return fn(...args)
  })
}

function setupAgent(conf) {
  agent = agentModule.create({ dir: app.getPath('userData'), command: process.execPath, script: mcpScript() })
  agent.saveConnection({ syncUrl: conf.syncUrl }) // MCP가 앱과 같은 동기화 서버를 보게 한다.
  handle('agent:status', () => agent.status())
  handle('agent:connect', () => agent.connect())
  handle('agent:disconnect', () => agent.disconnect())
  handle('agent:teamKey', (key) => {
    agent.saveConnection({ teamKey: typeof key === 'string' ? key.slice(0, 500) : '' })
  })
}

function setupServerSettings() {
  const dir = app.getPath('userData')
  handle('server:get', () => {
    const conf = settings.load(dir)
    const lock = settings.locked()
    return { ...conf, host: settings.hostShown(conf), teamHost: settings.TEAM_HOST, locked: lock.apiUrl || lock.syncUrl }
  })
  handle('server:set', (input) => {
    const saved = settings.save(dir, input)
    if (saved.error) return saved
    // 화면과 /api 중계가 켤 때의 주소를 쓰므로 앱을 다시 켠다.
    setTimeout(() => {
      app.relaunch()
      app.exit(0)
    }, 150)
    return saved
  })
}

async function boot() {
  if (process.platform === 'darwin' && !app.isPackaged && app.dock) {
    try {
      app.dock.setIcon(path.join(__dirname, 'assets', 'icon.png'))
    } catch {
      /* 아이콘 파일이 없어도 실행은 이어 간다 */
    }
  }
  const conf = settings.load(app.getPath('userData'))
  try {
    server = await localServer.start({ webDir: webDir(), apiUrl: conf.apiUrl, port: PORT })
  } catch (err) {
    dialog.showErrorBox('Studio Bridge를 열 수 없습니다', err.message)
    app.quit()
    return
  }
  setupAgent(conf)
  setupServerSettings()
  createWindow(server.url, conf.syncUrl)
}

app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

app.whenReady().then(boot)

app.on('activate', () => {
  if (!win && server) createWindow(server.url, settings.load(app.getPath('userData')).syncUrl)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  if (server) server.close()
})
