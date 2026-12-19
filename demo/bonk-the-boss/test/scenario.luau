-- 처음부터 끝까지: 서버 시작 → 입장 → 보스전 → 강화 → 승리 → 덩어리 운반 → 스킬 해금 → 불 보스 → 퇴장
local failed = 0
local function check(name, ok, detail)
	if not ok then failed += 1 end
	print((ok and "  통과  " or "  실패  ") .. name .. (detail ~= nil and ("  → " .. tostring(detail)) or ""))
end

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserInputService = game:GetService("UserInputService")

print("서버 시작")
run("ServerScriptService/Bonk/Main")
local map = workspace:FindFirstChild("BonkMap")
check("맵이 지어진다 (기지 6칸, 아레나 2개, 잠긴 문)", map and map:FindFirstChild("Base6") and map:FindFirstChild("ShieldArena") and map:FindFirstChild("FireArena") and map:FindFirstChild("LockedDoor") ~= nil)
check("통로가 만들어진다", ReplicatedStorage:FindFirstChild("BonkRemotes") and ReplicatedStorage.BonkRemotes:FindFirstChild("Round") ~= nil)

print("입장")
local me = mock.player("재민", 1001, true)
check("코인 0, 강화 0단계로 시작", me:GetAttribute("Coins") == 0 and me:GetAttribute("HpLv") == 0 and me:GetAttribute("Skill") == "")
check("빈 기지를 하나 받는다", map.Base1.Platform.Sign.Label.Text == "재민의 기지", map.Base1.Platform.Sign.Label.Text)
check("강화대에 값이 적힌다", string.find(map.Base1.UpgradeHp.Sign.Label.Text, "코인 30") ~= nil, map.Base1.UpgradeHp.Sign.Label.Text)

run("StarterPlayer/StarterPlayerScripts/Bonk/Client")
local hud = me.PlayerGui:FindFirstChild("BonkHud")
check("화면 표시가 붙는다", hud ~= nil)
mock.frame()

local Config = require(ReplicatedStorage.Bonk.Config)
local PlayerData = require(game:GetService("ServerScriptService").Bonk.Player.PlayerData)
local root = me.Character.HumanoidRootPart
local humanoid = me.Character.Humanoid
local camera = workspace.CurrentCamera

local function standOn(arenaName)
	root.Position = map[arenaName].JoinPad.Position + Vector3.new(0, 3, 0)
end
local function myBall(bossId)
	return workspace.BonkLive[bossId]:FindFirstChild("Ball_1001")
end
-- 화면을 (dx, dy)만큼 끌었다 놓는다
local function dragScreen(dx, dy)
	local press = { UserInputType = Enum.UserInputType.MouseButton1, KeyCode = Enum.KeyCode.Unknown, Position = Vector3.new(600, 400, 0) }
	UserInputService.InputBegan:Fire(press, false)
	UserInputService.InputChanged:Fire({ UserInputType = Enum.UserInputType.MouseMovement, Position = Vector3.new(600 + dx, 400 + dy, 0) })
	press.Position = Vector3.new(600 + dx, 400 + dy, 0)
	UserInputService.InputEnded:Fire(press, false)
end
-- 보스 쪽으로 겨눠 당겼다 놓는다 (위에서 내려다보는 카메라: 화면 오른쪽 = -X, 화면 위 = +Z)
local function dragToward(bossId)
	local ball, boss = myBall(bossId), workspace.BonkLive[bossId]:FindFirstChild("Boss")
	if not ball or not boss then return end
	local d = boss.Position - ball.Position
	local flat = Vector3.new(d.X, 0, d.Z)
	if flat.Magnitude < 0.01 then return end
	flat = flat.Unit
	dragScreen(flat.X * 120, flat.Z * 120)
end
local function waitForFight(bossId)
	return mock.advance(Config.Round.Interval + 2, function() return me:GetAttribute("Fight") == bossId end)
