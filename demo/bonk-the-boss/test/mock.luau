-- Roblox 흉내. Studio 없이 서버·클라이언트 스크립트를 처음부터 끝까지 돌려 보기 위한 최소한의 가짜 환경이다.
-- 진짜 Roblox와 똑같지는 않다. 스크립트끼리의 연결과 진행 순서가 맞는지를 본다.
local now = 0
local sleeping = {}

local function resume(thread, ...)
	local ok, problem = coroutine.resume(thread, ...)
	if not ok then
		error(tostring(problem) .. "\n" .. debug.traceback(thread), 0)
	end
end

local task = {}
function task.spawn(fn, ...)
	local thread = coroutine.create(fn)
	resume(thread, ...)
	return thread
end
function task.wait(seconds)
	table.insert(sleeping, { thread = coroutine.running(), at = now + (seconds or 0) })
	return coroutine.yield()
end
function task.delay(seconds, fn, ...)
	local args = table.pack(...)
	table.insert(sleeping, { thread = coroutine.create(function()
		fn(table.unpack(args, 1, args.n))
	end), at = now + seconds })
end

local function Signal()
	local signal = { handlers = {}, waiters = {} }
	function signal:Connect(fn)
		local connection = { Connected = true }
		function connection:Disconnect()
			self.Connected = false
		end
		connection.fn = fn
		table.insert(self.handlers, connection)
		return connection
	end
	function signal:Once(fn)
		local connection
		connection = self:Connect(function(...)
			connection:Disconnect()
			fn(...)
		end)
		return connection
	end
	function signal:Wait()
		table.insert(self.waiters, coroutine.running())
		return coroutine.yield()
	end
	function signal:Fire(...)
		for _, connection in ipairs(table.clone(self.handlers)) do
			if connection.Connected then
				task.spawn(connection.fn, ...)
			end
		end
		local waiters = self.waiters
		self.waiters = {}
		for _, thread in ipairs(waiters) do
			resume(thread, ...)
		end
	end
	return signal
end

-- 값 타입 ----------------------------------------------------------------
local Vector3 = {}
local V3 = {}
local function v3(x, y, z)
	return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0 }, V3)
end
V3.__index = function(self, key)
	if key == "Magnitude" then
		return math.sqrt(self.X ^ 2 + self.Y ^ 2 + self.Z ^ 2)
	elseif key == "Unit" then
		local m = self.Magnitude
		return v3(self.X / m, self.Y / m, self.Z / m)
	end
	return V3[key]
