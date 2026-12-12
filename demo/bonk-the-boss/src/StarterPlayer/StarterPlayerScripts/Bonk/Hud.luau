--!nonstrict
-- 화면 표시. 평소에는 코인과 강화 단계, 보스전 중에는 보스·내 공의 체력과 스킬 두 칸.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage:WaitForChild("Bonk"):WaitForChild("Config"))
local player = Players.LocalPlayer

local Hud = {}

local DARK = Color3.fromRGB(18, 18, 22)
local WHITE = Color3.fromRGB(255, 255, 255)

local function round(instance, radius)
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, radius)
	corner.Parent = instance
end

local function label(parent, props)
	local l = Instance.new("TextLabel")
	l.BackgroundColor3 = DARK
	l.BackgroundTransparency = 0.3
	l.BorderSizePixel = 0
	l.TextColor3 = WHITE
	l.Font = Enum.Font.GothamBold
	l.TextSize = 18
	l.TextWrapped = true
	for key, value in pairs(props) do
		l[key] = value
	end
	round(l, 8)
	l.Parent = parent
	return l
end

local function bar(parent, position, size, color)
	local back = Instance.new("Frame")
	back.AnchorPoint = Vector2.new(0.5, 0)
	back.Position = position
	back.Size = size
	back.BackgroundColor3 = DARK
	back.BackgroundTransparency = 0.2
	back.BorderSizePixel = 0
	round(back, 6)
	back.Parent = parent
	local fill = Instance.new("Frame")
	fill.Size = UDim2.fromScale(1, 1)
	fill.BackgroundColor3 = color
	fill.BorderSizePixel = 0
	round(fill, 6)
	fill.Parent = back
	local text = Instance.new("TextLabel")
	text.Size = UDim2.fromScale(1, 1)
	text.BackgroundTransparency = 1
	text.TextColor3 = WHITE
	text.TextStrokeTransparency = 0.5
	text.Font = Enum.Font.GothamBold
	text.TextSize = 14
	text.Parent = back
	return { back = back, fill = fill, text = text }
end

local gui = Instance.new("ScreenGui")
gui.Name = "BonkHud"
gui.ResetOnSpawn = false
gui.IgnoreGuiInset = false

local stats = label(gui, {
	Position = UDim2.fromOffset(12, 12),
	Size = UDim2.fromOffset(430, 34),
	TextSize = 16,
	Text = "",
})

local hint = label(gui, {
	AnchorPoint = Vector2.new(0.5, 1),
	Position = UDim2.new(0.5, 0, 1, -18),
	Size = UDim2.fromOffset(520, 36),
	TextSize = 16,
	Text = "",
})

local toast = label(gui, {
	AnchorPoint = Vector2.new(0.5, 0),
	Position = UDim2.new(0.5, 0, 0, 120),
	Size = UDim2.fromOffset(460, 40),
	Visible = false,
	Text = "",
})

local banner = label(gui, {
	AnchorPoint = Vector2.new(0.5, 0.5),
	Position = UDim2.fromScale(0.5, 0.4),
	Size = UDim2.fromOffset(560, 130),
	TextSize = 24,
	BackgroundTransparency = 0.15,
	Visible = false,
	Text = "",
})

-- 보스전 화면
local fight = Instance.new("Frame")
fight.Name = "Fight"
fight.Size = UDim2.fromScale(1, 1)
fight.BackgroundTransparency = 1
fight.Visible = false
fight.Parent = gui

local bossBar = bar(fight, UDim2.new(0.5, 0, 0, 14), UDim2.fromOffset(460, 26), Color3.fromRGB(225, 70, 70))
local myBar = bar(fight, UDim2.new(0.5, 0, 0, 46), UDim2.fromOffset(300, 20), Color3.fromRGB(80, 200, 110))
local status = label(fight, {
	AnchorPoint = Vector2.new(0.5, 0),
	Position = UDim2.new(0.5, 0, 0, 74),
	Size = UDim2.fromOffset(460, 30),
	TextSize = 16,
	Text = "",
})

local function skillButton(offsetX)
	local button = Instance.new("TextButton")
	button.AnchorPoint = Vector2.new(0.5, 1)
	button.Position = UDim2.new(0.5, offsetX, 1, -22)
	button.Size = UDim2.fromOffset(170, 66)
	button.BackgroundColor3 = DARK
	button.BackgroundTransparency = 0.15
	button.BorderSizePixel = 0
	button.AutoButtonColor = false
	button.TextColor3 = WHITE
	button.Font = Enum.Font.GothamBold
	button.TextSize = 17
	button.TextWrapped = true
	round(button, 10)
	local stroke = Instance.new("UIStroke")
	stroke.Thickness = 2
	stroke.Color = Color3.fromRGB(90, 90, 100)
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	stroke.Parent = button
	button.Parent = fight
	return button, stroke
end

local dashButton, dashStroke = skillButton(-95)
local skillSlot, skillStroke = skillButton(95)