end
local function fightUntilEnd(bossId, useSkill)
	local frames = 0
	mock.advance(Config.Round.MaxTime + 5, function()
		frames += 1
		if frames % 12 == 0 and me:GetAttribute("Fight") then
			dragToward(bossId)
			if useSkill then
				UserInputService.InputBegan:Fire({ UserInputType = Enum.UserInputType.Keyboard, KeyCode = Enum.KeyCode.E, Position = Vector3.new(0, 0, 0) }, false)
			end
		end
		return me:GetAttribute("Fight") == nil
	end)
end

print("첫 보스전 (강화 없이)")
standOn("ShieldArena")
check("15초 안에 판이 시작된다", waitForFight("Shield"))
check("전투 중에는 아바타가 멈춘다", humanoid.WalkSpeed == 0)
mock.frame()
check("카메라가 아레나 위로 간다", camera.CameraType == Enum.CameraType.Scriptable and camera.CFrame.Position.Y > 50, camera.CFrame.Position.Y)
check("화면 아래가 로비 쪽: 화면 오른쪽 = -X, 화면 위 = +Z", camera.CFrame.RightVector.X == -1 and camera.CFrame.UpVector.Z == 1)
local ball = myBall("Shield")
check("내 공과 보스가 놓인다", ball ~= nil and workspace.BonkLive.Shield:FindFirstChild("Boss") ~= nil)
local startZ = ball.Position.Z
local startX = ball.Position.X
dragScreen(0, 150) -- 아래로 당겼다 놓기 → 위(+Z, 아레나 안쪽)로 발사
mock.advance(0.5)
check("아래로 당겼다 놓으면 공이 안쪽(+Z)으로 나간다", ball.Position.Z > startZ + 5 and math.abs(ball.Position.X - startX) < 0.01, ball.Position.Z - startZ)
check("짧게 끌면 취소", (function()
	local before = me:GetAttribute("DashReadyAt")
	dragScreen(3, 3)
	mock.frame()
	return me:GetAttribute("DashReadyAt") == before
end)())
dragScreen(100, 0)
mock.frame()
check("굴러가는 중에 당겼다 놓으면 돌진 (쿨타임 표시)", me:GetAttribute("DashReadyAt") > mock.now() + 2.5, me:GetAttribute("DashReadyAt") - mock.now())
fightUntilEnd("Shield")
local coins = me:GetAttribute("Coins")
check("판이 끝나면 기여도만큼 코인을 받는다", coins > 0, coins)
check("끝나면 아바타가 풀리고 카메라가 돌아온다", humanoid.WalkSpeed == 16 and camera.CameraType == Enum.CameraType.Custom)
check("결과가 화면에 뜬다", (function()
	for _, child in ipairs(hud:GetChildren()) do
		if child.ClassName == "TextLabel" and child.Visible and string.find(child.Text or "", "기여도") then return true end
	end
	return false
end)())
mock.advance(Config.Round.ResultTime + 1)
check("판이 끝난 아레나는 비워진다", #workspace.BonkLive.Shield:GetChildren() == 0, #workspace.BonkLive.Shield:GetChildren())

print("강화")
root.Position = map.Base1.Platform.Position
local hpPrompt = map.Base1.UpgradeHp:FindFirstChildOfClass("ProximityPrompt")
if coins >= 30 then
	hpPrompt.Triggered:Fire(me)
	check("강화대에서 체력을 올린다", me:GetAttribute("HpLv") == 1 and me:GetAttribute("Coins") == coins - 30, me:GetAttribute("Coins"))
end
local other = map.Base2.UpgradeHp:FindFirstChildOfClass("ProximityPrompt")
check("빈 기지의 강화대는 꺼져 있다", other.Enabled == false)
PlayerData.addCoins(me, 100000)
for _ = 1, 8 do
	hpPrompt.Triggered:Fire(me)
	map.Base1.UpgradeAtk:FindFirstChildOfClass("ProximityPrompt").Triggered:Fire(me)
end
local speedPrompt = map.Base1.UpgradeSpeed:FindFirstChildOfClass("ProximityPrompt")
for _ = 1, 14 do speedPrompt.Triggered:Fire(me) end
check("속도는 10단계에서 막힌다", me:GetAttribute("SpeedLv") == 10 and speedPrompt.Enabled == false, me:GetAttribute("SpeedLv"))
check("체력·공격력은 계속 오른다", me:GetAttribute("AtkLv") == 8, me:GetAttribute("AtkLv"))

print("승리 → 덩어리 → 진열대")
local chunks = workspace.BonkChunks
local shelfPrompt = map.Base1.Shelf:FindFirstChildOfClass("ProximityPrompt")
local delivered = 0
for attempt = 1, 6 do
	if delivered >= 3 then break end
	standOn("ShieldArena")
	if not waitForFight("Shield") then check("판 시작 (" .. attempt .. ")", false) break end
	fightUntilEnd("Shield")
	mock.advance(Config.Round.ResultTime + 1)
	local chunk = chunks:FindFirstChild("Chunk")
	if chunk then
		if delivered == 0 then
			check("보스를 잡으면 내 덩어리가 떨어진다", chunk:GetAttribute("Owner") == 1001 and chunk:GetAttribute("Boss") == "Shield")
			shelfPrompt.Triggered:Fire(me)
			check("빈손으로는 진열대에 못 올린다", me:GetAttribute("ChunksShield") == 0)
		end
		chunk:FindFirstChildOfClass("ProximityPrompt").Triggered:Fire(me)
		if delivered == 0 then
			check("주우면 머리 위에 든다", me:GetAttribute("Carrying") == "Shield" and chunk:FindFirstChildOfClass("WeldConstraint") ~= nil and chunk.Anchored == false)
			humanoid.Died:Fire()
			check("쓰러지면 떨어졌던 자리로 돌아간다", me:GetAttribute("Carrying") == nil and chunk.Anchored == true and chunk.Position == chunk:GetAttribute("Home"))
			chunk:FindFirstChildOfClass("ProximityPrompt").Triggered:Fire(me)
		end
		root.Position = map.Base1.Platform.Position
		shelfPrompt.Triggered:Fire(me)
		delivered += 1
		check("진열대에 " .. delivered .. "개째", me:GetAttribute("ChunksShield") == delivered and me:GetAttribute("Carrying") == nil, me:GetAttribute("ChunksShield"))
	end
end
check("덩어리 3개면 순간 무적이 열리고 바로 장착된다", me:GetAttribute("Skill") == "Invincible", me:GetAttribute("Skill"))
check("진열대 칸이 채워진다", map.Base1.SlotShield3.Transparency == 0 and map.Base1.SlotFire1.Transparency == 0.6)
check("거치대에 장착한 스킬이 적힌다", map.Base1.BallStand.Sign.Label.Text == "보스 스킬: 순간 무적", map.Base1.BallStand.Sign.Label.Text)

print("불 보스")
standOn("FireArena")
check("불 아레나의 판이 시작된다", waitForFight("Fire"))
mock.advance(Config.Round.WakeTime + 0.5)
UserInputService.InputBegan:Fire({ UserInputType = Enum.UserInputType.Keyboard, KeyCode = Enum.KeyCode.E, Position = Vector3.new(0, 0, 0) }, false)
mock.frame()
check("E를 누르면 순간 무적이 나간다 (쿨타임 표시)", me:GetAttribute("SkillReadyAt") > mock.now() + 9, me:GetAttribute("SkillReadyAt") - mock.now())
fightUntilEnd("Fire", true)
check("불 보스전도 끝까지 진행된다", me:GetAttribute("Fight") == nil)
mock.advance(Config.Round.ResultTime + 1)

print("전투 중 퇴장")
standOn("ShieldArena")
waitForFight("Shield")
mock.advance(1)
mock.leave(me)
mock.advance(Config.Round.ResultTime + 2)
check("나가면 기지가 비워진다", map.Base1.Platform.Sign.Label.Text == "빈 기지")
check("판이 정리되고 다음 대기로 넘어간다", #workspace.BonkLive.Shield:GetChildren() == 0 and string.find(map.ShieldArena.JoinPad.Sign.Label.Text, "뒤 시작") ~= nil, map.ShieldArena.JoinPad.Sign.Label.Text)
mock.advance(20)

print(failed == 0 and "\n모두 통과" or ("\n실패 " .. failed .. "건"))
if failed > 0 then error("검사 실패", 0) end
