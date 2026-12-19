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
