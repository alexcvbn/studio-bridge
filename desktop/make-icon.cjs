/** assets/icon.svg를 assets/icon.png(1024×1024, 투명 배경)로 그린다. 실행: npx electron make-icon.cjs */
const fs = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow } = require('electron')

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } })
  const svg = fs.readFileSync(path.join(__dirname, 'assets', 'icon.svg'), 'utf8')
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg.replace('<svg ', '<svg width="1024" height="1024" style="display:block" ')}</body></html>`
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  await new Promise((r) => setTimeout(r, 300))
  const image = (await win.webContents.capturePage()).resize({ width: 1024, height: 1024 })
  fs.writeFileSync(path.join(__dirname, 'assets', 'icon.png'), image.toPNG())
  app.quit()
})