local fightInfo = nil -- 서버가 보낸 판 정보
local fallen = false
local isArmed = function()
	return false
end
local toastToken = 0
local bannerToken = 0

function Hud.mount(options)
	isArmed = options.isArmed
	skillSlot.Activated:Connect(options.onSkill)
	gui.Parent = player:WaitForChild("PlayerGui")
end

function Hud.toast(text)
	toastToken += 1
	local token = toastToken
	toast.Text = text
	toast.Visible = true
	task.delay(3, function()
		if toastToken == token then
			toast.Visible = false
		end
	end)
end

function Hud.fightStart(info)
	fightInfo = info
	fallen = false
	banner.Visible = false
	fight.Visible = true
end

function Hud.fallen()
	fallen = true
end

function Hud.fightEnd(result)
	fightInfo = nil
	fight.Visible = false
	local lines = {}
	table.insert(lines, result.won and (result.name .. " 처치!") or (result.name .. "에게 졌다…"))
	table.insert(lines, string.format("기여도 %d%% · 코인 +%d", math.floor(result.share * 100 + 0.5), result.coins))
	if result.chunk then
		table.insert(lines, "덩어리가 떨어졌다! 주워서 내 기지 진열대로")
	elseif result.won then
		table.insert(lines, "기여도 10% 이상이면 덩어리가 떨어진다")
	else
		table.insert(lines, "기지에서 공을 강화하고 다시 도전")
	end
	bannerToken += 1
	local token = bannerToken
	banner.Text = table.concat(lines, "\n")
	banner.Visible = true
	task.delay(Config.Round.ResultTime, function()
		if bannerToken == token then
			banner.Visible = false
		end
	end)
end

local function remaining(attribute)
	local readyAt = player:GetAttribute(attribute) or 0
	return math.max(0, readyAt - workspace:GetServerTimeNow())
end

local function showCooldown(button, stroke, name, left, highlighted)
	if left > 0 then
		button.Text = string.format("%s\n%.1f", name, left)
		button.TextTransparency = 0.45
		stroke.Color = Color3.fromRGB(70, 70, 78)
	else
		button.Text = name
		button.TextTransparency = 0
		stroke.Color = highlighted and Color3.fromRGB(255, 150, 60) or Color3.fromRGB(120, 220, 140)
	end
end

RunService.RenderStepped:Connect(function()
	local skill = player:GetAttribute("Skill") or ""
	local skillDef = Config.Skills[skill]
	stats.Text = string.format(
		"코인 %d · 체력 %d단계 · 공격력 %d단계 · 속도 %d단계",
		player:GetAttribute("Coins") or 0,
		player:GetAttribute("HpLv") or 0,
		player:GetAttribute("AtkLv") or 0,
		player:GetAttribute("SpeedLv") or 0
	)

	if not fightInfo then
		hint.Visible = true
		if player:GetAttribute("Carrying") then
			hint.Text = "덩어리를 들고 있다 · 내 기지 진열대에 올리자"
		else
			hint.Text = "아레나 앞 빛나는 발판에 서 있으면 다음 판에 참가"
		end
		return
	end
	hint.Visible = false

	local live = workspace:FindFirstChild("BonkLive")
	local folder = live and live:FindFirstChild(fightInfo.boss)
	local boss = folder and folder:FindFirstChild("Boss")
	local ball = folder and folder:FindFirstChild("Ball_" .. player.UserId)
	if boss then
		local hp, maxHp = boss:GetAttribute("Hp") or 0, boss:GetAttribute("MaxHp") or 1
		bossBar.fill.Size = UDim2.fromScale(math.clamp(hp / maxHp, 0, 1), 1)
		bossBar.text.Text = string.format("%s  %d / %d", fightInfo.name, hp, maxHp)
	end
	if ball then
		local hp, maxHp = ball:GetAttribute("Hp") or 0, ball:GetAttribute("MaxHp") or 1
		myBar.fill.Size = UDim2.fromScale(math.clamp(hp / maxHp, 0, 1), 1)
		myBar.text.Text = string.format("내 공  %d / %d", hp, maxHp)
	end

	if fallen then
		status.Text = "쓰러졌다 · 이번 판은 지켜본다"
	elseif isArmed() then
		status.Text = "보스 스킬 조준 중 · 화면을 당겼다 놓으면 나간다"
	else
		status.Text = "화면을 누르고 당겼다 놓기 = 발사 / 돌진"
	end

	showCooldown(dashButton, dashStroke, "돌진 (당겼다 놓기)", remaining("DashReadyAt"), false)
	if skillDef then
		showCooldown(skillSlot, skillStroke, skillDef.label .. " [E]", remaining("SkillReadyAt"), isArmed())
	else
		skillSlot.Text = "보스 스킬 없음"
		skillSlot.TextTransparency = 0.45
		skillStroke.Color = Color3.fromRGB(70, 70, 78)
	end
end)

return Hud