end
V3.__add = function(a, b) return v3(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
V3.__sub = function(a, b) return v3(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
V3.__unm = function(a) return v3(-a.X, -a.Y, -a.Z) end
V3.__mul = function(a, b)
	if type(a) == "number" then return v3(a * b.X, a * b.Y, a * b.Z) end
	if type(b) == "number" then return v3(a.X * b, a.Y * b, a.Z * b) end
	return v3(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
end
V3.__div = function(a, b) return v3(a.X / b, a.Y / b, a.Z / b) end
V3.__eq = function(a, b) return a.X == b.X and a.Y == b.Y and a.Z == b.Z end
function V3.Cross(a, b)
	return v3(a.Y * b.Z - a.Z * b.Y, a.Z * b.X - a.X * b.Z, a.X * b.Y - a.Y * b.X)
end
function V3.Dot(a, b) return a.X * b.X + a.Y * b.Y + a.Z * b.Z end
function Vector3.new(x, y, z) return v3(x, y, z) end
Vector3.zero = v3(0, 0, 0)

local Vector2 = {}
function Vector2.new(x, y) return { X = x or 0, Y = y or 0 } end

local CFrame = {}
local CF = {}
CF.__index = CF
local function cf(position, right, up, look)
	return setmetatable({
		Position = position,
		RightVector = right or v3(1, 0, 0),
		UpVector = up or v3(0, 1, 0),
		LookVector = look or v3(0, 0, -1),
		X = position.X, Y = position.Y, Z = position.Z,
	}, CF)
end
CF.__mul = function(a, b)
	if getmetatable(b) == V3 then
		return a.Position + a.RightVector * b.X + a.UpVector * b.Y - a.LookVector * b.Z
	end
	-- 회전의 곱은 흉내 내지 않는다(왼쪽의 방향을 그대로 쓴다). 위치만 맞춘다.
	local p = b.Position
	return cf(a.Position + a.RightVector * p.X + a.UpVector * p.Y - a.LookVector * p.Z, a.RightVector, a.UpVector, a.LookVector)
end
function CFrame.new(x, y, z)
	if x == nil then return cf(v3(0, 0, 0)) end
	if type(x) == "number" then return cf(v3(x, y, z)) end
	return cf(x)
end
function CFrame.Angles() return cf(v3(0, 0, 0)) end
function CFrame.lookAt(at, target, up)
	local look = (target - at).Unit
	local right = look:Cross(up or v3(0, 1, 0)).Unit
	return cf(at, right, right:Cross(look), look)
end

local Color3 = {}
local C3 = {}
C3.__index = C3
C3.__eq = function(a, b) return a.R == b.R and a.G == b.G and a.B == b.B end
function C3.Lerp(a, b, t) return setmetatable({ R = a.R + (b.R - a.R) * t, G = a.G + (b.G - a.G) * t, B = a.B + (b.B - a.B) * t }, C3) end
function Color3.new(r, g, b) return setmetatable({ R = r or 0, G = g or 0, B = b or 0 }, C3) end
function Color3.fromRGB(r, g, b) return Color3.new(r / 255, g / 255, b / 255) end

local UDim = {}
function UDim.new(scale, offset) return { Scale = scale, Offset = offset } end
local UDim2 = {}
function UDim2.new(xs, xo, ys, yo) return { X = { Scale = xs, Offset = xo }, Y = { Scale = ys, Offset = yo } } end
function UDim2.fromScale(x, y) return UDim2.new(x, 0, y, 0) end
function UDim2.fromOffset(x, y) return UDim2.new(0, x, 0, y) end

-- Enum.아무거나.아무거나 → 같은 경로면 같은 값
local function enumNode(path)
	local cache = {}
	return setmetatable({}, {
		__index = function(_, key)
			if not cache[key] then cache[key] = enumNode(path .. "." .. key) end
			return cache[key]
		end,
		__tostring = function() return path end,
	})
end
local Enum = enumNode("Enum")

-- Instance ---------------------------------------------------------------
local SIGNALS = {
	Triggered = true, Died = true, PlayerAdded = true, PlayerRemoving = true, OnServerEvent = true, OnClientEvent = true,
	Heartbeat = true, RenderStepped = true, InputBegan = true, InputChanged = true, InputEnded = true, Activated = true,
}
local Methods = {}
local InstanceMT = {}
local game, workspace
local localPlayer = nil

local function newInstance(className)
	local inst = setmetatable({ _props = { ClassName = className, Name = className }, _children = {}, _attributes = {} }, InstanceMT)
	local props = inst._props
	if className == "Part" or className == "SpawnLocation" then
		props.Size = v3(4, 1, 2)
		props.Position = v3(0, 0, 0)
		props.CFrame = cf(v3(0, 0, 0))
		props.Transparency = 0
	elseif className == "Humanoid" then
		props.Health = 100
		props.WalkSpeed = 16
	elseif className == "ProximityPrompt" then
		props.Enabled = true
	elseif className == "IntValue" then
		props.Value = 0
	end
	return inst
end

InstanceMT.__index = function(self, key)
	local props = rawget(self, "_props")
	local value = props[key]
	if value ~= nil then
		return value
	end
	if Methods[key] then
		return Methods[key]
	end
	for _, child in ipairs(rawget(self, "_children")) do
		if child.Name == key then
			return child
		end
	end
	if SIGNALS[key] then
		props[key] = Signal()
		return props[key]
	end
	return nil
end
InstanceMT.__newindex = function(self, key, value)
	local props = rawget(self, "_props")
	if key == "Parent" then
		local old = props.Parent
		if old then
			local siblings = rawget(old, "_children")
			local index = table.find(siblings, self)
			if index then table.remove(siblings, index) end
		end
		props.Parent = value
		if value then
			table.insert(rawget(value, "_children"), self)
		end
		return
	end
	props[key] = value
	if key == "Position" then
		props.CFrame = cf(value)
	elseif key == "CFrame" then
		props.Position = value.Position
	end
end
InstanceMT.__tostring = function(self) return rawget(self, "_props").Name end

function Methods.FindFirstChild(self, name)
	for _, child in ipairs(self._children) do
		if child.Name == name then return child end
	end
	return nil
end
function Methods.FindFirstChildOfClass(self, className)
	for _, child in ipairs(self._children) do
		if child.ClassName == className then return child end
	end
	return nil
end
function Methods.WaitForChild(self, name)
	local child = Methods.FindFirstChild(self, name)
	if not child then error("WaitForChild: " .. tostring(self) .. " 아래에 " .. name .. " 없음", 2) end
	return child
end
function Methods.GetChildren(self) return table.clone(self._children) end
function Methods.ClearAllChildren(self)
	for _, child in ipairs(table.clone(self._children)) do child:Destroy() end
end
function Methods.Destroy(self)
	for _, child in ipairs(table.clone(self._children)) do child:Destroy() end
	self.Parent = nil
	self._props.Destroyed = true
end
function Methods.IsA(self, className) return self.ClassName == className end
function Methods.SetAttribute(self, name, value) self._attributes[name] = value end
function Methods.GetAttribute(self, name) return self._attributes[name] end
function Methods.GetService(self, name)
	local service = Methods.FindFirstChildOfClass(self, name)
	if not service then
		service = newInstance(name)
		service._props.Name = name
		service.Parent = self
	end
	return service
end
function Methods.GetPlayers(self)
	local list = {}
	for _, child in ipairs(self._children) do
		if child.ClassName == "Player" then table.insert(list, child) end
	end
	return list
end
function Methods.GetServerTimeNow() return now end
function Methods.FireClient(self, player, ...)
	if player == localPlayer then self.OnClientEvent:Fire(...) end
end
function Methods.FireServer(self, ...) self.OnServerEvent:Fire(localPlayer, ...) end
function Methods.AddItem(_, inst, seconds)
	task.delay(seconds, function() inst:Destroy() end)
end

local Instance = {}
function Instance.new(className) return newInstance(className) end

game = newInstance("DataModel")
workspace = game:GetService("Workspace")
local camera = newInstance("Camera")
camera.CFrame = cf(v3(0, 20, 0))
camera.Parent = workspace
workspace._props.CurrentCamera = camera

local function warn(...) print("[warn]", ...) end

-- 검사 쪽에서 쓰는 도구 ------------------------------------------------------
local mock = {}
function mock.now() return now end
function mock.frame(dt)
	dt = dt or 1 / 60
	now += dt
	local due = {}
	for i = #sleeping, 1, -1 do
		if sleeping[i].at <= now then
			table.insert(due, 1, table.remove(sleeping, i))
		end
	end
	for _, item in ipairs(due) do
		resume(item.thread, dt)
	end
	local run = game:GetService("RunService")
	run.Heartbeat:Fire(dt)
	run.RenderStepped:Fire(dt)
end
function mock.advance(seconds, eachFrame)
	local frames = math.ceil(seconds * 60)
	for _ = 1, frames do
		mock.frame()
		if eachFrame and eachFrame() then return true end
	end
	return false
end
function mock.player(name, userId, isLocal)
	local players = game:GetService("Players")
	local player = newInstance("Player")
	player.Name = name
	player.DisplayName = name
	player.UserId = userId
	local gui = newInstance("PlayerGui")
	gui.Name = "PlayerGui"
	gui.Parent = player
	local character = newInstance("Model")
	for _, partName in ipairs({ "HumanoidRootPart", "Head" }) do
		local p = newInstance("Part")
		p.Name = partName
		p.Parent = character
	end
	local humanoid = newInstance("Humanoid")
	humanoid.Name = "Humanoid"
	humanoid.Parent = character
	player.Character = character
	if isLocal then
		localPlayer = player
		players._props.LocalPlayer = player
	end
	player.Parent = players
	players.PlayerAdded:Fire(player)
	return player
end
function mock.leave(player)
	local players = game:GetService("Players")
	players.PlayerRemoving:Fire(player)
	player.Parent = nil
end
