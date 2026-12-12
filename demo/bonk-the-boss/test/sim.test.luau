-- 전투 규칙 검사. Roblox 없이 돌린다:  luau test/sim.test.luau  (demo/bonk-the-boss 에서)
local root = "../src/ReplicatedStorage/Bonk/"
local Config = require(root .. "Config")
local ArenaSim = require(root .. "Combat/ArenaSim")
local skills = {
	Dash = require(root .. "Combat/Skills/Dash"),
	Invincible = require(root .. "Combat/Skills/Invincible"),
	Flame = require(root .. "Combat/Skills/Flame"),
}
local brains = { Shield = require(root .. "Combat/Bosses/ShieldBoss"), Fire = require(root .. "Combat/Bosses/FireBoss") }

local failed = 0
local function check(name, ok, detail)
	if not ok then
		failed += 1
	end
	print((ok and "  통과  " or "  실패  ") .. name .. (detail and ("  → " .. tostring(detail)) or ""))
end

local seed = 7
local function random()
	seed = (seed * 1103515245 + 12345) % 2147483648
	return seed / 2147483648
end

local function newSim(bossId)
	return ArenaSim.new({ config = Config, boss = Config.boss(bossId), brain = brains[bossId], skills = skills, random = random })
end
local function stats(hpLv, atkLv, spdLv, skill)
	return {
		hp = Config.Player.BaseHp + Config.Upgrade.Hp.per * hpLv,
		atk = Config.Player.BaseAtk + Config.Upgrade.Atk.per * atkLv,
		speed = Config.Player.BaseSpeed + Config.Upgrade.Speed.per * spdLv,
		skill = skill,
	}
end
local function still(boss)
	boss.speed = 0
end

print("충돌 규칙")
do
	local sim = newSim("Shield")
	still(sim.boss)
	sim.boss.x, sim.boss.z = 0, 0
	local ball = sim:addBall(1, stats(0, 0, 0), 0, -20)
	sim:drag(1, 0, 1)
	for _ = 1, 60 do sim:step(1 / 60) end
	check("평소 충돌: 보스는 내 공격력만큼, 나는 보스 공격력만큼", sim.boss.hp == 450 - 10 and ball.hp == 100 - 12, sim.boss.hp .. " / " .. ball.hp)
	check("부딪힌 뒤 반대로 튕긴다", ball.dirZ < 0, ball.dirZ)
end
do
	local sim = newSim("Shield")
	still(sim.boss)
	sim.boss.x, sim.boss.z = 0, 0
	local ball = sim:addBall(1, stats(0, 0, 0), 0, -20)
	sim:drag(1, 1, 0) -- 옆으로 발사
	sim:step(1 / 60)
	check("굴러가는 중의 당겼다 놓기는 돌진", sim:drag(1, 0, 1) == true and ball.dashUntil > sim.time)
	check("돌진은 쿨타임 동안 다시 못 쓴다", sim:drag(1, 0, 1) == false)
	for _ = 1, 40 do sim:step(1 / 60) end
	check("강타: 주는 피해 2배, 받는 피해 절반", sim.boss.hp == 450 - 20 and ball.hp == 100 - 6, sim.boss.hp .. " / " .. ball.hp)
	local hit
	for _, e in ipairs(sim.events) do if e.type == "hit" then hit = e end end
	check("강타 이벤트가 남는다", hit ~= nil and hit.strong == true and hit.dealt == 20)
end

print("방패 보스")
do
	local sim = newSim("Shield")
	still(sim.boss)
	sim.boss.x, sim.boss.z = 0, 0
	local ball = sim:addBall(1, stats(0, 0, 0), 20, -20)
	local sawTelegraph, sawShield = false, false
	-- 보스가 깨어난 뒤 방패가 올라올 때까지 기다린다(공은 멀리 세워 둔다)
	ball.launched = true
	ball.speed = 0
	while sim.time < 20 and not sim.boss.shield do
		sim:step(1 / 60)
		if sim.boss.telegraph == "shield" then sawTelegraph = true end
	end
	sawShield = sim.boss.shield
	check("방패 전에 예고가 먼저 보인다", sawTelegraph and sawShield)
	ball.x, ball.z, ball.dirX, ball.dirZ, ball.speed = 0, -10, 0, 1, 24
	sim:cast(1, "Dash", 0, 1)
	for _ = 1, 30 do sim:step(1 / 60) end
	check("방패 중에는 돌진해도 피해 0, 나만 깎인다", sim.boss.hp == 450 and ball.hp == 100 - 12, sim.boss.hp .. " / " .. ball.hp)
end

