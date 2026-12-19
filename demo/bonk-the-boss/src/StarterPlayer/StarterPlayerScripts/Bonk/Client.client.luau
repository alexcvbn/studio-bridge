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
