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
