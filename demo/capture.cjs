#!/usr/bin/env node
/**
 * 캔버스를 그림으로 저장한다. 회의가 끝날 때마다 그때의 모습을 남기는 데 쓴다.
 *
 *     node demo/capture.cjs "1차 회의 후"
 *
 * - 켜져 있는 웹(기본 http://localhost:5173, 다른 주소는 WEB_URL)을 화면 없는 Chrome으로 열어 찍는다.
 * - 이름이 "N차 ·"로 시작하는 캔버스마다 두 장: 캔버스만 / 채팅을 편 전체 화면.
 * - outputs/회의기록/<이름>/ 아래에 PNG로 저장한다.
 * - Chrome이 다른 곳에 있으면 CHROME으로 경로를 준다. 내 Chrome의 로그인·기록은 쓰지 않는다(임시 프로필).
 */

const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const WEB = process.env.WEB_URL || 'http://localhost:5173'
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const THEME = process.env.THEME === 'light' ? 'light' : 'dark'
const WIDTH = 1920
const HEIGHT = 1200
const label = process.argv[2]
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  if (!label) {
    console.error('쓰는 법: node demo/capture.cjs "<저장할 폴더 이름>"   예: node demo/capture.cjs "1차 회의 후"')
    process.exit(1)
  }
  if (!fs.existsSync(CHROME)) {
    console.error(`Chrome을 찾지 못했습니다: ${CHROME}\nCHROME=<경로>로 알려 주세요.`)
    process.exit(1)
  }
  const outDir = path.join(__dirname, '..', 'outputs', '회의기록', label)
  fs.mkdirSync(outDir, { recursive: true })

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-capture-'))
  const chrome = spawn(
    CHROME,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, '--hide-scrollbars', '--no-first-run', 'about:blank'],
    { stdio: 'ignore' },
  )
  const finish = async (code) => {
    // Chrome이 완전히 꺼진 뒤에 임시 프로필을 지운다.
    const gone = new Promise((resolve) => chrome.once('exit', resolve))
    chrome.kill()
    await Promise.race([gone, sleep(3000)])
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    } catch {
      /* 임시 폴더라 남아도 시스템이 치운다 */
    }
    process.exit(code)
  }

  try {
    // Chrome이 고른 디버깅 포트를 읽는다.
    let port = ''
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(100)
      try {
        port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim()
      } catch {
        /* 아직 안 떴다 */
      }
    }
    if (!port) throw new Error('Chrome이 뜨지 않았습니다.')
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const socket = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = () => reject(new Error('Chrome에 연결하지 못했습니다.'))
    })
    let seq = 0
    const waiting = new Map()
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data)
      const done = waiting.get(message.id)
      if (!done) return
      waiting.delete(message.id)
      if (message.error) done.reject(new Error(message.error.message))
      else done.resolve(message.result)
    }
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        waiting.set(++seq, { resolve, reject })
        socket.send(JSON.stringify({ id: seq, method, params }))
      })
    const run = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
      return result.value
    }
    const until = async (expression, what, ms = 15000) => {
      const end = Date.now() + ms
      while (Date.now() < end) {
        if (await run(expression)) return
        await sleep(150)
      }
      throw new Error(`기다리다 멈췄습니다: ${what}`)
    }
    const shot = async (file, clip) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) })
      fs.writeFileSync(path.join(outDir, file), Buffer.from(data, 'base64'))
      console.log(`저장: outputs/회의기록/${label}/${file}`)
    }

    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: false })
    await send('Page.enable')
    await send('Page.navigate', { url: WEB })
    await until(`document.readyState === 'complete'`, '웹 열기')
    // 이름과 테마를 정해 두고 다시 연다. (찍는 사람이 "이름 없음"으로 보이지 않게)
    await run(`localStorage.setItem('studio-bridge.me', JSON.stringify({ name: '재민', color: '#7a4fc0' })); localStorage.setItem('studio-bridge.theme', '${THEME}')`)
    await send('Page.navigate', { url: WEB })
    await until(`document.querySelectorAll('.canvas-name').length > 0`, `캔버스 목록 (${WEB}이 켜져 있나요?)`)
    await sleep(1200)

    const names = (await run(`[...document.querySelectorAll('.canvas-name')].map((b) => b.textContent.trim())`)).filter((n) => /^\d+차 ·/.test(n))
    if (names.length === 0) throw new Error('"N차 ·"로 시작하는 캔버스가 없습니다. 먼저 node demo/record-meetings.cjs 를 돌리세요.')

    for (const name of names) {
      const quoted = JSON.stringify(name)
      await run(`[...document.querySelectorAll('.canvas-name')].find((b) => b.textContent.trim() === ${quoted}).click()`)
      await until(`document.querySelectorAll('.react-flow__node').length > 0`, `${name} 항목`)
      await sleep(700)
      // 채팅을 접은 채로 캔버스를 화면에 맞춘다.
      await run(`document.querySelector('.chat[data-open] .chat-toggle')?.click()`)
      await sleep(300)
      await run(`document.querySelector('.react-flow__controls-fitview').click()`)
      await sleep(900)
      // 항목이 놓인 범위에 여백만 조금 두고 자른다. (빈 바탕이 크게 남지 않게)
      const box = await run(`(() => {
        const pane = document.querySelector('.react-flow').getBoundingClientRect()
        const rects = [...document.querySelectorAll('.react-flow__node')].map((n) => n.getBoundingClientRect())
        const pad = 56
        const left = Math.max(pane.left, Math.min(...rects.map((r) => r.left)) - pad)
        const top = Math.max(pane.top, Math.min(...rects.map((r) => r.top)) - pad)
        const right = Math.min(pane.right, Math.max(...rects.map((r) => r.right)) + pad)
        const bottom = Math.min(pane.bottom, Math.max(...rects.map((r) => r.bottom)) + pad)
        return { x: left, y: top, width: right - left, height: bottom - top }
      })()`)
      const safe = name.replace(/[\\/:*?"<>|]/g, '')
      // 캔버스만 찍을 때는 도구 막대와 확대 버튼을 잠깐 숨긴다.
      await run(`(() => { const s = document.createElement('style'); s.id = 'capture-hide'; s.textContent = '.toolbar, .context-bar, .board-notice, .react-flow__controls, .react-flow__attribution { visibility: hidden !important }'; document.head.append(s) })()`)
      await sleep(150)
      await shot(`${safe}.png`, box)
      await run(`document.getElementById('capture-hide')?.remove()`)
      // 채팅을 펴고 전체 화면을 찍는다.
      await run(`document.querySelector('.chat:not([data-open]) .chat-toggle')?.click()`)
      await sleep(500)
      await run(`document.querySelector('.react-flow__controls-fitview').click()`)
      await run(`(() => { const log = document.querySelector('.chat-log'); if (log) log.scrollTop = log.scrollHeight })()`)
      await sleep(900)
      await shot(`${safe} (화면).png`)
    }
    await finish(0)
  } catch (err) {
    console.error(`캡처 실패: ${err.message}`)
    await finish(1)
  }
}

main()
