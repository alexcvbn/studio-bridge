#!/usr/bin/env node
/**
 * src/ 아래의 Luau 파일을 Roblox Studio에서 여는 place 파일 하나로 묶는다.
 *
 *     node demo/bonk-the-boss/build.cjs
 *
 *   src/<서비스>/<폴더>/.../이름.luau         → ModuleScript
 *   이름.server.luau                          → Script
 *   이름.client.luau                          → LocalScript
 *
 * 결과: BonkTheBoss.rbxlx (Studio에서 열기), BonkInstaller.lua (place 파일이 안 열릴 때 쓰는 설치 플러그인)
 */
const fs = require('node:fs')
const path = require('node:path')

const SRC = path.join(__dirname, 'src')
const FOLDER_CLASS = { StarterPlayerScripts: 'StarterPlayerScripts', StarterCharacterScripts: 'StarterCharacterScripts' }

function read(dir) {
  const children = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      children.push({ name: entry.name, className: FOLDER_CLASS[entry.name] || 'Folder', children: read(full) })
    } else if (entry.name.endsWith('.luau')) {
      const base = entry.name.slice(0, -'.luau'.length)
      const className = base.endsWith('.server') ? 'Script' : base.endsWith('.client') ? 'LocalScript' : 'ModuleScript'
      children.push({ name: base.replace(/\.(server|client)$/, ''), className, source: fs.readFileSync(full, 'utf8'), children: [] })
    }
  }
  return children
}

const services = fs
  .readdirSync(SRC, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => ({ name: e.name, className: e.name, children: read(path.join(SRC, e.name)) }))

// ---- place 파일 (.rbxlx) ----
const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const cdata = (text) => `<![CDATA[${text.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]>`
let ref = 0
function item(node, depth) {
  const pad = '  '.repeat(depth)
  const props = [`${pad}    <string name="Name">${esc(node.name)}</string>`]
  if (node.source !== undefined) props.push(`${pad}    <ProtectedString name="Source">${cdata(node.source)}</ProtectedString>`)
  for (const [name, value] of Object.entries(node.bools || {})) props.push(`${pad}    <bool name="${name}">${value}</bool>`)
  return [
    `${pad}<Item class="${node.className}" referent="RBX${++ref}">`,
    `${pad}  <Properties>`,
    ...props,
    `${pad}  </Properties>`,
    ...(node.children || []).map((child) => item(child, depth + 1)),
    `${pad}</Item>`,
  ].join('\n')
}
const place = [
  { name: 'Workspace', className: 'Workspace' },
  ...services,
  // Studio Bridge 플러그인이 내 PC의 서버로 보낼 수 있게 HTTP 요청을 켜 둔다.
  { name: 'HttpService', className: 'HttpService', bools: { HttpEnabled: true } },
]
const xml = ['<roblox version="4">', ...place.map((node) => item(node, 1)), '</roblox>', ''].join('\n')
fs.writeFileSync(path.join(__dirname, 'BonkTheBoss.rbxlx'), xml)

// ---- 설치 플러그인 (.lua): 빈 장소에서 버튼 한 번으로 같은 구조를 만든다 ----
function longString(text) {
  let level = 0
  while (text.includes(`]${'='.repeat(level)}]`)) level++
  const eq = '='.repeat(level)
  return `[${eq}[\n${text}]${eq}]`
}
const lines = [
  '-- Bonk the Boss 설치 플러그인. build.cjs가 만든 파일이라 직접 고치지 않는다.',
  '-- 로컬 플러그인 폴더에 넣고 Studio를 다시 연 뒤, Plugins 탭의 "Bonk 설치"를 누른다.',
  'local toolbar = plugin:CreateToolbar("Bonk the Boss")',
  'local button = toolbar:CreateButton("Bonk 설치", "Bonk the Boss 스크립트를 이 장소에 넣는다", "")',
  'local ChangeHistoryService = game:GetService("ChangeHistoryService")',
  'local function make(parent, className, name, source)',
  '\tlocal old = parent:FindFirstChild(name)',
  '\tif old and (old.ClassName ~= className or className ~= "Folder") then old:Destroy() old = nil end',
  '\tlocal inst = old',
  '\tif not inst then',
  '\t\tinst = Instance.new(className)',
  '\t\tinst.Name = name',
  '\t\tinst.Parent = parent',
  '\tend',
  '\tif source then inst.Source = source end',
  '\treturn inst',
  'end',
  'button.Click:Connect(function()',
]
let counter = 0
function emit(node, parentVar) {
  const name = `n${++counter}`
  if (node.className === 'StarterPlayerScripts') {
    lines.push(`\tlocal ${name} = ${parentVar}:FindFirstChildOfClass("StarterPlayerScripts")`)
  } else {
    const source = node.source !== undefined ? `, ${longString(node.source)}` : ''
    lines.push(`\tlocal ${name} = make(${parentVar}, ${JSON.stringify(node.className)}, ${JSON.stringify(node.name)}${source})`)
  }
  for (const child of node.children) emit(child, name)
}
for (const service of services) {
  const name = `s${++counter}`
  lines.push(`\tlocal ${name} = game:GetService(${JSON.stringify(service.className)})`)
  for (const child of service.children) emit(child, name)
}
lines.push('\tChangeHistoryService:SetWaypoint("Bonk the Boss 설치")', '\tprint("[Bonk] 설치했습니다. 플레이를 눌러 보세요.")', 'end)', '')
fs.writeFileSync(path.join(__dirname, 'BonkInstaller.lua'), lines.join('\n'))

const count = (nodes) => nodes.reduce((sum, n) => sum + (n.source !== undefined ? 1 : 0) + count(n.children || []), 0)
console.log(`스크립트 ${count(services)}개 → BonkTheBoss.rbxlx (${Math.round(xml.length / 1024)}KB), BonkInstaller.lua`)
