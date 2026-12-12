--!nonstrict
-- 당겼다 놓기. 화면을 누른 채 끌면 반대 방향으로 화살표가 생기고, 놓으면 그 방향으로 나간다.
--   아직 안 쏜 공 → 발사,  굴러가는 공 → 돌진
--   보스 스킬 버튼(E)을 먼저 누르면: 방향이 있는 스킬(화염)은 다음 당겼다 놓기가 그 스킬이 되고,
--   방향이 없는 스킬(순간 무적)은 바로 나간다.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local UserInputService = game:GetService("UserInputService")

local Config = require(ReplicatedStorage:WaitForChild("Bonk"):WaitForChild("Config"))
local player = Players.LocalPlayer

local Aim = {}
local active = false
local armed = false -- 보스 스킬을 겨누는 중인가
local bossId = nil
local send = nil
local dragInput = nil
local dragStart = nil
local dragNow = nil

local MIN_DRAG = 14 -- 이보다 짧게 끌면 취소

local arrow = Instance.new("Part")
arrow.Name = "BonkAimArrow"
arrow.Anchored = true
arrow.CanCollide = false
arrow.CanTouch = false
arrow.CanQuery = false
arrow.Material = Enum.Material.Neon
arrow.Size = Vector3.new(0.9, 0.3, 4)
arrow.Transparency = 1
arrow.Parent = workspace

local function myBall()
	local live = workspace:FindFirstChild("BonkLive")
	local folder = live and bossId and live:FindFirstChild(bossId)
	return folder and folder:FindFirstChild("Ball_" .. player.UserId)
end

-- 끈 방향의 반대쪽(새총처럼)을 월드의 평면 방향으로 바꾼다.
local function aimDirection()
	if not dragStart or not dragNow then
		return nil, 0
	end
	local dx, dy = dragNow.X - dragStart.X, dragNow.Y - dragStart.Y
	local length = math.sqrt(dx * dx + dy * dy)
	local camera = workspace.CurrentCamera
	if length < MIN_DRAG or not camera then
		return nil, 0
	end
	local dragged = camera.CFrame.RightVector * dx - camera.CFrame.UpVector * dy
	local flat = Vector3.new(-dragged.X, 0, -dragged.Z)
	if flat.Magnitude < 0.001 then
		return nil, 0
	end
	return flat.Unit, length
end

local function isPress(input)
	return input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch
end

UserInputService.InputBegan:Connect(function(input, processed)
	if not active or processed then
		return
	end
	if isPress(input) and not dragStart then
		dragInput = input
		dragStart = input.Position
		dragNow = input.Position
	elseif input.KeyCode == Enum.KeyCode.E then
		Aim.pressSkill()
	end
end)

UserInputService.InputChanged:Connect(function(input)
	if not dragStart then
		return
	end
	if input.UserInputType == Enum.UserInputType.MouseMovement or input == dragInput then
		dragNow = input.Position
	end
end)

UserInputService.InputEnded:Connect(function(input)
	if not dragStart or not isPress(input) then
		return
	end
	if input.UserInputType == Enum.UserInputType.Touch and input ~= dragInput then
		return
	end
	dragNow = input.Position
	local direction = aimDirection()
	dragStart, dragNow, dragInput = nil, nil, nil
	if active and direction and send then
		send(armed and "skill" or "drag", direction.X, direction.Z)
		armed = false
	end
end)

RunService.RenderStepped:Connect(function()
	local direction, length = aimDirection()
	local ball = active and direction and myBall()
	if not ball then
		arrow.Transparency = 1
		return
	end
	local size = math.clamp(length / 10, 5, 18)
	local from = ball.Position + Vector3.new(0, 1.2, 0)
	arrow.Size = Vector3.new(0.9, 0.3, size)
	arrow.CFrame = CFrame.lookAt(from + direction * (size / 2 + 2), from + direction * (size + 4))
	arrow.Color = armed and Color3.fromRGB(255, 140, 50) or Color3.fromRGB(255, 255, 255)
	arrow.Transparency = 0.1
end)

-- 보스 스킬 버튼 또는 E
function Aim.pressSkill()
	if not active or not send then
		return
	end
	local def = Config.Skills[player:GetAttribute("Skill") or ""]
	if not def then
		return
	end
	if def.aimed then
		armed = not armed
	else
		send("skill", 0, 0)
	end
end

function Aim.isArmed()
	return armed
end

function Aim.start(boss, sender)
	bossId = boss
	send = sender
	armed = false
	dragStart, dragNow, dragInput = nil, nil, nil
	active = true
end

function Aim.stop()
	active = false
	armed = false
	dragStart, dragNow, dragInput = nil, nil, nil
end

return Aim
