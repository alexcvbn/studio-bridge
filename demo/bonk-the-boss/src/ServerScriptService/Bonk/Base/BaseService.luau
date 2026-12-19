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
