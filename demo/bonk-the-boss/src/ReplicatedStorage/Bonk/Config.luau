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
