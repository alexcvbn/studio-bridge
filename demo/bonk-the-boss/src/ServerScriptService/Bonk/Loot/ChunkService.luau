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
