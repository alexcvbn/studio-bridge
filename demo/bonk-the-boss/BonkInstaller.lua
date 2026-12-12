-- Bonk the Boss 설치 플러그인. build.cjs가 만든 파일이라 직접 고치지 않는다.
-- 로컬 플러그인 폴더에 넣고 Studio를 다시 연 뒤, Plugins 탭의 "Bonk 설치"를 누른다.
local toolbar = plugin:CreateToolbar("Bonk the Boss")
local button = toolbar:CreateButton("Bonk 설치", "Bonk the Boss 스크립트를 이 장소에 넣는다", "")
local ChangeHistoryService = game:GetService("ChangeHistoryService")
local function make(parent, className, name, source)
	local old = parent:FindFirstChild(name)
	if old and (old.ClassName ~= className or className ~= "Folder") then old:Destroy() old = nil end
	local inst = old
	if not inst then
		inst = Instance.new(className)
		inst.Name = name
		inst.Parent = parent
	end
	if source then inst.Source = source end
	return inst
end
button.Click:Connect(function()
	local s1 = game:GetService("ReplicatedStorage")
	local n2 = make(s1, "Folder", "Bonk")
	local n3 = make(n2, "Folder", "Combat")
	local n4 = make(n3, "ModuleScript", "ArenaSim", [[
--!nonstrict
-- 보스전 한 판의 규칙. 납작한 2D(x, z) 위에서 공들이 튕긴다.
-- Roblox 기능을 쓰지 않는 순수 계산이라 서버(ArenaService)가 매 프레임 step만 부르면 된다.
--
--   공은 알아서 튕긴다. 플레이어가 정하는 것은 쏘는 방향과 스킬 타이밍뿐이다.
--   평소 충돌: 서로 상대의 공격력만큼 깎인다.
--   돌진 중 충돌(강타): 주는 피해 2배, 받는 피해 절반.
local ArenaSim = {}
ArenaSim.__index = ArenaSim

local function normalize(x, z)
	local length = math.sqrt(x * x + z * z)
	if length ~= length or length < 0.0001 or length == math.huge then
		return nil, nil
	end
	return x / length, z / length
end

-- (ox, oz)에서 (dirX, dirZ)로 뻗은 길이 length, 반폭 halfWidth 의 띠 안에 (px, pz)가 있는가
local function inBeam(ox, oz, dirX, dirZ, length, halfWidth, px, pz)
	local rx, rz = px - ox, pz - oz
	local along = rx * dirX + rz * dirZ
	local side = rz * dirX - rx * dirZ
	return along >= 0 and along <= length and math.abs(side) <= halfWidth
end

local function bounceOffWalls(body, half)
	local limit = half - body.radius
	if body.x < -limit then
		body.x = -limit
		body.dirX = math.abs(body.dirX)
	elseif body.x > limit then
		body.x = limit
		body.dirX = -math.abs(body.dirX)
	end
	if body.z < -limit then
		body.z = -limit
		body.dirZ = math.abs(body.dirZ)
	elseif body.z > limit then
		body.z = limit
		body.dirZ = -math.abs(body.dirZ)
	end
end

-- opts: config, boss(보스 정의), brain(보스 패턴 모듈), skills({ 이름 = 모듈 }), random(선택)
function ArenaSim.new(opts)
	local config = opts.config
	local def = opts.boss
	local random = opts.random or math.random
	local angle = random() * math.pi * 2
	local self = setmetatable({}, ArenaSim)
	self.config = config
	self.half = config.ArenaHalf
	self.time = 0
	self.wakeAt = config.Round.WakeTime
	self.brain = opts.brain
	self.skills = opts.skills
	self.balls = {}
	self.order = {}
	self.events = {}
	self.over = false
	self.won = false
	self.boss = {
		def = def,
		x = 0,
		z = self.half * 0.35,
		dirX = math.cos(angle),
		dirZ = math.sin(angle),
		radius = def.radius,
		hp = def.hp,
		maxHp = def.hp,
		atk = def.atk,
		speed = def.speed,
		awake = false,
		shield = false,
		telegraph = nil, -- "shield" | "fire" | nil
		flame = false,
		aimX = 0,
		aimZ = -1,
		mem = {},
	}
	return self
end

function ArenaSim:emit(event)
	table.insert(self.events, event)
end

-- stats: { hp, atk, speed, skill }
function ArenaSim:addBall(id, stats, x, z)
	local ball = {
		id = id,
		x = x,
		z = z,
		dirX = 0,
		dirZ = 1,
		speed = stats.speed,
		radius = self.config.Player.Radius,
		hp = stats.hp,
		maxHp = stats.hp,
		atk = stats.atk,
		skill = stats.skill,
		alive = true,
		launched = false,
		dashUntil = -1,
		invUntil = -1,
		flameUntil = -1,
		flameX = 0,
		flameZ = 1,
		hitAt = -10,
		damage = 0, -- 보스에게 준 피해 = 기여도
		ready = {},
	}
	self.balls[id] = ball
	table.insert(self.order, id)
	return ball
end

-- 나간 플레이어의 공은 쓰러진 것으로 친다.
function ArenaSim:removeBall(id)
	local ball = self.balls[id]
	if ball and ball.alive then
		ball.alive = false
		ball.hp = 0
		self:emit({ type = "down", id = id })
	end
end

-- 당겼다 놓기. 아직 안 쏜 공이면 발사, 이미 굴러가는 공이면 돌진.
function ArenaSim:drag(id, dirX, dirZ)
	local ball = self.balls[id]
	if not ball or not ball.alive or self.over then
		return false
	end
	if ball.launched then
		return self:cast(id, "Dash", dirX, dirZ)
	end
	local nx, nz = normalize(dirX, dirZ)
	if not nx then
		return false
	end
	ball.dirX, ball.dirZ = nx, nz
	ball.launched = true
	self:emit({ type = "launch", id = id })
	return true
end

-- 장착한 보스 스킬 쓰기
function ArenaSim:useSkill(id, dirX, dirZ)
	local ball = self.balls[id]
	if not ball or not ball.skill then
		return false
	end
	return self:cast(id, ball.skill, dirX, dirZ)
end

function ArenaSim:cast(id, name, dirX, dirZ)
	local ball = self.balls[id]
	local def = self.config.Skills[name]
	local skill = self.skills[name]
	if not ball or not def or not skill or self.over then
		return false
	end
	if not ball.alive or not ball.launched then
		return false
	end
	if self.time < (ball.ready[name] or 0) then
		return false
	end
	local nx, nz = 0, 0
	if def.aimed then
		nx, nz = normalize(dirX or 0, dirZ or 0)
		if not nx then
			return false
		end
	end
	skill.use(self, ball, nx, nz)
	ball.ready[name] = self.time + def.cooldown
	self:emit({ type = "cast", id = id, skill = name, cooldown = def.cooldown })
	return true
end

function ArenaSim:damageBoss(ball, amount)
	local boss = self.boss
	amount = math.min(amount, boss.hp)
	if amount <= 0 then
		return 0
	end
	boss.hp -= amount
	ball.damage += amount
	return amount
end

function ArenaSim:collide(ball)
	local boss = self.boss
	local dx, dz = ball.x - boss.x, ball.z - boss.z
	local dist = math.sqrt(dx * dx + dz * dz)
	local reach = ball.radius + boss.radius
	if dist >= reach then
		return
	end
	local nx, nz = 0, -1
	if dist > 0.0001 then
		nx, nz = dx / dist, dz / dist
	end
	-- 겹치지 않게 밀어내고, 보스 쪽으로 가던 공은 튕겨 낸다.
	ball.x = boss.x + nx * reach
	ball.z = boss.z + nz * reach
	local toward = ball.dirX * nx + ball.dirZ * nz
	if toward < 0 then
		ball.dirX -= 2 * toward * nx
		ball.dirZ -= 2 * toward * nz
	end

	local now = self.time
	local rule = self.config.Hit
	if now - ball.hitAt < rule.Cooldown then
		return
	end
	ball.hitAt = now

	local strong = now < ball.dashUntil
	local dealt, taken
	if boss.shield then
		dealt = 0
		taken = boss.atk
	elseif strong then
		dealt = ball.atk * rule.StrongDeal
		taken = boss.atk * rule.StrongTake
	else
		dealt = ball.atk
		taken = boss.atk
	end
	if now < ball.invUntil then
		taken = 0
	end
	if strong then
		ball.dashUntil = now -- 돌진 한 번에 강타 한 번
	end
	dealt = self:damageBoss(ball, dealt)
	ball.hp -= taken
	self:emit({
		type = "hit",
		id = ball.id,
		strong = strong and not boss.shield,
		blocked = boss.shield,
		dealt = dealt,
		taken = taken,
		x = (ball.x + boss.x) / 2,
		z = (ball.z + boss.z) / 2,
	})
end

function ArenaSim:step(dt)
	if self.over then
		return
	end
	self.time += dt
	local now = self.time
	local boss = self.boss
	local half = self.half
	local skillDefs = self.config.Skills

	if not boss.awake and now >= self.wakeAt then
		boss.awake = true
		self:emit({ type = "wake" })
		for _, id in ipairs(self.order) do
			local ball = self.balls[id]
			if ball.alive and not ball.launched then
				local nx, nz = normalize(boss.x - ball.x, boss.z - ball.z)
				ball.dirX, ball.dirZ = nx or 0, nz or 1
				ball.launched = true
			end
		end
	end

	if boss.awake then
		self.brain.update(self, boss, dt)
		boss.x += boss.dirX * boss.speed * dt
		boss.z += boss.dirZ * boss.speed * dt
		bounceOffWalls(boss, half)
	end

	local pattern = boss.def.pattern
	local alive = 0
	for _, id in ipairs(self.order) do
		local ball = self.balls[id]
		if ball.alive then
			if ball.launched then
				local speed = ball.speed
				if now < ball.dashUntil then
					speed *= skillDefs.Dash.speedMul
				end
				ball.x += ball.dirX * speed * dt
				ball.z += ball.dirZ * speed * dt
				bounceOffWalls(ball, half)
				self:collide(ball)
				bounceOffWalls(ball, half)
			end

			-- 보스의 불길: 무적이 아니면 탄다
			if boss.flame and now >= ball.invUntil then
				if inBeam(boss.x, boss.z, boss.aimX, boss.aimZ, pattern.length, pattern.width / 2 + ball.radius, ball.x, ball.z) then
					ball.hp -= pattern.dps * dt
				end
			end

			-- 내 화염: 방패 중인 보스에게는 안 통한다
			if now < ball.flameUntil and not boss.shield then
				local flame = skillDefs.Flame
				if inBeam(ball.x, ball.z, ball.flameX, ball.flameZ, flame.length + boss.radius, flame.width / 2 + boss.radius, boss.x, boss.z) then
					self:damageBoss(ball, ball.atk * flame.dpsMul * dt)
				end
			end

			if ball.hp <= 0 then
				ball.hp = 0
				ball.alive = false
				self:emit({ type = "down", id = id })
			else
				alive += 1
			end
		end
	end

	if boss.hp <= 0 then
		boss.hp = 0
		self.over = true
		self.won = true
		self:emit({ type = "bossDown" })
	elseif alive == 0 then
		self.over = true
		self:emit({ type = "wipe" })
	elseif now >= self.config.Round.MaxTime then
		self.over = true
		self:emit({ type = "timeout" })
	end
end

-- 이번 판에서 보스 체력의 몇 할을 깎았는가 (0~1)
function ArenaSim:share(id)
	local ball = self.balls[id]
	if not ball then
		return 0
	end
	return ball.damage / self.boss.maxHp
end

return ArenaSim
]])
	local n5 = make(n3, "Folder", "Bosses")
	local n6 = make(n5, "ModuleScript", "FireBoss", [[
--!nonstrict
-- 보스 2. 가장 가까운 공을 겨눠 예고선을 보인 뒤, 그 방향으로 불을 뿜는다.
-- 방향은 예고할 때 정해지고 바뀌지 않는다. 보스 앞쪽은 위험하고 뒤쪽은 안전하다.
local FireBoss = {}

function FireBoss.update(sim, boss)
	local pattern = boss.def.pattern
	local mem = boss.mem
	local now = sim.time
	if not mem.state then
		mem.state = "rest"
		mem.untilAt = now + pattern.rest
	end
	if now < mem.untilAt then
		return
	end

	if mem.state == "rest" then
		local bestX, bestZ, bestDist
		for _, id in ipairs(sim.order) do
			local ball = sim.balls[id]
			if ball.alive then
				local dx, dz = ball.x - boss.x, ball.z - boss.z
				local dist = math.sqrt(dx * dx + dz * dz)
				if dist > 0.001 and (not bestDist or dist < bestDist) then
					bestX, bestZ, bestDist = dx / dist, dz / dist, dist
				end
			end
		end
		if bestDist then
			boss.aimX, boss.aimZ = bestX, bestZ
		end
		mem.state = "telegraph"
		mem.untilAt = now + pattern.telegraph
		boss.telegraph = "fire"
	elseif mem.state == "telegraph" then
		mem.state = "flame"
		mem.untilAt = now + pattern.flame
		boss.telegraph = nil
		boss.flame = true
	else
		mem.state = "rest"
		mem.untilAt = now + pattern.rest
		boss.flame = false
	end
end

return FireBoss
]])
	local n7 = make(n5, "ModuleScript", "ShieldBoss", [[
--!nonstrict
-- 보스 1. 주기적으로 방패를 든다. 들기 전에 예고가 보인다.
-- 방패 중에 부딪히면 보스는 피해를 받지 않는다. 방패가 내려간 틈에 돌진을 맞혀야 한다.
local ShieldBoss = {}

function ShieldBoss.update(sim, boss)
	local pattern = boss.def.pattern
	local cycle = pattern.open + pattern.telegraph + pattern.shield
	local phase = (sim.time - sim.wakeAt) % cycle
	if phase < pattern.open then
		boss.shield = false
		boss.telegraph = nil
	elseif phase < pattern.open + pattern.telegraph then
		boss.shield = false
		boss.telegraph = "shield"
	else
		boss.shield = true
		boss.telegraph = nil
	end
end

return ShieldBoss
]])
	local n8 = make(n3, "Folder", "Skills")
	local n9 = make(n8, "ModuleScript", "Dash", [[
--!nonstrict
-- 기본 스킬. 당겼다 놓은 방향으로 튀어 나간다. 돌진 중에 부딪히면 강타가 된다(ArenaSim의 충돌 규칙).
local Dash = {}

function Dash.use(sim, ball, dirX, dirZ)
	local def = sim.config.Skills.Dash
	ball.dirX = dirX
	ball.dirZ = dirZ
	ball.dashUntil = sim.time + def.duration
end

return Dash
]])
	local n10 = make(n8, "ModuleScript", "Flame", [[
--!nonstrict
-- 불 보스의 스킬. 당겼다 놓은 방향으로 2초 동안 불을 뿜는다. 공이 굴러가도 불의 방향은 그대로다.
local Flame = {}

function Flame.use(sim, ball, dirX, dirZ)
	local def = sim.config.Skills.Flame
	ball.flameX = dirX
	ball.flameZ = dirZ
	ball.flameUntil = sim.time + def.duration
end

return Flame
]])
	local n11 = make(n8, "ModuleScript", "Invincible", [[
--!nonstrict
-- 방패 보스의 스킬. 잠깐 동안 어떤 피해도 받지 않는다. 방향이 없어서 그냥 누른다.
local Invincible = {}

function Invincible.use(sim, ball)
	local def = sim.config.Skills.Invincible
	ball.invUntil = sim.time + def.duration
end

return Invincible
]])
	local n12 = make(n2, "ModuleScript", "Config", [[
--!nonstrict
-- 밸런스 숫자는 전부 여기 있다. 회의에서 정한 값이 바뀌면 이 파일만 고친다.
local Config = {}

-- 강화하기 전 공의 기본 능력치
Config.Player = {
	BaseHp = 100,
	BaseAtk = 10,
	BaseSpeed = 24, -- 1초에 가는 거리(스터드)
	Radius = 2.2,
}

-- 강화: 체력과 공격력은 상한이 없고, 속도만 10단계에서 막는다.
Config.Upgrade = {
	Hp = { label = "체력", per = 25, baseCost = 30, growth = 1.18 },
	Atk = { label = "공격력", per = 3, baseCost = 30, growth = 1.18 },
	Speed = { label = "속도", per = 1.5, baseCost = 40, growth = 1.3, max = 10 },
}
Config.UpgradeOrder = { "Hp", "Atk", "Speed" }

-- 충돌 규칙: 평소에는 서로 상대 공격력만큼 깎이고, 돌진 중이면 강타(2배로 주고 절반만 받는다).
Config.Hit = {
	Cooldown = 0.35, -- 겹쳐 있는 동안 여러 번 맞지 않게
	StrongDeal = 2,
	StrongTake = 0.5,
}

-- aimed = true 인 스킬은 "당겼다 놓기"로 방향을 준다.
Config.Skills = {
	Dash = { label = "돌진", cooldown = 3, duration = 0.7, speedMul = 2.4, aimed = true },
	Invincible = { label = "순간 무적", cooldown = 10, duration = 1.5, aimed = false },
	Flame = { label = "화염", cooldown = 12, duration = 2, length = 24, width = 7, dpsMul = 1.6, aimed = true },
}

Config.Round = {
	Interval = 15, -- 보스전은 15초마다 한 판 시작
	WakeTime = 4, -- 공을 쏠 시간. 지나면 보스가 깨어나고, 안 쏜 공은 보스 쪽으로 나간다.
	MaxTime = 90,
	ChunkShare = 0.1, -- 보스 체력의 10% 이상 깎아야 덩어리가 떨어진다
	CoinPerDamage = 0.5,
	LoseCoinRate = 0.5, -- 보스를 못 잡았을 때 코인 비율
	ResultTime = 5,
}

Config.ChunksToUnlock = 3 -- 덩어리 3개면 보스 스킬이 열린다
Config.StartCoins = 0 -- 시연할 때 바로 강화해 보려면 올린다
Config.ArenaHalf = 30 -- 아레나 한 변의 절반

-- 앞에서부터 차례로, 뒤로 갈수록 센 보스
Config.Bosses = {
	{
		id = "Shield",
		name = "방패 보스",
		hp = 450,
		atk = 12,
		speed = 12,
		radius = 5,
		reward = "Invincible",
		color = { 70, 130, 235 },
		-- 열림 → 예고 → 방패 를 되풀이한다
		pattern = { open = 3.2, telegraph = 1.2, shield = 2.4 },
	},
	{
		id = "Fire",
		name = "불 보스",
		hp = 1400,
		atk = 18,
		speed = 14,
		radius = 5.5,
		reward = "Flame",
		color = { 240, 110, 50 },
		-- 쉼 → 예고선 → 한 방향으로 불
		pattern = { rest = 3.2, telegraph = 1.0, flame = 2.2, length = 30, width = 9, dps = 45 },
	},
}

function Config.boss(id)
	for _, def in ipairs(Config.Bosses) do
		if def.id == id then
			return def
		end
	end
	return nil
end

-- level 단계에서 한 번 더 올리는 값. 상한에 닿았으면 nil.
function Config.upgradeCost(kind, level)
	local def = Config.Upgrade[kind]
	if not def then
		return nil
	end
	if def.max and level >= def.max then
		return nil
	end
	return math.floor(def.baseCost * def.growth ^ level + 0.5)
end

return Config
]])
	local s13 = game:GetService("ServerScriptService")
	local n14 = make(s13, "Folder", "Bonk")
	local n15 = make(n14, "Folder", "Arena")
	local n16 = make(n15, "ModuleScript", "ArenaService", [[
--!nonstrict
-- 보스전 한 판의 진행. 아레나마다 따로 돈다.
--   15초마다 한 판 시작 → 그때 참가 발판에 서 있는 사람이 참가 → 공을 쏘아 넣고 싸운다
--   → 쓰러지면 그 판은 끝(재투입 없음) → 끝나면 기여도만큼 코인, 10% 이상 깎았으면 덩어리가 떨어진다.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Bonk = ReplicatedStorage.Bonk
local Config = require(Bonk.Config)
local ArenaSim = require(Bonk.Combat.ArenaSim)
local BRAINS = {
	Shield = require(Bonk.Combat.Bosses.ShieldBoss),
	Fire = require(Bonk.Combat.Bosses.FireBoss),
}
local SKILLS = {
	Dash = require(Bonk.Combat.Skills.Dash),
	Invincible = require(Bonk.Combat.Skills.Invincible),
	Flame = require(Bonk.Combat.Skills.Flame),
}

local ArenaView = require(script.Parent.ArenaView)
local PlayerData = require(script.Parent.Parent.Player.PlayerData)
local ChunkService = require(script.Parent.Parent.Loot.ChunkService)
local Remotes = require(script.Parent.Parent.Remotes)

local ArenaService = {}
local fights = {} -- [player] = 지금 싸우고 있는 판

local WHITE = Color3.fromRGB(255, 255, 255)
local YELLOW = Color3.fromRGB(255, 225, 90)
local GRAY = Color3.fromRGB(190, 200, 215)

local function setWalking(player, enabled)
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.WalkSpeed = enabled and 16 or 0
	end
end

-- 참가 발판 위에 서 있는 사람들
local function playersOnPad(arena)
	local found = {}
	local pad = arena.pad
	for _, player in ipairs(Players:GetPlayers()) do
		local character = player.Character
		local root = character and character:FindFirstChild("HumanoidRootPart")
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if root and humanoid and humanoid.Health > 0 and not fights[player] and PlayerData.get(player) then
			local offset = root.Position - pad.Position
			if math.abs(offset.X) <= pad.Size.X / 2 + 1 and math.abs(offset.Z) <= pad.Size.Z / 2 + 1 and math.abs(offset.Y) < 12 then
				table.insert(found, player)
			end
		end
	end
	return found
end

local function leaveFight(player, fight)
	if fights[player] == fight then
		fights[player] = nil
	end
	if player.Parent == Players then
		player:SetAttribute("Fight", nil)
		setWalking(player, true)
	end
end

local function runRound(arena, players, fight)
	local def = arena.def
	local sim = ArenaSim.new({ config = Config, boss = def, brain = BRAINS[def.id], skills = SKILLS })
	fight.sim = sim

	-- 공은 로비 쪽 벽 앞에 나란히 놓인다.
	local entries = {}
	local byId = {}
	local gap = math.min(8, (Config.ArenaHalf * 2 - 12) / #players)
	for i, player in ipairs(players) do
		local x = (i - (#players + 1) / 2) * gap
		sim:addBall(player.UserId, PlayerData.stats(player), x, -Config.ArenaHalf + 6)
		local entry = { player = player, id = player.UserId, color = player:GetAttribute("BallColor") or WHITE }
		table.insert(entries, entry)
		byId[entry.id] = player
		fights[player] = fight
		player:SetAttribute("Fight", def.id)
		player:SetAttribute("DashReadyAt", 0)
		player:SetAttribute("SkillReadyAt", 0)
		setWalking(player, false)
	end

	local view = ArenaView.new(arena, sim, entries)
	fight.view = view
	for _, player in ipairs(players) do
		Remotes.Round:FireClient(player, "start", {
			boss = def.id,
			name = def.name,
			center = arena.center,
			half = Config.ArenaHalf,
			wake = Config.Round.WakeTime,
		})
	end

	while not sim.over do
		local dt = RunService.Heartbeat:Wait()
		for _, entry in ipairs(entries) do
			if entry.player.Parent ~= Players then
				sim:removeBall(entry.id)
			end
		end
		sim:step(math.min(dt, 0.05))

		for _, event in ipairs(sim.events) do
			local player = event.id and byId[event.id]
			if event.type == "hit" then
				if event.blocked then
					view:pop(event.x, event.z, "막힘", GRAY, false)
				elseif event.strong then
					view:pop(event.x, event.z, "강타! " .. math.floor(event.dealt + 0.5), YELLOW, true)
				else
					view:pop(event.x, event.z, tostring(math.floor(event.dealt + 0.5)), WHITE, false)
				end
			elseif event.type == "cast" and player and player.Parent == Players then
				local attribute = event.skill == "Dash" and "DashReadyAt" or "SkillReadyAt"
				player:SetAttribute(attribute, workspace:GetServerTimeNow() + event.cooldown)
			elseif event.type == "down" and player and player.Parent == Players then
				Remotes.Round:FireClient(player, "down", {})
			end
		end
		table.clear(sim.events)

		view:update()
		if sim.time < sim.wakeAt then
			arena.status.Text = string.format("%s · 당겼다 놓아 발사! %d", def.name, math.ceil(sim.wakeAt - sim.time))
		else
			arena.status.Text = string.format("%s · 체력 %d%%", def.name, math.ceil(sim.boss.hp / sim.boss.maxHp * 100))
		end
	end

	-- 보상: 기여도(보스에게 준 피해)만큼 코인, 10% 이상이면 덩어리
	arena.status.Text = sim.won and (def.name .. " 처치!") or (def.name .. "가 이겼다…")
	for _, entry in ipairs(entries) do
		local player = entry.player
		if player.Parent == Players then
			local ball = sim.balls[entry.id]
			local share = sim:share(entry.id)
			local rate = sim.won and 1 or Config.Round.LoseCoinRate
			local coins = math.floor(ball.damage * Config.Round.CoinPerDamage * rate)
			PlayerData.addCoins(player, coins)
			local chunk = sim.won and share >= Config.Round.ChunkShare
			if chunk then
				ChunkService.drop(player, def.id, arena.dropPosition)
			end
			Remotes.Round:FireClient(player, "end", {
				won = sim.won,
				name = def.name,
				share = share,
				coins = coins,
				chunk = chunk,
			})
		end
		leaveFight(player, fight)
	end

	task.wait(Config.Round.ResultTime)
	view:destroy()
end

local function runArena(arena)
	local def = arena.def
	while true do
		for remaining = Config.Round.Interval, 1, -1 do
			arena.status.Text = string.format("%s · %d초 뒤 시작\n발판에 서면 참가", def.name, remaining)
			task.wait(1)
		end
		local players = playersOnPad(arena)
		if #players > 0 then
			local fight = { arena = arena }
			local ok, problem = pcall(runRound, arena, players, fight)
			if not ok then
				-- 판이 깨져도 플레이어가 묶인 채로 남지 않게 한다.
				warn("[Bonk] 보스전 오류:", problem)
				for _, player in ipairs(players) do
					if fights[player] == fight then
						if player.Parent == Players then
							Remotes.Round:FireClient(player, "end", { won = false, name = def.name, share = 0, coins = 0, chunk = false })
						end
						leaveFight(player, fight)
					end
				end
				arena.live:ClearAllChildren()
			end
		end
	end
end

function ArenaService.init(map)
	Remotes.Input.OnServerEvent:Connect(function(player, kind, dirX, dirZ)
		local fight = fights[player]
		local sim = fight and fight.sim
		if not sim then
			return
		end
		if typeof(dirX) ~= "number" or typeof(dirZ) ~= "number" then
			dirX, dirZ = 0, 0
		end
		if kind == "drag" then
			sim:drag(player.UserId, dirX, dirZ)
		elseif kind == "skill" then
			sim:useSkill(player.UserId, dirX, dirZ)
		end
	end)

	for _, def in ipairs(Config.Bosses) do
		task.spawn(runArena, map.arenas[def.id])
	end
end

return ArenaService
]])
	local n17 = make(n15, "ModuleScript", "ArenaView", [[
--!nonstrict
-- 보스전을 눈에 보이게 한다. 규칙은 ArenaSim이 계산하고, 여기서는 그 결과대로 파트를 옮기기만 한다.
-- 공과 보스는 납작한 원판이다. 방패 예고·방패, 불 예고선·불길, 돌진·무적이 색과 재질로 구분된다.
local Debris = game:GetService("Debris")

local ArenaView = {}
ArenaView.__index = ArenaView

local UPRIGHT = CFrame.Angles(0, 0, math.rad(90)) -- 원기둥을 눕혀 원판으로
local BALL_Y = 0.8
local BOSS_Y = 1.3

local SHIELD_COLOR = Color3.fromRGB(120, 200, 255)
local WARN_COLOR = Color3.fromRGB(255, 235, 120)
local FIRE_COLOR = Color3.fromRGB(255, 120, 40)

local function disc(parent, name, radius, height, color)
	local p = Instance.new("Part")
	p.Name = name
	p.Shape = Enum.PartType.Cylinder
	p.Size = Vector3.new(height, radius * 2, radius * 2)
	p.Anchored = true
	p.CanCollide = false
	p.CanTouch = false
	p.CanQuery = false
	p.Color = color
	p.Material = Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = parent
	return p
end

local function beam(parent, name, color)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.CanCollide = false
	p.CanTouch = false
	p.CanQuery = false
	p.Color = color
	p.Material = Enum.Material.Neon
	p.Transparency = 1
	p.Size = Vector3.new(1, 0.3, 1)
	p.Parent = parent
	return p
end

-- 이름과 체력 막대
local function nameplate(adornee, text, width, offsetY, barColor)
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.new(width, 0, width * 0.28, 0)
	gui.StudsOffset = Vector3.new(0, offsetY, 0)
	gui.LightInfluence = 0
	gui.AlwaysOnTop = true

	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 0.6)
	label.BackgroundTransparency = 1
	label.TextColor3 = Color3.fromRGB(255, 255, 255)
	label.TextStrokeTransparency = 0.4
	label.Font = Enum.Font.GothamBold
	label.TextScaled = true
	label.Text = text
	label.Parent = gui

	local back = Instance.new("Frame")
	back.Position = UDim2.fromScale(0, 0.66)
	back.Size = UDim2.fromScale(1, 0.3)
	back.BackgroundColor3 = Color3.fromRGB(25, 25, 30)
	back.BorderSizePixel = 0
	back.Parent = gui

	local fill = Instance.new("Frame")
	fill.Size = UDim2.fromScale(1, 1)
	fill.BackgroundColor3 = barColor
	fill.BorderSizePixel = 0
	fill.Parent = back

	gui.Parent = adornee
	return fill
end

-- entries: { { player, id, color } }
function ArenaView.new(arena, sim, entries)
	local self = setmetatable({}, ArenaView)
	self.arena = arena
	self.sim = sim
	self.folder = arena.live
	self.balls = {}

	local boss = sim.boss
	local def = boss.def
	local color = Color3.fromRGB(def.color[1], def.color[2], def.color[3])
	self.bossColor = color
	self.ring = disc(self.folder, "Ring", boss.radius + 1.4, 0.6, SHIELD_COLOR)
	self.ring.Material = Enum.Material.Neon
	self.ring.Transparency = 1
	self.bossPart = disc(self.folder, "Boss", boss.radius, 2.2, color)
	self.bossPart:SetAttribute("BossName", def.name)
	self.bossPart:SetAttribute("MaxHp", boss.maxHp)
	self.bossPart:SetAttribute("Hp", boss.maxHp)
	self.bossFill = nameplate(self.bossPart, def.name, 12, 5, Color3.fromRGB(235, 70, 70))
	self.bossBeam = beam(self.folder, "BossFire", FIRE_COLOR)

	for _, entry in ipairs(entries) do
		local ball = sim.balls[entry.id]
		local ballPart = disc(self.folder, "Ball_" .. entry.id, ball.radius, 1.2, entry.color)
		ballPart:SetAttribute("MaxHp", ball.maxHp)
		ballPart:SetAttribute("Hp", ball.maxHp)
		self.balls[entry.id] = {
			part = ballPart,
			color = entry.color,
			fill = nameplate(ballPart, entry.player.DisplayName, 7, 3, Color3.fromRGB(90, 220, 120)),
			beam = beam(self.folder, "Flame_" .. entry.id, FIRE_COLOR),
		}
	end

	self:update()
	return self
end

function ArenaView:world(x, y, z)
	return self.arena.center + Vector3.new(x, y, z)
end

-- (x, z)에서 (dirX, dirZ)로 뻗은 띠를 놓는다
function ArenaView:placeBeam(beamPart, x, z, dirX, dirZ, length, width, transparency)
	local from = self:world(x, 0.5, z)
	local dir = Vector3.new(dirX, 0, dirZ)
	beamPart.Size = Vector3.new(width, 0.3, length)
	beamPart.CFrame = CFrame.lookAt(from + dir * (length / 2), from + dir * length)
	beamPart.Transparency = transparency
end

function ArenaView:update()
	local sim = self.sim
	local boss = sim.boss
	local blink = math.floor(sim.time * 8) % 2 == 0

	-- 보스
	local bossPosition = self:world(boss.x, BOSS_Y, boss.z)
	self.bossPart.CFrame = CFrame.new(bossPosition) * UPRIGHT
	self.ring.CFrame = CFrame.new(self:world(boss.x, 0.4, boss.z)) * UPRIGHT
	if boss.shield then
		self.ring.Color = SHIELD_COLOR
		self.ring.Transparency = 0.15
		self.bossPart.Material = Enum.Material.ForceField
	elseif boss.telegraph == "shield" then
		self.ring.Color = WARN_COLOR
		self.ring.Transparency = blink and 0.3 or 0.8
		self.bossPart.Material = Enum.Material.SmoothPlastic
	else
		self.ring.Transparency = 1
		self.bossPart.Material = Enum.Material.SmoothPlastic
	end
	self.bossPart.Transparency = boss.hp > 0 and 0 or 0.8

	local pattern = boss.def.pattern
	if boss.flame then
		self:placeBeam(self.bossBeam, boss.x, boss.z, boss.aimX, boss.aimZ, pattern.length, pattern.width, 0.2)
	elseif boss.telegraph == "fire" then
		self:placeBeam(self.bossBeam, boss.x, boss.z, boss.aimX, boss.aimZ, pattern.length, pattern.width * 0.35, blink and 0.5 or 0.8)
	else
		self.bossBeam.Transparency = 1
	end

	local bossHp = math.ceil(boss.hp)
	if self.bossPart:GetAttribute("Hp") ~= bossHp then
		self.bossPart:SetAttribute("Hp", bossHp)
		self.bossFill.Size = UDim2.fromScale(math.clamp(boss.hp / boss.maxHp, 0, 1), 1)
	end

	-- 공
	local flame = sim.config.Skills.Flame
	for id, view in pairs(self.balls) do
		local ball = sim.balls[id]
		view.part.CFrame = CFrame.new(self:world(ball.x, BALL_Y, ball.z)) * UPRIGHT
		if not ball.alive then
			view.part.Transparency = 0.75
			view.part.Material = Enum.Material.SmoothPlastic
			view.part.Color = Color3.fromRGB(90, 90, 96)
		elseif sim.time < ball.invUntil then
			view.part.Material = Enum.Material.ForceField
			view.part.Color = Color3.fromRGB(255, 255, 255)
		elseif sim.time < ball.dashUntil then
			view.part.Material = Enum.Material.Neon
			view.part.Color = view.color
		else
			view.part.Material = Enum.Material.SmoothPlastic
			view.part.Color = view.color
		end

		if ball.alive and sim.time < ball.flameUntil then
			self:placeBeam(view.beam, ball.x, ball.z, ball.flameX, ball.flameZ, flame.length, flame.width, 0.2)
		else
			view.beam.Transparency = 1
		end

		local hp = math.ceil(ball.hp)
		if view.part:GetAttribute("Hp") ~= hp then
			view.part:SetAttribute("Hp", hp)
			view.fill.Size = UDim2.fromScale(math.clamp(ball.hp / ball.maxHp, 0, 1), 1)
		end
	end
end

-- 부딪힌 자리에 잠깐 뜨는 숫자
function ArenaView:pop(x, z, text, color, big)
	local anchor = Instance.new("Part")
	anchor.Name = "Pop"
	anchor.Anchored = true
	anchor.CanCollide = false
	anchor.CanTouch = false
	anchor.CanQuery = false
	anchor.Transparency = 1
	anchor.Size = Vector3.new(0.2, 0.2, 0.2)
	anchor.Position = self:world(x, 3, z)

	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.new(big and 9 or 6, 0, big and 3 or 2, 0)
	gui.LightInfluence = 0
	gui.AlwaysOnTop = true
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextColor3 = color
	label.TextStrokeTransparency = 0.2
	label.Font = Enum.Font.GothamBlack
	label.TextScaled = true
	label.Text = text
	label.Parent = gui
	gui.Parent = anchor

	anchor.Parent = self.folder
	Debris:AddItem(anchor, 0.7)
end

function ArenaView:destroy()
	self.folder:ClearAllChildren()
end

return ArenaView
]])
	local n18 = make(n14, "Folder", "Base")
	local n19 = make(n18, "ModuleScript", "BaseService", [[
--!nonstrict
-- 내 기지. 들어온 플레이어에게 빈 칸을 하나 준다.
--   공 거치대: 내 공이 놓여 있고, 여기서 보스 스킬을 갈아 끼운다.
--   강화대:   UpgradePads
--   진열대:   훔쳐 온 덩어리를 올린다. 보스마다 3칸이 차면 그 보스의 스킬이 열린다.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage.Bonk.Config)
local PlayerData = require(script.Parent.Parent.Player.PlayerData)
local ChunkService = require(script.Parent.Parent.Loot.ChunkService)
local Remotes = require(script.Parent.Parent.Remotes)
local UpgradePads = require(script.Parent.UpgradePads)

local BaseService = {}
local plots = {}
local plotOf = {} -- [player] = plot

local EMPTY_SLOT = Color3.fromRGB(40, 40, 44)

local function refresh(plot)
	local player = plot.owner
	local record = player and PlayerData.get(player) or nil
	plot.ownerLabel.Text = player and (player.DisplayName .. "의 기지") or "빈 기지"
	plot.standPrompt.Enabled = record ~= nil
	plot.shelfPrompt.Enabled = record ~= nil

	local skill = record and record.skill
	plot.standLabel.Text = skill and ("보스 스킬: " .. Config.Skills[skill].label) or "공 거치대"

	for _, def in ipairs(Config.Bosses) do
		local have = record and record.chunks[def.id] or 0
		for i, slot in ipairs(plot.slots[def.id]) do
			local filled = i <= have
			slot.Color = filled and Color3.fromRGB(def.color[1], def.color[2], def.color[3]) or EMPTY_SLOT
			slot.Material = filled and Enum.Material.Neon or Enum.Material.SmoothPlastic
			slot.Transparency = filled and 0 or 0.6
		end
	end
	UpgradePads.refresh(plot, record)
end

function BaseService.init(map)
	plots = map.plots
	for _, plot in ipairs(plots) do
		UpgradePads.bind(plot)

		plot.standPrompt.Triggered:Connect(function(player)
			if plot.owner ~= player then
				Remotes.notify(player, "내 기지의 거치대만 쓸 수 있습니다")
				return
			end
			local skill = PlayerData.cycleSkill(player)
			if skill then
				Remotes.notify(player, "보스 스킬: " .. Config.Skills[skill].label)
			else
				Remotes.notify(player, "아직 열린 보스 스킬이 없습니다. 덩어리 " .. Config.ChunksToUnlock .. "개를 모으세요")
			end
		end)

		plot.shelfPrompt.Triggered:Connect(function(player)
			if plot.owner ~= player then
				Remotes.notify(player, "내 기지의 진열대에만 올릴 수 있습니다")
				return
			end
			local bossId = ChunkService.deliver(player)
			if not bossId then
				Remotes.notify(player, "들고 있는 덩어리가 없습니다")
				return
			end
			local opened = PlayerData.addChunk(player, bossId)
			local record = PlayerData.get(player)
			if opened then
				Remotes.notify(player, Config.Skills[opened].label .. " 스킬이 열렸습니다!")
			elseif record then
				Remotes.notify(player, string.format("%s 덩어리 %d/%d", Config.boss(bossId).name, record.chunks[bossId], Config.ChunksToUnlock))
			end
		end)

		refresh(plot)
	end

	PlayerData.onChanged(function(player)
		local plot = plotOf[player]
		if plot then
			refresh(plot)
		end
	end)
end

function BaseService.assign(player)
	for _, plot in ipairs(plots) do
		if not plot.owner then
			plot.owner = player
			plotOf[player] = plot
			player:SetAttribute("BallColor", plot.color)
			refresh(plot)
			return plot
		end
	end
	Remotes.notify(player, "빈 기지가 없습니다")
	return nil
end

function BaseService.release(player)
	local plot = plotOf[player]
	if plot then
		plotOf[player] = nil
		plot.owner = nil
		refresh(plot)
	end
end

return BaseService
]])
	local n20 = make(n18, "ModuleScript", "UpgradePads", [[
--!nonstrict
-- 기지의 강화대 세 개: 체력, 공격력, 속도. 코인을 내고 한 단계씩 올린다.
-- 체력과 공격력은 상한이 없고, 속도는 10단계까지다(조작감이 바뀌기 때문).
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage.Bonk.Config)
local PlayerData = require(script.Parent.Parent.Player.PlayerData)
local Remotes = require(script.Parent.Parent.Remotes)

local UpgradePads = {}

function UpgradePads.bind(plot)
	for _, kind in ipairs(Config.UpgradeOrder) do
		plot.pads[kind].prompt.Triggered:Connect(function(player)
			if plot.owner ~= player then
				Remotes.notify(player, "내 기지의 강화대만 쓸 수 있습니다")
				return
			end
			local _, message = PlayerData.upgrade(player, kind)
			Remotes.notify(player, message)
		end)
	end
end

-- record 가 nil 이면 빈 기지의 모습으로 되돌린다.
function UpgradePads.refresh(plot, record)
	for _, kind in ipairs(Config.UpgradeOrder) do
		local def = Config.Upgrade[kind]
		local pad = plot.pads[kind]
		if not record then
			pad.label.Text = def.label
			pad.prompt.ObjectText = def.label
			pad.prompt.Enabled = false
		else
			local level = record.levels[kind]
			local cost = Config.upgradeCost(kind, level)
			pad.prompt.Enabled = cost ~= nil
			if cost then
				pad.label.Text = string.format("%s %d단계\n다음: 코인 %d", def.label, level, cost)
				pad.prompt.ObjectText = string.format("%s (코인 %d)", def.label, cost)
			else
				pad.label.Text = string.format("%s %d단계\n최대", def.label, level)
				pad.prompt.ObjectText = def.label
			end
		end
	end
end

return UpgradePads
]])
	local n21 = make(n14, "Folder", "Loot")
	local n22 = make(n21, "ModuleScript", "ChunkService", [[
--!nonstrict
-- 보스 덩어리. 보스를 잡고 기여도가 충분하면 내 덩어리가 아레나 앞에 떨어진다.
-- 주인만 주울 수 있고, 머리 위에 들고 걸어서 기지 진열대까지 가져가야 한다.
-- (운반 중 강탈 결투는 "나중에" 목록. 지금은 쓰러지면 떨어졌던 자리로 돌아간다.)
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage.Bonk.Config)

local ChunkService = {}
local folder
local carrying = {} -- [player] = 들고 있는 덩어리
local waiting = {} -- [player] = { 바닥에 놓인 덩어리들 }

local function putBack(player)
	local chunk = carrying[player]
	if not chunk then
		return
	end
	carrying[player] = nil
	player:SetAttribute("Carrying", nil)
	local weld = chunk:FindFirstChildOfClass("WeldConstraint")
	if weld then
		weld:Destroy()
	end
	chunk.Anchored = true
	chunk.Position = chunk:GetAttribute("Home")
	local prompt = chunk:FindFirstChildOfClass("ProximityPrompt")
	if prompt then
		prompt.Enabled = true
	end
	table.insert(waiting[player], chunk)
end

local function pickUp(player, chunk)
	if carrying[player] or chunk.Parent ~= folder then
		return
	end
	local character = player.Character
	local head = character and character:FindFirstChild("Head")
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not head or not humanoid or humanoid.Health <= 0 then
		return
	end
	local list = waiting[player]
	local index = list and table.find(list, chunk)
	if index then
		table.remove(list, index)
	end

	local prompt = chunk:FindFirstChildOfClass("ProximityPrompt")
	if prompt then
		prompt.Enabled = false
	end
	chunk.Anchored = false
	chunk.Massless = true
	chunk.CFrame = head.CFrame * CFrame.new(0, 2.8, 0)
	local weld = Instance.new("WeldConstraint")
	weld.Part0 = head
	weld.Part1 = chunk
	weld.Parent = chunk

	carrying[player] = chunk
	player:SetAttribute("Carrying", chunk:GetAttribute("Boss"))
	humanoid.Died:Once(function()
		if carrying[player] == chunk then
			putBack(player)
		end
	end)
end

function ChunkService.init()
	folder = Instance.new("Folder")
	folder.Name = "BonkChunks"
	folder.Parent = workspace

	Players.PlayerRemoving:Connect(function(player)
		if carrying[player] then
			carrying[player]:Destroy()
			carrying[player] = nil
		end
		for _, chunk in ipairs(waiting[player] or {}) do
			chunk:Destroy()
		end
		waiting[player] = nil
	end)
end

-- 덩어리 하나를 position 근처에 떨어뜨린다.
function ChunkService.drop(player, bossId, position)
	local def = Config.boss(bossId)
	if not def then
		return
	end
	local list = waiting[player]
	if not list then
		list = {}
		waiting[player] = list
	end
	local home = position + Vector3.new((#list % 3) * 3.2, 0, (math.floor(#list / 3) % 3 - 1) * 3.2)

	local chunk = Instance.new("Part")
	chunk.Name = "Chunk"
	chunk.Shape = Enum.PartType.Ball
	chunk.Size = Vector3.new(2.6, 2.6, 2.6)
	chunk.Color = Color3.fromRGB(def.color[1], def.color[2], def.color[3])
	chunk.Material = Enum.Material.Neon
	chunk.Anchored = true
	chunk.CanCollide = false
	chunk.Position = home
	chunk:SetAttribute("Owner", player.UserId)
	chunk:SetAttribute("Boss", bossId)
	chunk:SetAttribute("Home", home)

	local title = player.DisplayName .. "의 " .. def.name .. " 덩어리"
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.new(9, 0, 1.3, 0)
	gui.StudsOffset = Vector3.new(0, 2.4, 0)
	gui.LightInfluence = 0
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextColor3 = Color3.fromRGB(255, 255, 255)
	label.TextStrokeTransparency = 0.3
	label.Font = Enum.Font.GothamBold
	label.TextScaled = true
	label.Text = title
	label.Parent = gui
	gui.Parent = chunk

	local prompt = Instance.new("ProximityPrompt")
	prompt.ActionText = "줍기"
	prompt.ObjectText = title
	prompt.HoldDuration = 0.25
	prompt.MaxActivationDistance = 8
	prompt.RequiresLineOfSight = false
	prompt.Triggered:Connect(function(who)
		if who == player then
			pickUp(player, chunk)
		end
	end)
	prompt.Parent = chunk

	chunk.Parent = folder
	table.insert(list, chunk)
end

function ChunkService.isCarrying(player)
	return carrying[player] ~= nil
end

-- 들고 있던 덩어리를 진열대에 넘긴다. 어느 보스의 것인지 돌려준다(없으면 nil).
function ChunkService.deliver(player)
	local chunk = carrying[player]
	if not chunk then
		return nil
	end
	carrying[player] = nil
	player:SetAttribute("Carrying", nil)
	local bossId = chunk:GetAttribute("Boss")
	chunk:Destroy()
	return bossId
end

return ChunkService
]])
	local n23 = make(n14, "Script", "Main", [[
--!nonstrict
-- Bonk the Boss 서버의 시작점. 맵을 짓고, 기지·덩어리·보스전을 켠다.
local Players = game:GetService("Players")

local root = script.Parent
require(root.Remotes)
local MapBuilder = require(root.Map.MapBuilder)
local PlayerData = require(root.Player.PlayerData)
local ChunkService = require(root.Loot.ChunkService)
local BaseService = require(root.Base.BaseService)
local ArenaService = require(root.Arena.ArenaService)

local map = MapBuilder.build()
ChunkService.init()
BaseService.init(map)
ArenaService.init(map)

local function onPlayerAdded(player)
	if PlayerData.get(player) then
		return
	end
	PlayerData.load(player)
	BaseService.assign(player)
end

Players.PlayerAdded:Connect(onPlayerAdded)
for _, player in ipairs(Players:GetPlayers()) do
	task.spawn(onPlayerAdded, player)
end

Players.PlayerRemoving:Connect(function(player)
	BaseService.release(player)
	PlayerData.forget(player)
end)
]])
	local n24 = make(n14, "Folder", "Map")
	local n25 = make(n24, "ModuleScript", "MapBuilder", [[
--!nonstrict
-- 맵을 코드로 짓는다. 로비(기지 6칸) → 방패 아레나 → 불 아레나 → 잠긴 문.
-- 보스마다 아레나가 따로 있고, 뒤(+Z)로 갈수록 센 보스다.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage.Bonk.Config)

local MapBuilder = {}

local PLOT_COLORS = {
	Color3.fromRGB(235, 90, 80),
	Color3.fromRGB(80, 160, 240),
	Color3.fromRGB(90, 200, 120),
	Color3.fromRGB(245, 200, 70),
	Color3.fromRGB(170, 110, 230),
	Color3.fromRGB(240, 140, 190),
}

local function part(parent, name, size, position, color, props)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = position
	p.Color = color
	p.Material = Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	if props then
		for key, value in pairs(props) do
			p[key] = value
		end
	end
	p.Parent = parent
	return p
end

-- 파트 위에 떠 있는 글자
local function sign(adornee, text, width, height, offsetY)
	local gui = Instance.new("BillboardGui")
	gui.Name = "Sign"
	gui.Size = UDim2.new(width, 0, height, 0)
	gui.StudsOffset = Vector3.new(0, offsetY, 0)
	gui.LightInfluence = 0
	gui.MaxDistance = 400
	local label = Instance.new("TextLabel")
	label.Name = "Label"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundColor3 = Color3.fromRGB(20, 20, 24)
	label.BackgroundTransparency = 0.25
	label.BorderSizePixel = 0
	label.TextColor3 = Color3.fromRGB(255, 255, 255)
	label.Font = Enum.Font.GothamBold
	label.TextScaled = true
	label.Text = text
	label.Parent = gui
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0.2, 0)
	corner.Parent = label
	gui.Parent = adornee
	return label
end

local function prompt(parent, action, object, hold)
	local p = Instance.new("ProximityPrompt")
	p.ActionText = action
	p.ObjectText = object
	p.HoldDuration = hold or 0
	p.MaxActivationDistance = 7
	p.RequiresLineOfSight = false
	p.Parent = parent
	return p
end

local function bossColor(def)
	return Color3.fromRGB(def.color[1], def.color[2], def.color[3])
end

-- 기지 한 칸: 공 거치대, 강화대 세 개, 진열대(보스마다 3칸)
local function buildPlot(parent, index, x, z)
	local toward = x < 0 and 1 or -1 -- 로비 가운데를 향하는 쪽
	local color = PLOT_COLORS[index]
	local folder = Instance.new("Folder")
	folder.Name = "Base" .. index
	folder.Parent = parent

	local platform = part(folder, "Platform", Vector3.new(30, 1, 26), Vector3.new(x, 0.5, z), color:Lerp(Color3.new(0.15, 0.15, 0.17), 0.55))
	local owner = sign(platform, "빈 기지", 14, 2.6, 11)

	-- 공 거치대: 내 공이 올라가 있고, 여기서 보스 스킬을 갈아 끼운다.
	local stand = part(folder, "BallStand", Vector3.new(4, 2, 4), Vector3.new(x + toward * 11, 2, z), Color3.fromRGB(70, 70, 78))
	local ball = part(folder, "Ball", Vector3.new(1.2, 4.4, 4.4), Vector3.new(x + toward * 11, 3.6, z), color, {
		Shape = Enum.PartType.Cylinder,
		CanCollide = false,
	})
	ball.CFrame = CFrame.new(ball.Position) * CFrame.Angles(0, 0, math.rad(90))
	local standLabel = sign(stand, "공 거치대", 9, 1.8, 5.2)
	local standPrompt = prompt(stand, "보스 스킬 바꾸기", "공 거치대", 0)

	-- 강화대
	local pads = {}
	for i, kind in ipairs(Config.UpgradeOrder) do
		local padPart = part(folder, "Upgrade" .. kind, Vector3.new(5, 0.6, 5), Vector3.new(x + toward * 1, 1.3, z + (i - 2) * 8), Color3.fromRGB(60, 62, 70))
		pads[kind] = {
			part = padPart,
			label = sign(padPart, Config.Upgrade[kind].label, 7, 2.6, 4),
			prompt = prompt(padPart, "강화", Config.Upgrade[kind].label, 0.25),
		}
	end

	-- 진열대
	local shelf = part(folder, "Shelf", Vector3.new(2, 8, 20), Vector3.new(x - toward * 12, 5, z), Color3.fromRGB(52, 46, 42))
	local shelfLabel = sign(shelf, "진열대", 9, 1.8, 5.6)
	local shelfPrompt = prompt(shelf, "덩어리 올리기", "진열대", 0.25)
	local slots = {}
	for row, def in ipairs(Config.Bosses) do
		slots[def.id] = {}
		for i = 1, Config.ChunksToUnlock do
			slots[def.id][i] = part(
				folder,
				"Slot" .. def.id .. i,
				Vector3.new(2.2, 2.2, 2.2),
				Vector3.new(x - toward * 10.4, 2.6 + (row - 1) * 3.2, z + (i - 2) * 5.5),
				Color3.fromRGB(40, 40, 44),
				{ Shape = Enum.PartType.Ball, CanCollide = false, Transparency = 0.6 }
			)
		end
	end

	return {
		index = index,
		color = color,
		owner = nil,
		center = Vector3.new(x, 1, z),
		ownerLabel = owner,
		ball = ball,
		standLabel = standLabel,
		standPrompt = standPrompt,
		pads = pads,
		shelfLabel = shelfLabel,
		shelfPrompt = shelfPrompt,
		slots = slots,
	}
end

-- 보스 아레나: 납작한 바닥, 낮은 벽, 그 앞의 참가 발판
local function buildArena(parent, def, centerZ)
	local half = Config.ArenaHalf
	local color = bossColor(def)
	local folder = Instance.new("Folder")
	folder.Name = def.id .. "Arena"
	folder.Parent = parent

	local center = Vector3.new(0, 0.4, centerZ) -- 바닥 윗면
	part(folder, "Floor", Vector3.new(half * 2, 0.4, half * 2), Vector3.new(0, 0.2, centerZ), Color3.fromRGB(28, 28, 34))

	local walls = {
		{ Vector3.new(half * 2 + 3, 4, 1.5), Vector3.new(0, 2, centerZ - half - 0.75) },
		{ Vector3.new(half * 2 + 3, 4, 1.5), Vector3.new(0, 2, centerZ + half + 0.75) },
		{ Vector3.new(1.5, 4, half * 2 + 3), Vector3.new(-half - 0.75, 2, centerZ) },
		{ Vector3.new(1.5, 4, half * 2 + 3), Vector3.new(half + 0.75, 2, centerZ) },
	}
	for i, wall in ipairs(walls) do
		part(folder, "Wall" .. i, wall[1], wall[2], color)
		-- 아바타가 넘어 들어가지 못하게 하는 보이지 않는 벽
		part(folder, "Barrier" .. i, Vector3.new(wall[1].X, 40, wall[1].Z), Vector3.new(wall[2].X, 20, wall[2].Z), color, { Transparency = 1 })
	end

	local padZ = centerZ - half - 9
	local pad = part(folder, "JoinPad", Vector3.new(26, 0.4, 10), Vector3.new(0, 0.2, padZ), color, { Material = Enum.Material.Neon, Transparency = 0.35 })
	local status = sign(pad, def.name, 26, 4.5, 13)

	local dropStand = part(folder, "DropStand", Vector3.new(10, 1, 8), Vector3.new(22, 0.5, padZ), Color3.fromRGB(70, 70, 78))
	sign(dropStand, def.name .. " 덩어리가 떨어지는 곳", 12, 1.6, 6)

	local live = Instance.new("Folder")
	live.Name = def.id
	live.Parent = workspace:FindFirstChild("BonkLive")

	return {
		def = def,
		center = center,
		half = half,
		pad = pad,
		status = status,
		dropPosition = Vector3.new(19, 2.6, padZ),
		live = live,
	}
end

function MapBuilder.build()
	local folder = Instance.new("Folder")
	folder.Name = "BonkMap"
	folder.Parent = workspace

	-- 싸우는 공과 보스가 놓이는 곳. 클라이언트가 여기서 자기 공을 찾는다.
	local live = Instance.new("Folder")
	live.Name = "BonkLive"
	live.Parent = workspace

	part(folder, "Ground", Vector3.new(240, 4, 520), Vector3.new(0, -2, 150), Color3.fromRGB(58, 92, 70), { Material = Enum.Material.Grass })
	part(folder, "Road", Vector3.new(18, 0.2, 100), Vector3.new(0, 0.1, -20), Color3.fromRGB(120, 112, 96))

	local spawnPad = Instance.new("SpawnLocation")
	spawnPad.Name = "LobbySpawn"
	spawnPad.Anchored = true
	spawnPad.Neutral = true
	spawnPad.Size = Vector3.new(12, 1, 12)
	spawnPad.Position = Vector3.new(0, 0.5, -55)
	spawnPad.Color = Color3.fromRGB(90, 90, 100)
	spawnPad.TopSurface = Enum.SurfaceType.Smooth
	spawnPad.Parent = folder
	sign(spawnPad, "Bonk the Boss", 22, 4, 16)

	local plots = {}
	local index = 0
	for _, z in ipairs({ -60, -25, 10 }) do
		for _, x in ipairs({ -60, 60 }) do
			index += 1
			plots[index] = buildPlot(folder, index, x, z)
		end
	end

	local arenas = {}
	local lastZ = 0
	for i, def in ipairs(Config.Bosses) do
		lastZ = 110 + (i - 1) * 130
		arenas[def.id] = buildArena(folder, def, lastZ)
	end

	-- 잠긴 문: 다음 보스 자리
	local gateZ = lastZ + Config.ArenaHalf + 45
	part(folder, "GateWall", Vector3.new(240, 34, 4), Vector3.new(0, 17, gateZ), Color3.fromRGB(44, 44, 52))
	local door = part(folder, "LockedDoor", Vector3.new(20, 22, 1), Vector3.new(0, 11, gateZ - 2.5), Color3.fromRGB(150, 150, 160), { Material = Enum.Material.Metal })
	sign(door, "잠긴 문 · 다음 보스 준비 중", 24, 3, 14)

	return { folder = folder, spawn = spawnPad, plots = plots, arenas = arenas }
end

return MapBuilder
]])
	local n26 = make(n14, "Folder", "Player")
	local n27 = make(n26, "ModuleScript", "PlayerData", [[
--!nonstrict
-- 플레이어마다의 코인, 강화 단계, 모은 덩어리, 장착한 보스 스킬.
-- 화면(HUD)이 읽을 수 있게 같은 값을 Player의 속성으로도 내보낸다.
-- 저장은 아직 없다. 서버가 꺼지면 처음부터다.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage.Bonk.Config)

local PlayerData = {}
local records = {}
local listeners = {}

function PlayerData.onChanged(callback)
	table.insert(listeners, callback)
end

local function publish(player)
	local record = records[player]
	if not record then
		return
	end
	player:SetAttribute("Coins", record.coins)
	for kind, level in pairs(record.levels) do
		player:SetAttribute(kind .. "Lv", level)
	end
	for bossId, count in pairs(record.chunks) do
		player:SetAttribute("Chunks" .. bossId, count)
	end
	player:SetAttribute("Skill", record.skill or "")
	if record.coinValue then
		record.coinValue.Value = record.coins
	end
	for _, callback in ipairs(listeners) do
		task.spawn(callback, player)
	end
end

function PlayerData.load(player)
	local record = {
		coins = Config.StartCoins,
		levels = { Hp = 0, Atk = 0, Speed = 0 },
		chunks = {},
		unlocked = {},
		skill = nil,
	}
	for _, def in ipairs(Config.Bosses) do
		record.chunks[def.id] = 0
	end

	local leaderstats = Instance.new("Folder")
	leaderstats.Name = "leaderstats"
	local coinValue = Instance.new("IntValue")
	coinValue.Name = "코인"
	coinValue.Parent = leaderstats
	leaderstats.Parent = player
	record.coinValue = coinValue

	records[player] = record
	publish(player)
	return record
end

function PlayerData.get(player)
	return records[player]
end

function PlayerData.forget(player)
	records[player] = nil
end

-- 보스전에 들고 들어가는 공의 능력치
function PlayerData.stats(player)
	local record = records[player]
	local levels = record and record.levels or { Hp = 0, Atk = 0, Speed = 0 }
	return {
		hp = Config.Player.BaseHp + Config.Upgrade.Hp.per * levels.Hp,
		atk = Config.Player.BaseAtk + Config.Upgrade.Atk.per * levels.Atk,
		speed = Config.Player.BaseSpeed + Config.Upgrade.Speed.per * levels.Speed,
		skill = record and record.skill or nil,
	}
end

function PlayerData.addCoins(player, amount)
	local record = records[player]
	if not record or amount <= 0 then
		return
	end
	record.coins += amount
	publish(player)
end

-- 강화 한 단계. 되면 true, 안 되면 false와 이유.
function PlayerData.upgrade(player, kind)
	local record = records[player]
	local def = Config.Upgrade[kind]
	if not record or not def then
		return false, "강화할 수 없습니다"
	end
	local cost = Config.upgradeCost(kind, record.levels[kind])
	if not cost then
		return false, def.label .. "은(는) 더 올릴 수 없습니다 (최대 " .. def.max .. "단계)"
	end
	if record.coins < cost then
		return false, "코인이 " .. (cost - record.coins) .. " 모자랍니다"
	end
	record.coins -= cost
	record.levels[kind] += 1
	publish(player)
	return true, def.label .. " " .. record.levels[kind] .. "단계"
end

-- 진열대에 덩어리 하나를 올린다. 이번에 스킬이 열렸으면 그 스킬 이름을 돌려준다.
function PlayerData.addChunk(player, bossId)
	local record = records[player]
	local def = Config.boss(bossId)
	if not record or not def then
		return nil
	end
	record.chunks[bossId] = math.min(Config.ChunksToUnlock, record.chunks[bossId] + 1)
	local opened = nil
	if record.chunks[bossId] >= Config.ChunksToUnlock and not record.unlocked[def.reward] then
		record.unlocked[def.reward] = true
		opened = def.reward
		if not record.skill then
			record.skill = def.reward
		end
	end
	publish(player)
	return opened
end

-- 열린 보스 스킬을 차례로 갈아 끼운다. 열린 것이 없으면 nil.
function PlayerData.cycleSkill(player)
	local record = records[player]
	if not record then
		return nil
	end
	local owned = {}
	for _, def in ipairs(Config.Bosses) do
		if record.unlocked[def.reward] then
			table.insert(owned, def.reward)
		end
	end
	if #owned == 0 then
		return nil
	end
	local index = table.find(owned, record.skill) or 0
	record.skill = owned[index % #owned + 1]
	publish(player)
	return record.skill
end

return PlayerData
]])
	local n28 = make(n14, "ModuleScript", "Remotes", [[
--!nonstrict
-- 서버와 클라이언트가 주고받는 통로 두 개.
--   Round: 서버 → 클라이언트 ("start" | "down" | "end" | "notice", 내용)
--   Input: 클라이언트 → 서버 ("drag" | "skill", 방향 x, 방향 z)
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local folder = Instance.new("Folder")
folder.Name = "BonkRemotes"

local round = Instance.new("RemoteEvent")
round.Name = "Round"
round.Parent = folder

local input = Instance.new("RemoteEvent")
input.Name = "Input"
input.Parent = folder

folder.Parent = ReplicatedStorage

local Remotes = { Round = round, Input = input }

-- 화면 위쪽에 잠깐 뜨는 안내
function Remotes.notify(player, text)
	round:FireClient(player, "notice", { text = text })
end

return Remotes
]])
	local s29 = game:GetService("StarterPlayer")
	local n30 = s29:FindFirstChildOfClass("StarterPlayerScripts")
	local n31 = make(n30, "Folder", "Bonk")
	local n32 = make(n31, "ModuleScript", "Aim", [[
--!nonstrict
-- 당겼다 놓기. 화면을 누른 채 끌면 반대 방향으로 화살표가 생기고, 놓으면 그 방향으로 나간다.
--   아직 안 쏜 공 → 발사,  굴러가는 공 → 돌진
--   보스 스킬 버튼(E)을 먼저 누르면: 방향이 있는 스킬(화염)은 다음 당겼다 놓기가 그 스킬이 되고,
--   방향이 없는 스킬(순간 무적)은 바로 나간다.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local UserInputService = game:GetService("UserInputService")

local Config = require(ReplicatedStorage:WaitForChild("Bonk"):WaitForChild("Config"))
local player = Players.LocalPlayer

local Aim = {}
local active = false
local armed = false -- 보스 스킬을 겨누는 중인가
local bossId = nil
local send = nil
local dragInput = nil
local dragStart = nil
local dragNow = nil

local MIN_DRAG = 14 -- 이보다 짧게 끌면 취소

local arrow = Instance.new("Part")
arrow.Name = "BonkAimArrow"
arrow.Anchored = true
arrow.CanCollide = false
arrow.CanTouch = false
arrow.CanQuery = false
arrow.Material = Enum.Material.Neon
arrow.Size = Vector3.new(0.9, 0.3, 4)
arrow.Transparency = 1
arrow.Parent = workspace

local function myBall()
	local live = workspace:FindFirstChild("BonkLive")
	local folder = live and bossId and live:FindFirstChild(bossId)
	return folder and folder:FindFirstChild("Ball_" .. player.UserId)
end

-- 끈 방향의 반대쪽(새총처럼)을 월드의 평면 방향으로 바꾼다.
local function aimDirection()
	if not dragStart or not dragNow then
		return nil, 0
	end
	local dx, dy = dragNow.X - dragStart.X, dragNow.Y - dragStart.Y
	local length = math.sqrt(dx * dx + dy * dy)
	local camera = workspace.CurrentCamera
	if length < MIN_DRAG or not camera then
		return nil, 0
	end
	local dragged = camera.CFrame.RightVector * dx - camera.CFrame.UpVector * dy
	local flat = Vector3.new(-dragged.X, 0, -dragged.Z)
	if flat.Magnitude < 0.001 then
		return nil, 0
	end
	return flat.Unit, length
end

local function isPress(input)
	return input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch
end

UserInputService.InputBegan:Connect(function(input, processed)
	if not active or processed then
		return
	end
	if isPress(input) and not dragStart then
		dragInput = input
		dragStart = input.Position
		dragNow = input.Position
	elseif input.KeyCode == Enum.KeyCode.E then
		Aim.pressSkill()
	end
end)

UserInputService.InputChanged:Connect(function(input)
	if not dragStart then
		return
	end
	if input.UserInputType == Enum.UserInputType.MouseMovement or input == dragInput then
		dragNow = input.Position
	end
end)

UserInputService.InputEnded:Connect(function(input)
	if not dragStart or not isPress(input) then
		return
	end
	if input.UserInputType == Enum.UserInputType.Touch and input ~= dragInput then
		return
	end
	dragNow = input.Position
	local direction = aimDirection()
	dragStart, dragNow, dragInput = nil, nil, nil
	if active and direction and send then
		send(armed and "skill" or "drag", direction.X, direction.Z)
		armed = false
	end
end)

RunService.RenderStepped:Connect(function()
	local direction, length = aimDirection()
	local ball = active and direction and myBall()
	if not ball then
		arrow.Transparency = 1
		return
	end
	local size = math.clamp(length / 10, 5, 18)
	local from = ball.Position + Vector3.new(0, 1.2, 0)
	arrow.Size = Vector3.new(0.9, 0.3, size)
	arrow.CFrame = CFrame.lookAt(from + direction * (size / 2 + 2), from + direction * (size + 4))
	arrow.Color = armed and Color3.fromRGB(255, 140, 50) or Color3.fromRGB(255, 255, 255)
	arrow.Transparency = 0.1
end)

-- 보스 스킬 버튼 또는 E
function Aim.pressSkill()
	if not active or not send then
		return
	end
	local def = Config.Skills[player:GetAttribute("Skill") or ""]
	if not def then
		return
	end
	if def.aimed then
		armed = not armed
	else
		send("skill", 0, 0)
	end
end

function Aim.isArmed()
	return armed
end

function Aim.start(boss, sender)
	bossId = boss
	send = sender
	armed = false
	dragStart, dragNow, dragInput = nil, nil, nil
	active = true
end

function Aim.stop()
	active = false
	armed = false
	dragStart, dragNow, dragInput = nil, nil, nil
end

return Aim
]])
	local n33 = make(n31, "ModuleScript", "ArenaCamera", [[
--!nonstrict
-- 보스전 동안 카메라를 아레나 바로 위에 고정한다. 싸움은 납작한 2D라서 위에서 내려다본다.
-- 화면 아래쪽이 로비 쪽(내 공이 놓이는 쪽), 위쪽이 아레나 안쪽이다.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local ArenaCamera = {}
local connection

function ArenaCamera.enter(center, half)
	ArenaCamera.leave()
	local view = CFrame.lookAt(center + Vector3.new(0, half * 2.1, 0), center, Vector3.new(0, 0, 1))
	connection = RunService.RenderStepped:Connect(function()
		local camera = workspace.CurrentCamera
		if camera then
			camera.CameraType = Enum.CameraType.Scriptable
			camera.FieldOfView = 70
			camera.CFrame = view
		end
	end)
end

function ArenaCamera.leave()
	if not connection then
		return
	end
	connection:Disconnect()
	connection = nil
	local camera = workspace.CurrentCamera
	if camera then
		camera.CameraType = Enum.CameraType.Custom
		local character = Players.LocalPlayer.Character
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if humanoid then
			camera.CameraSubject = humanoid
		end
	end
end

return ArenaCamera
]])
	local n34 = make(n31, "LocalScript", "Client", [[
--!nonstrict
-- Bonk the Boss 클라이언트의 시작점. 서버가 알려 주는 대로 카메라·조준·화면 표시를 켜고 끈다.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local remotes = ReplicatedStorage:WaitForChild("BonkRemotes")
local Round = remotes:WaitForChild("Round")
local Input = remotes:WaitForChild("Input")

local Aim = require(script.Parent:WaitForChild("Aim"))
local ArenaCamera = require(script.Parent:WaitForChild("ArenaCamera"))
local Hud = require(script.Parent:WaitForChild("Hud"))

Hud.mount({
	isArmed = Aim.isArmed,
	onSkill = Aim.pressSkill,
})

local function send(kind, dirX, dirZ)
	Input:FireServer(kind, dirX, dirZ)
end

Round.OnClientEvent:Connect(function(kind, data)
	if kind == "start" then
		ArenaCamera.enter(data.center, data.half)
		Aim.start(data.boss, send)
		Hud.fightStart(data)
	elseif kind == "down" then
		Aim.stop()
		Hud.fallen()
	elseif kind == "end" then
		Aim.stop()
		ArenaCamera.leave()
		Hud.fightEnd(data)
	elseif kind == "notice" then
		Hud.toast(data.text)
	end
end)
]])
	local n35 = make(n31, "ModuleScript", "Hud", [[
--!nonstrict
-- 화면 표시. 평소에는 코인과 강화 단계, 보스전 중에는 보스·내 공의 체력과 스킬 두 칸.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage:WaitForChild("Bonk"):WaitForChild("Config"))
local player = Players.LocalPlayer

local Hud = {}

local DARK = Color3.fromRGB(18, 18, 22)
local WHITE = Color3.fromRGB(255, 255, 255)

local function round(instance, radius)
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, radius)
	corner.Parent = instance
end

local function label(parent, props)
	local l = Instance.new("TextLabel")
	l.BackgroundColor3 = DARK
	l.BackgroundTransparency = 0.3
	l.BorderSizePixel = 0
	l.TextColor3 = WHITE
	l.Font = Enum.Font.GothamBold
	l.TextSize = 18
	l.TextWrapped = true
	for key, value in pairs(props) do
		l[key] = value
	end
	round(l, 8)
	l.Parent = parent
	return l
end

local function bar(parent, position, size, color)
	local back = Instance.new("Frame")
	back.AnchorPoint = Vector2.new(0.5, 0)
	back.Position = position
	back.Size = size
	back.BackgroundColor3 = DARK
	back.BackgroundTransparency = 0.2
	back.BorderSizePixel = 0
	round(back, 6)
	back.Parent = parent
	local fill = Instance.new("Frame")
	fill.Size = UDim2.fromScale(1, 1)
	fill.BackgroundColor3 = color
	fill.BorderSizePixel = 0
	round(fill, 6)
	fill.Parent = back
	local text = Instance.new("TextLabel")
	text.Size = UDim2.fromScale(1, 1)
	text.BackgroundTransparency = 1
	text.TextColor3 = WHITE
	text.TextStrokeTransparency = 0.5
	text.Font = Enum.Font.GothamBold
	text.TextSize = 14
	text.Parent = back
	return { back = back, fill = fill, text = text }
end

local gui = Instance.new("ScreenGui")
gui.Name = "BonkHud"
gui.ResetOnSpawn = false
gui.IgnoreGuiInset = false

local stats = label(gui, {
	Position = UDim2.fromOffset(12, 12),
	Size = UDim2.fromOffset(430, 34),
	TextSize = 16,
	Text = "",
})

local hint = label(gui, {
	AnchorPoint = Vector2.new(0.5, 1),
	Position = UDim2.new(0.5, 0, 1, -18),
	Size = UDim2.fromOffset(520, 36),
	TextSize = 16,
	Text = "",
})

local toast = label(gui, {
	AnchorPoint = Vector2.new(0.5, 0),
	Position = UDim2.new(0.5, 0, 0, 120),
	Size = UDim2.fromOffset(460, 40),
	Visible = false,
	Text = "",
})

local banner = label(gui, {
	AnchorPoint = Vector2.new(0.5, 0.5),
	Position = UDim2.fromScale(0.5, 0.4),
	Size = UDim2.fromOffset(560, 130),
	TextSize = 24,
	BackgroundTransparency = 0.15,
	Visible = false,
	Text = "",
})

-- 보스전 화면
local fight = Instance.new("Frame")
fight.Name = "Fight"
fight.Size = UDim2.fromScale(1, 1)
fight.BackgroundTransparency = 1
fight.Visible = false
fight.Parent = gui

local bossBar = bar(fight, UDim2.new(0.5, 0, 0, 14), UDim2.fromOffset(460, 26), Color3.fromRGB(225, 70, 70))
local myBar = bar(fight, UDim2.new(0.5, 0, 0, 46), UDim2.fromOffset(300, 20), Color3.fromRGB(80, 200, 110))
local status = label(fight, {
	AnchorPoint = Vector2.new(0.5, 0),
	Position = UDim2.new(0.5, 0, 0, 74),
	Size = UDim2.fromOffset(460, 30),
	TextSize = 16,
	Text = "",
})

local function skillButton(offsetX)
	local button = Instance.new("TextButton")
	button.AnchorPoint = Vector2.new(0.5, 1)
	button.Position = UDim2.new(0.5, offsetX, 1, -22)
	button.Size = UDim2.fromOffset(170, 66)
	button.BackgroundColor3 = DARK
	button.BackgroundTransparency = 0.15
	button.BorderSizePixel = 0
	button.AutoButtonColor = false
	button.TextColor3 = WHITE
	button.Font = Enum.Font.GothamBold
	button.TextSize = 17
	button.TextWrapped = true
	round(button, 10)
	local stroke = Instance.new("UIStroke")
	stroke.Thickness = 2
	stroke.Color = Color3.fromRGB(90, 90, 100)
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	stroke.Parent = button
	button.Parent = fight
	return button, stroke
end

local dashButton, dashStroke = skillButton(-95)
local skillSlot, skillStroke = skillButton(95)

local fightInfo = nil -- 서버가 보낸 판 정보
local fallen = false
local isArmed = function()
	return false
end
local toastToken = 0
local bannerToken = 0

function Hud.mount(options)
	isArmed = options.isArmed
	skillSlot.Activated:Connect(options.onSkill)
	gui.Parent = player:WaitForChild("PlayerGui")
end

function Hud.toast(text)
	toastToken += 1
	local token = toastToken
	toast.Text = text
	toast.Visible = true
	task.delay(3, function()
		if toastToken == token then
			toast.Visible = false
		end
	end)
end

function Hud.fightStart(info)
	fightInfo = info
	fallen = false
	banner.Visible = false
	fight.Visible = true
end

function Hud.fallen()
	fallen = true
end

function Hud.fightEnd(result)
	fightInfo = nil
	fight.Visible = false
	local lines = {}
	table.insert(lines, result.won and (result.name .. " 처치!") or (result.name .. "에게 졌다…"))
	table.insert(lines, string.format("기여도 %d%% · 코인 +%d", math.floor(result.share * 100 + 0.5), result.coins))
	if result.chunk then
		table.insert(lines, "덩어리가 떨어졌다! 주워서 내 기지 진열대로")
	elseif result.won then
		table.insert(lines, "기여도 10% 이상이면 덩어리가 떨어진다")
	else
		table.insert(lines, "기지에서 공을 강화하고 다시 도전")
	end
	bannerToken += 1
	local token = bannerToken
	banner.Text = table.concat(lines, "\n")
	banner.Visible = true
	task.delay(Config.Round.ResultTime, function()
		if bannerToken == token then
			banner.Visible = false
		end
	end)
end

local function remaining(attribute)
	local readyAt = player:GetAttribute(attribute) or 0
	return math.max(0, readyAt - workspace:GetServerTimeNow())
end

local function showCooldown(button, stroke, name, left, highlighted)
	if left > 0 then
		button.Text = string.format("%s\n%.1f", name, left)
		button.TextTransparency = 0.45
		stroke.Color = Color3.fromRGB(70, 70, 78)
	else
		button.Text = name
		button.TextTransparency = 0
		stroke.Color = highlighted and Color3.fromRGB(255, 150, 60) or Color3.fromRGB(120, 220, 140)
	end
end

RunService.RenderStepped:Connect(function()
	local skill = player:GetAttribute("Skill") or ""
	local skillDef = Config.Skills[skill]
	stats.Text = string.format(
		"코인 %d · 체력 %d단계 · 공격력 %d단계 · 속도 %d단계",
		player:GetAttribute("Coins") or 0,
		player:GetAttribute("HpLv") or 0,
		player:GetAttribute("AtkLv") or 0,
		player:GetAttribute("SpeedLv") or 0
	)

	if not fightInfo then
		hint.Visible = true
		if player:GetAttribute("Carrying") then
			hint.Text = "덩어리를 들고 있다 · 내 기지 진열대에 올리자"
		else
			hint.Text = "아레나 앞 빛나는 발판에 서 있으면 다음 판에 참가"
		end
		return
	end
	hint.Visible = false

	local live = workspace:FindFirstChild("BonkLive")
	local folder = live and live:FindFirstChild(fightInfo.boss)
	local boss = folder and folder:FindFirstChild("Boss")
	local ball = folder and folder:FindFirstChild("Ball_" .. player.UserId)
	if boss then
		local hp, maxHp = boss:GetAttribute("Hp") or 0, boss:GetAttribute("MaxHp") or 1
		bossBar.fill.Size = UDim2.fromScale(math.clamp(hp / maxHp, 0, 1), 1)
		bossBar.text.Text = string.format("%s  %d / %d", fightInfo.name, hp, maxHp)
	end
	if ball then
		local hp, maxHp = ball:GetAttribute("Hp") or 0, ball:GetAttribute("MaxHp") or 1
		myBar.fill.Size = UDim2.fromScale(math.clamp(hp / maxHp, 0, 1), 1)
		myBar.text.Text = string.format("내 공  %d / %d", hp, maxHp)
	end

	if fallen then
		status.Text = "쓰러졌다 · 이번 판은 지켜본다"
	elseif isArmed() then
		status.Text = "보스 스킬 조준 중 · 화면을 당겼다 놓으면 나간다"
	else
		status.Text = "화면을 누르고 당겼다 놓기 = 발사 / 돌진"
	end

	showCooldown(dashButton, dashStroke, "돌진 (당겼다 놓기)", remaining("DashReadyAt"), false)
	if skillDef then
		showCooldown(skillSlot, skillStroke, skillDef.label .. " [E]", remaining("SkillReadyAt"), isArmed())
	else
		skillSlot.Text = "보스 스킬 없음"
		skillSlot.TextTransparency = 0.45
		skillStroke.Color = Color3.fromRGB(70, 70, 78)
	end
end)

return Hud
]])
	ChangeHistoryService:SetWaypoint("Bonk the Boss 설치")
	print("[Bonk] 설치했습니다. 플레이를 눌러 보세요.")
end)