print("불 보스")
do
	local sim = newSim("Fire")
	still(sim.boss)
	sim.boss.x, sim.boss.z = 0, 0
	local front = sim:addBall(1, stats(0, 0, 0), 0, -15)
	local back = sim:addBall(2, stats(0, 0, 0, "Invincible"), 0, 20)
	front.launched, back.launched = true, true
	front.speed, back.speed = 0, 0
	local sawLine = false
	while sim.time < 20 and not sim.boss.flame do
		sim:step(1 / 60)
		if sim.boss.telegraph == "fire" then sawLine = true end
	end
	check("예고선 뒤에 불을 뿜고, 가까운 공을 겨눈다", sawLine and sim.boss.flame and sim.boss.aimZ < -0.99, sim.boss.aimZ)
	for _ = 1, 30 do sim:step(1 / 60) end
	check("보스 앞은 타고 뒤는 안전", front.hp < 100 and back.hp == 100, front.hp .. " / " .. back.hp)
	-- 무적이면 불길 안에서도 안 깎인다
	back.x, back.z = 0, -15
	local before = back.hp
	check("순간 무적을 쓴다", sim:useSkill(2) == true)
	for _ = 1, 30 do sim:step(1 / 60) end
	check("무적이면 불길을 뚫는다", back.hp == before and sim.boss.flame, back.hp)
end

print("화염 스킬")
do
	local sim = newSim("Shield")
	still(sim.boss)
	sim.boss.x, sim.boss.z = 0, 0
	local ball = sim:addBall(1, stats(0, 0, 0, "Flame"), 0, -18)
	ball.launched = true
	ball.speed = 0
	check("방향 없이 화염은 못 쓴다", sim:useSkill(1, 0, 0) == false)
	check("당긴 방향으로 화염", sim:useSkill(1, 0, 1) == true)
	for _ = 1, 150 do sim:step(1 / 60) end
	local expected = 10 * Config.Skills.Flame.dpsMul * Config.Skills.Flame.duration
	check("2초 동안 공격력의 1.6배/초", math.abs((450 - sim.boss.hp) - expected) < 1.5, 450 - sim.boss.hp)
	check("기여도는 준 피해만큼", math.abs(sim:share(1) - (450 - sim.boss.hp) / 450) < 0.0001)
end

print("판의 끝")
do
	local sim = newSim("Shield")
	local ball = sim:addBall(1, stats(0, 0, 0), 0, -20)
	for _ = 1, 60 * 5 do sim:step(1 / 60) end
	check("안 쏘고 기다리면 보스가 깨어날 때 저절로 나간다", ball.launched and sim.boss.awake)
	sim:removeBall(1)
	sim:step(1 / 60)
	check("공이 모두 쓰러지면 판이 끝난다(패배)", sim.over and not sim.won)
end

-- 혼자서, 돌진이 준비될 때마다 보스를 겨눠 쓰는 단순한 플레이어로 여러 판 돌려 본다.
local function play(bossId, hpLv, atkLv, spdLv, skill, players)
	local wins, total, dmg = 0, 20, 0
	for _ = 1, total do
		local sim = newSim(bossId)
		for p = 1, players do
			sim:addBall(p, stats(hpLv, atkLv, spdLv, skill), (p - (players + 1) / 2) * 8, -24)
		end
		while not sim.over do
			sim:step(1 / 60)
			for p = 1, players do
				local ball = sim.balls[p]
				if ball.alive and ball.launched and not sim.boss.shield and not sim.boss.telegraph then
					sim:drag(p, sim.boss.x - ball.x, sim.boss.z - ball.z)
				end
				if ball.alive and skill == "Invincible" and sim.boss.flame then sim:useSkill(p) end
				if ball.alive and skill == "Flame" then sim:useSkill(p, sim.boss.x - ball.x, sim.boss.z - ball.z) end
			end
		end
		if sim.won then wins += 1 end
		dmg += sim.balls[1].damage
	end
	return wins, total, math.floor(dmg / total)
end

print("밸런스 (자동 플레이 20판씩: 이긴 판 / 평균 피해)")
for _, case in ipairs({
	{ "방패, 강화 0, 혼자", "Shield", 0, 0, 0, nil, 1 },
	{ "방패, 체력2 공격2, 혼자", "Shield", 2, 2, 0, nil, 1 },
	{ "방패, 체력4 공격4, 혼자", "Shield", 4, 4, 0, nil, 1 },
	{ "방패, 강화 0, 셋이서", "Shield", 0, 0, 0, nil, 3 },
	{ "불, 체력4 공격4 무적, 혼자", "Fire", 4, 4, 0, "Invincible", 1 },
	{ "불, 체력8 공격8 무적, 혼자", "Fire", 8, 8, 2, "Invincible", 1 },
	{ "불, 체력12 공격12 무적, 혼자", "Fire", 12, 12, 4, "Invincible", 1 },
	{ "불, 체력6 공격6 무적, 셋이서", "Fire", 6, 6, 0, "Invincible", 3 },
}) do
	local wins, total, dmg = play(case[2], case[3], case[4], case[5], case[6], case[7])
	print(string.format("  %-34s %2d/%d  피해 %d", case[1], wins, total, dmg))
end

print(failed == 0 and "\n모두 통과" or ("\n실패 " .. failed .. "건"))
if failed > 0 then error("검사 실패") end
