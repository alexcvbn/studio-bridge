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
