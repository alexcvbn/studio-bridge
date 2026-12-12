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
