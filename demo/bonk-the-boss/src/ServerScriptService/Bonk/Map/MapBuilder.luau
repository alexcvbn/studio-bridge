--!nonstrict
-- 맵을 코드로 짓는다. 로비(기지 6칸) → 방패 아레나 → 불 아레나 → 잠긴 문.
-- 보스마다 아레나가 따로 있고, 뒤(+Z)로 갈수록 센 보스다.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage.Bonk.Config)

local MapBuilder = {}

local PLOT_COLORS = {
	Color3.fromRGB(235, 90, 80),
	Color3.fromRGB(80, 160, 240),
	Color3.fromRGB(90, 200, 120),
	Color3.fromRGB(245, 200, 70),
	Color3.fromRGB(170, 110, 230),
	Color3.fromRGB(240, 140, 190),
}

local function part(parent, name, size, position, color, props)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = position
	p.Color = color
	p.Material = Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	if props then
		for key, value in pairs(props) do
			p[key] = value
		end
	end
	p.Parent = parent
	return p
end

-- 파트 위에 떠 있는 글자
local function sign(adornee, text, width, height, offsetY)
	local gui = Instance.new("BillboardGui")
	gui.Name = "Sign"
	gui.Size = UDim2.new(width, 0, height, 0)
	gui.StudsOffset = Vector3.new(0, offsetY, 0)
	gui.LightInfluence = 0
	gui.MaxDistance = 400
	local label = Instance.new("TextLabel")
	label.Name = "Label"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundColor3 = Color3.fromRGB(20, 20, 24)
	label.BackgroundTransparency = 0.25
	label.BorderSizePixel = 0
	label.TextColor3 = Color3.fromRGB(255, 255, 255)
	label.Font = Enum.Font.GothamBold
	label.TextScaled = true
	label.Text = text
	label.Parent = gui
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0.2, 0)
	corner.Parent = label
	gui.Parent = adornee
	return label
end

local function prompt(parent, action, object, hold)
	local p = Instance.new("ProximityPrompt")
	p.ActionText = action
	p.ObjectText = object
	p.HoldDuration = hold or 0
	p.MaxActivationDistance = 7
	p.RequiresLineOfSight = false
	p.Parent = parent
	return p
end

local function bossColor(def)
	return Color3.fromRGB(def.color[1], def.color[2], def.color[3])
end

-- 기지 한 칸: 공 거치대, 강화대 세 개, 진열대(보스마다 3칸)
local function buildPlot(parent, index, x, z)
	local toward = x < 0 and 1 or -1 -- 로비 가운데를 향하는 쪽
	local color = PLOT_COLORS[index]
	local folder = Instance.new("Folder")
	folder.Name = "Base" .. index
	folder.Parent = parent

	local platform = part(folder, "Platform", Vector3.new(30, 1, 26), Vector3.new(x, 0.5, z), color:Lerp(Color3.new(0.15, 0.15, 0.17), 0.55))
	local owner = sign(platform, "빈 기지", 14, 2.6, 11)

	-- 공 거치대: 내 공이 올라가 있고, 여기서 보스 스킬을 갈아 끼운다.
	local stand = part(folder, "BallStand", Vector3.new(4, 2, 4), Vector3.new(x + toward * 11, 2, z), Color3.fromRGB(70, 70, 78))
	local ball = part(folder, "Ball", Vector3.new(1.2, 4.4, 4.4), Vector3.new(x + toward * 11, 3.6, z), color, {
		Shape = Enum.PartType.Cylinder,
		CanCollide = false,
	})
	ball.CFrame = CFrame.new(ball.Position) * CFrame.Angles(0, 0, math.rad(90))
	local standLabel = sign(stand, "공 거치대", 9, 1.8, 5.2)
	local standPrompt = prompt(stand, "보스 스킬 바꾸기", "공 거치대", 0)

	-- 강화대
	local pads = {}
	for i, kind in ipairs(Config.UpgradeOrder) do
		local padPart = part(folder, "Upgrade" .. kind, Vector3.new(5, 0.6, 5), Vector3.new(x + toward * 1, 1.3, z + (i - 2) * 8), Color3.fromRGB(60, 62, 70))
		pads[kind] = {
			part = padPart,
			label = sign(padPart, Config.Upgrade[kind].label, 7, 2.6, 4),
			prompt = prompt(padPart, "강화", Config.Upgrade[kind].label, 0.25),
		}
	end

	-- 진열대
	local shelf = part(folder, "Shelf", Vector3.new(2, 8, 20), Vector3.new(x - toward * 12, 5, z), Color3.fromRGB(52, 46, 42))
	local shelfLabel = sign(shelf, "진열대", 9, 1.8, 5.6)
	local shelfPrompt = prompt(shelf, "덩어리 올리기", "진열대", 0.25)
	local slots = {}
	for row, def in ipairs(Config.Bosses) do
		slots[def.id] = {}
		for i = 1, Config.ChunksToUnlock do
			slots[def.id][i] = part(
				folder,
				"Slot" .. def.id .. i,
				Vector3.new(2.2, 2.2, 2.2),
				Vector3.new(x - toward * 10.4, 2.6 + (row - 1) * 3.2, z + (i - 2) * 5.5),
				Color3.fromRGB(40, 40, 44),
				{ Shape = Enum.PartType.Ball, CanCollide = false, Transparency = 0.6 }
			)
		end
	end

	return {
		index = index,
		color = color,
		owner = nil,
		center = Vector3.new(x, 1, z),
		ownerLabel = owner,
		ball = ball,
		standLabel = standLabel,
		standPrompt = standPrompt,
		pads = pads,
		shelfLabel = shelfLabel,
		shelfPrompt = shelfPrompt,
		slots = slots,
	}
