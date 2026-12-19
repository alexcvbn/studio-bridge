--!nonstrict
-- 보스전을 눈에 보이게 한다. 규칙은 ArenaSim이 계산하고, 여기서는 그 결과대로 파트를 옮기기만 한다.
-- 공과 보스는 납작한 원판이다. 방패 예고·방패, 불 예고선·불길, 돌진·무적이 색과 재질로 구분된다.
local Debris = game:GetService("Debris")

local ArenaView = {}
ArenaView.__index = ArenaView

local UPRIGHT = CFrame.Angles(0, 0, math.rad(90)) -- 원기둥을 눕혀 원판으로
local BALL_Y = 0.8
local BOSS_Y = 1.3

local SHIELD_COLOR = Color3.fromRGB(120, 200, 255)
local WARN_COLOR = Color3.fromRGB(255, 235, 120)
local FIRE_COLOR = Color3.fromRGB(255, 120, 40)

local function disc(parent, name, radius, height, color)
	local p = Instance.new("Part")
	p.Name = name
	p.Shape = Enum.PartType.Cylinder
	p.Size = Vector3.new(height, radius * 2, radius * 2)
	p.Anchored = true
	p.CanCollide = false
	p.CanTouch = false
	p.CanQuery = false
	p.Color = color
	p.Material = Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = parent
	return p
end

local function beam(parent, name, color)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.CanCollide = false
	p.CanTouch = false
	p.CanQuery = false
	p.Color = color
	p.Material = Enum.Material.Neon
	p.Transparency = 1
	p.Size = Vector3.new(1, 0.3, 1)
	p.Parent = parent
	return p
end

-- 이름과 체력 막대
local function nameplate(adornee, text, width, offsetY, barColor)
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.new(width, 0, width * 0.28, 0)
	gui.StudsOffset = Vector3.new(0, offsetY, 0)
	gui.LightInfluence = 0
	gui.AlwaysOnTop = true

	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 0.6)
	label.BackgroundTransparency = 1
	label.TextColor3 = Color3.fromRGB(255, 255, 255)
	label.TextStrokeTransparency = 0.4
	label.Font = Enum.Font.GothamBold
	label.TextScaled = true
	label.Text = text
	label.Parent = gui

	local back = Instance.new("Frame")
	back.Position = UDim2.fromScale(0, 0.66)
	back.Size = UDim2.fromScale(1, 0.3)
	back.BackgroundColor3 = Color3.fromRGB(25, 25, 30)
	back.BorderSizePixel = 0
	back.Parent = gui

	local fill = Instance.new("Frame")
	fill.Size = UDim2.fromScale(1, 1)
	fill.BackgroundColor3 = barColor
	fill.BorderSizePixel = 0
	fill.Parent = back

	gui.Parent = adornee
	return fill
end

-- entries: { { player, id, color } }
function ArenaView.new(arena, sim, entries)
	local self = setmetatable({}, ArenaView)
	self.arena = arena
	self.sim = sim
	self.folder = arena.live
	self.balls = {}

	local boss = sim.boss
	local def = boss.def
	local color = Color3.fromRGB(def.color[1], def.color[2], def.color[3])
	self.bossColor = color
	self.ring = disc(self.folder, "Ring", boss.radius + 1.4, 0.6, SHIELD_COLOR)
	self.ring.Material = Enum.Material.Neon
	self.ring.Transparency = 1
	self.bossPart = disc(self.folder, "Boss", boss.radius, 2.2, color)
	self.bossPart:SetAttribute("BossName", def.name)
	self.bossPart:SetAttribute("MaxHp", boss.maxHp)
	self.bossPart:SetAttribute("Hp", boss.maxHp)
	self.bossFill = nameplate(self.bossPart, def.name, 12, 5, Color3.fromRGB(235, 70, 70))
	self.bossBeam = beam(self.folder, "BossFire", FIRE_COLOR)

	for _, entry in ipairs(entries) do
		local ball = sim.balls[entry.id]
		local ballPart = disc(self.folder, "Ball_" .. entry.id, ball.radius, 1.2, entry.color)
		ballPart:SetAttribute("MaxHp", ball.maxHp)
		ballPart:SetAttribute("Hp", ball.maxHp)
		self.balls[entry.id] = {
			part = ballPart,
			color = entry.color,
			fill = nameplate(ballPart, entry.player.DisplayName, 7, 3, Color3.fromRGB(90, 220, 120)),
			beam = beam(self.folder, "Flame_" .. entry.id, FIRE_COLOR),
		}
	end

	self:update()
	return self
end

function ArenaView:world(x, y, z)
	return self.arena.center + Vector3.new(x, y, z)
end

