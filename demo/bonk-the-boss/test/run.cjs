#!/usr/bin/env node
/**
 * 검사 두 가지를 돌린다. (luau 명령이 있어야 한다: brew install luau)
 *
 *     node demo/bonk-the-boss/test/run.cjs
 *
 * 1. sim.test.luau  전투 규칙만 따로
 * 2. scenario.luau  가짜 Roblox(mock.luau) 위에서 서버·클라이언트 스크립트 전체
 *
 * 실제 Studio에서 돌린 것이 아니다. 진짜 Roblox의 동작과 다른 부분은 여기서 잡히지 않는다.
 */
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const SRC = path.join(__dirname, '..', 'src')
const BUNDLE = path.join(__dirname, '.bundle.luau')

function modules(dir, prefix) {
  const found = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...modules(full, `${prefix}${entry.name}/`))
    else if (entry.name.endsWith('.luau')) {
      const base = entry.name.slice(0, -5)
      const className = base.endsWith('.server') ? 'Script' : base.endsWith('.client') ? 'LocalScript' : 'ModuleScript'
      found.push({ path: prefix + base.replace(/\.(server|client)$/, ''), className, file: full })
    }
  }
  return found
}

const lines = fs.readFileSync(path.join(__dirname, 'mock.luau'), 'utf8').split('\n')
const map = [] // [시작 줄, 끝 줄, 파일]
lines.push('local MODULES = {}')
for (const mod of modules(SRC, '')) {
  const source = fs.readFileSync(mod.file, 'utf8').split('\n')
  lines.push(`MODULES[${JSON.stringify(mod.path)}] = { className = ${JSON.stringify(mod.className)}, fn = function(script, require)`)
  map.push([lines.length + 1, lines.length + source.length, path.relative(path.join(__dirname, '..'), mod.file)])
  lines.push(...source)
  lines.push('end }')
}
lines.push(
  `local loaded = {}
local byPath = {}
local function require(inst)
	local entry = rawget(inst, "_module")
	if not entry then error("require: 모듈이 아님 " .. tostring(inst), 2) end
	if loaded[inst] == nil then loaded[inst] = { entry.fn(inst, require) } end
	return loaded[inst][1]
end
for modulePath, entry in pairs(MODULES) do
	local parts = string.split(modulePath, "/")
	local parent = game:GetService(parts[1])
	for i = 2, #parts do
		local child = parent:FindFirstChild(parts[i])
		if not child then
			local isLeaf = i == #parts
			child = Instance.new(isLeaf and entry.className or (parts[i] == "StarterPlayerScripts" and "StarterPlayerScripts" or "Folder"))
			child.Name = parts[i]
			if isLeaf then rawset(child, "_module", entry) end
			child.Parent = parent
		end
		parent = child
	end
	byPath[modulePath] = parent
end
local function run(modulePath)
	local inst = byPath[modulePath]
	task.spawn(function() rawget(inst, "_module").fn(inst, require) end)
end`.split('\n'),
)
const scenario = fs.readFileSync(path.join(__dirname, 'scenario.luau'), 'utf8').split('\n')
map.push([lines.length + 1, lines.length + scenario.length, 'test/scenario.luau'])
lines.push(...scenario)
fs.writeFileSync(BUNDLE, lines.flat().join('\n'))

// 묶은 파일의 줄 번호를 원래 파일의 줄 번호로 바꿔 보여 준다.
const translate = (text) =>
  text.replace(/[^\s:]*\.bundle\.luau:(\d+)/g, (whole, n) => {
    const hit = map.find(([from, to]) => Number(n) >= from && Number(n) <= to)
    return hit ? `${hit[2]}:${Number(n) - hit[0] + 1}` : `mock:${n}`
  })

let failed = false
for (const [title, file] of [
  ['전투 규칙', 'sim.test.luau'],
  ['전체 흐름 (가짜 Roblox)', '.bundle.luau'],
]) {
  console.log(`\n=== ${title} ===`)
  const result = spawnSync('luau', [file], { cwd: __dirname, encoding: 'utf8' })
  if (result.error) {
    console.error(`luau를 실행하지 못했습니다: ${result.error.message}`)
    process.exit(1)
  }
  process.stdout.write(translate(result.stdout + result.stderr))
  if (result.status !== 0) failed = true
}
fs.rmSync(BUNDLE, { force: true })
process.exit(failed ? 1 : 0)