end

-- 보스 아레나: 납작한 바닥, 낮은 벽, 그 앞의 참가 발판
local function buildArena(parent, def, centerZ)
	local half = Config.ArenaHalf
	local color = bossColor(def)
	local folder = Instance.new("Folder")
	folder.Name = def.id .. "Arena"
	folder.Parent = parent

	local center = Vector3.new(0, 0.4, centerZ) -- 바닥 윗면
	part(folder, "Floor", Vector3.new(half * 2, 0.4, half * 2), Vector3.new(0, 0.2, centerZ), Color3.fromRGB(28, 28, 34))

	local walls = {
		{ Vector3.new(half * 2 + 3, 4, 1.5), Vector3.new(0, 2, centerZ - half - 0.75) },
		{ Vector3.new(half * 2 + 3, 4, 1.5), Vector3.new(0, 2, centerZ + half + 0.75) },
		{ Vector3.new(1.5, 4, half * 2 + 3), Vector3.new(-half - 0.75, 2, centerZ) },
		{ Vector3.new(1.5, 4, half * 2 + 3), Vector3.new(half + 0.75, 2, centerZ) },
	}
	for i, wall in ipairs(walls) do
		part(folder, "Wall" .. i, wall[1], wall[2], color)
		-- 아바타가 넘어 들어가지 못하게 하는 보이지 않는 벽
		part(folder, "Barrier" .. i, Vector3.new(wall[1].X, 40, wall[1].Z), Vector3.new(wall[2].X, 20, wall[2].Z), color, { Transparency = 1 })
	end

	local padZ = centerZ - half - 9
	local pad = part(folder, "JoinPad", Vector3.new(26, 0.4, 10), Vector3.new(0, 0.2, padZ), color, { Material = Enum.Material.Neon, Transparency = 0.35 })
	local status = sign(pad, def.name, 26, 4.5, 13)

	local dropStand = part(folder, "DropStand", Vector3.new(10, 1, 8), Vector3.new(22, 0.5, padZ), Color3.fromRGB(70, 70, 78))
	sign(dropStand, def.name .. " 덩어리가 떨어지는 곳", 12, 1.6, 6)

	local live = Instance.new("Folder")
	live.Name = def.id
	live.Parent = workspace:FindFirstChild("BonkLive")

	return {
		def = def,
		center = center,
		half = half,
		pad = pad,
		status = status,
		dropPosition = Vector3.new(19, 2.6, padZ),
		live = live,
	}
end

function MapBuilder.build()
	local folder = Instance.new("Folder")
	folder.Name = "BonkMap"
	folder.Parent = workspace

	-- 싸우는 공과 보스가 놓이는 곳. 클라이언트가 여기서 자기 공을 찾는다.
	local live = Instance.new("Folder")
	live.Name = "BonkLive"
	live.Parent = workspace

	part(folder, "Ground", Vector3.new(240, 4, 520), Vector3.new(0, -2, 150), Color3.fromRGB(58, 92, 70), { Material = Enum.Material.Grass })
	part(folder, "Road", Vector3.new(18, 0.2, 100), Vector3.new(0, 0.1, -20), Color3.fromRGB(120, 112, 96))

	local spawnPad = Instance.new("SpawnLocation")
	spawnPad.Name = "LobbySpawn"
	spawnPad.Anchored = true
	spawnPad.Neutral = true
	spawnPad.Size = Vector3.new(12, 1, 12)
	spawnPad.Position = Vector3.new(0, 0.5, -55)
	spawnPad.Color = Color3.fromRGB(90, 90, 100)
	spawnPad.TopSurface = Enum.SurfaceType.Smooth
	spawnPad.Parent = folder
	sign(spawnPad, "Bonk the Boss", 22, 4, 16)

	local plots = {}
	local index = 0
	for _, z in ipairs({ -60, -25, 10 }) do
		for _, x in ipairs({ -60, 60 }) do
			index += 1
			plots[index] = buildPlot(folder, index, x, z)
		end
	end

	local arenas = {}
	local lastZ = 0
	for i, def in ipairs(Config.Bosses) do
		lastZ = 110 + (i - 1) * 130
		arenas[def.id] = buildArena(folder, def, lastZ)
	end

	-- 잠긴 문: 다음 보스 자리
	local gateZ = lastZ + Config.ArenaHalf + 45
	part(folder, "GateWall", Vector3.new(240, 34, 4), Vector3.new(0, 17, gateZ), Color3.fromRGB(44, 44, 52))
	local door = part(folder, "LockedDoor", Vector3.new(20, 22, 1), Vector3.new(0, 11, gateZ - 2.5), Color3.fromRGB(150, 150, 160), { Material = Enum.Material.Metal })
	sign(door, "잠긴 문 · 다음 보스 준비 중", 24, 3, 14)

	return { folder = folder, spawn = spawnPad, plots = plots, arenas = arenas }
end

return MapBuilder