-- (x, z)에서 (dirX, dirZ)로 뻗은 띠를 놓는다
function ArenaView:placeBeam(beamPart, x, z, dirX, dirZ, length, width, transparency)
	local from = self:world(x, 0.5, z)
	local dir = Vector3.new(dirX, 0, dirZ)
	beamPart.Size = Vector3.new(width, 0.3, length)
	beamPart.CFrame = CFrame.lookAt(from + dir * (length / 2), from + dir * length)
	beamPart.Transparency = transparency
end

function ArenaView:update()
	local sim = self.sim
	local boss = sim.boss
	local blink = math.floor(sim.time * 8) % 2 == 0

	-- 보스
	local bossPosition = self:world(boss.x, BOSS_Y, boss.z)
	self.bossPart.CFrame = CFrame.new(bossPosition) * UPRIGHT
	self.ring.CFrame = CFrame.new(self:world(boss.x, 0.4, boss.z)) * UPRIGHT
	if boss.shield then
		self.ring.Color = SHIELD_COLOR
		self.ring.Transparency = 0.15
		self.bossPart.Material = Enum.Material.ForceField
	elseif boss.telegraph == "shield" then
		self.ring.Color = WARN_COLOR
		self.ring.Transparency = blink and 0.3 or 0.8
		self.bossPart.Material = Enum.Material.SmoothPlastic
	else
		self.ring.Transparency = 1
		self.bossPart.Material = Enum.Material.SmoothPlastic
	end
	self.bossPart.Transparency = boss.hp > 0 and 0 or 0.8

	local pattern = boss.def.pattern
	if boss.flame then
		self:placeBeam(self.bossBeam, boss.x, boss.z, boss.aimX, boss.aimZ, pattern.length, pattern.width, 0.2)
	elseif boss.telegraph == "fire" then
		self:placeBeam(self.bossBeam, boss.x, boss.z, boss.aimX, boss.aimZ, pattern.length, pattern.width * 0.35, blink and 0.5 or 0.8)
	else
		self.bossBeam.Transparency = 1
	end

	local bossHp = math.ceil(boss.hp)
	if self.bossPart:GetAttribute("Hp") ~= bossHp then
		self.bossPart:SetAttribute("Hp", bossHp)
		self.bossFill.Size = UDim2.fromScale(math.clamp(boss.hp / boss.maxHp, 0, 1), 1)
	end

	-- 공
	local flame = sim.config.Skills.Flame
	for id, view in pairs(self.balls) do
		local ball = sim.balls[id]
		view.part.CFrame = CFrame.new(self:world(ball.x, BALL_Y, ball.z)) * UPRIGHT
		if not ball.alive then
			view.part.Transparency = 0.75
			view.part.Material = Enum.Material.SmoothPlastic
			view.part.Color = Color3.fromRGB(90, 90, 96)
		elseif sim.time < ball.invUntil then
			view.part.Material = Enum.Material.ForceField
			view.part.Color = Color3.fromRGB(255, 255, 255)
		elseif sim.time < ball.dashUntil then
			view.part.Material = Enum.Material.Neon
			view.part.Color = view.color
		else
			view.part.Material = Enum.Material.SmoothPlastic
			view.part.Color = view.color
		end

		if ball.alive and sim.time < ball.flameUntil then
			self:placeBeam(view.beam, ball.x, ball.z, ball.flameX, ball.flameZ, flame.length, flame.width, 0.2)
		else
			view.beam.Transparency = 1
		end

		local hp = math.ceil(ball.hp)
		if view.part:GetAttribute("Hp") ~= hp then
			view.part:SetAttribute("Hp", hp)
			view.fill.Size = UDim2.fromScale(math.clamp(ball.hp / ball.maxHp, 0, 1), 1)
		end
	end
end

-- 부딪힌 자리에 잠깐 뜨는 숫자
function ArenaView:pop(x, z, text, color, big)
	local anchor = Instance.new("Part")
	anchor.Name = "Pop"
	anchor.Anchored = true
	anchor.CanCollide = false
	anchor.CanTouch = false
	anchor.CanQuery = false
	anchor.Transparency = 1
	anchor.Size = Vector3.new(0.2, 0.2, 0.2)
	anchor.Position = self:world(x, 3, z)

	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.new(big and 9 or 6, 0, big and 3 or 2, 0)
	gui.LightInfluence = 0
	gui.AlwaysOnTop = true
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextColor3 = color
	label.TextStrokeTransparency = 0.2
	label.Font = Enum.Font.GothamBlack
	label.TextScaled = true
	label.Text = text
	label.Parent = gui
	gui.Parent = anchor

	anchor.Parent = self.folder
	Debris:AddItem(anchor, 0.7)
end

function ArenaView:destroy()
	self.folder:ClearAllChildren()
end

return ArenaView
