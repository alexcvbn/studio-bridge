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
