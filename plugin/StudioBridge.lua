-- Studio Bridge 플러그인: 장소 전체 보내기
-- "보내기" 버튼 하나와 "마지막으로 보낸 시각" 한 줄이 전부다.
-- 버튼을 누르면 이 장소의 Explorer 트리 전체(서비스 → 폴더 → 모델·스크립트 …)와 스크립트 원문을 서버로 보낸다.
-- 한 번이라도 보낸 장소는 다음부터 Studio에서 열 때 자동으로 한 번 보낸다.
-- 서버 주소·팀 키는 접힌 "설정" 안에 있다. 같은 PC의 서버를 쓰면 건드릴 일이 없다.
--
-- 서버 계약: POST {서버}/api/projects/studio-bridge/tree/sync  (조각마다 한 번)
--   보냄: sync_id, part, parts, place_name, place_id, truncated, nodes, sources
--   nodes: [[부모 번호, 이름, 클래스], [부모 번호, 이름, 클래스, 줄 수, 지문], ...]
--     · 번호는 모든 조각을 이어 붙인 순서(0부터). 최상위(서비스)의 부모는 -1.
--   sources: { "노드 번호": "스크립트 원문" }  (스크립트당 256KB까지. 넘으면 원문 없이 구조만)
--   받음: { complete: false, received_parts, parts } 또는 { complete: true, sync: {...} }
-- 연결 확인: GET {서버}/api/projects/studio-bridge/access → { project_id, mode: "shared" | "local" }
-- 공유 모드 서버의 팀 키는 X-StudioBridge-Key 헤더로 보낸다.
--
-- 스크립트 원문은 프로그램 화면에 나오지 않는다. 서버만 보관하고, 누군가 "AI로 정리"를 누를 때 AI에게만 넘긴다.
-- 만들지 않는 것: 속성(위치·크기 등) 전송, 서버에서 Studio로 되돌리기, 게임 값 변경, Studio 안에서 변경사항 보기.

local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")
local ScriptEditorService = game:GetService("ScriptEditorService")

-- 플레이 테스트 중에는 실행 중인 게임(캐릭터 등)이 섞이므로 편집 상태에서만 동작한다.
if not RunService:IsEdit() then
	return
end

local PROJECT_ID = "studio-bridge"
local DEFAULT_SERVER = "http://localhost:8000"
local SETTING_SERVER = "StudioBridgeServerUrl"
-- 팀 키는 이 PC의 플러그인 설정에만 둔다. 화면에는 다시 보여주지 않는다.
local SETTING_KEY = "StudioBridgeTeamKey"
local KEY_HEADER = "X-StudioBridge-Key"
local KEY_MASK = "●●●●●●●● (저장됨, 바꾸려면 클릭)"

-- Explorer에 보이는 서비스. 없는 서비스는 새로 만들지 않고 건너뛴다.
local SERVICES = {
	"Workspace",
	"Players",
	"Lighting",
	"MaterialService",
	"ReplicatedFirst",
	"ReplicatedStorage",
	"ServerScriptService",
	"ServerStorage",
	"StarterGui",
	"StarterPack",
	"StarterPlayer",
	"Teams",
	"SoundService",
	"TextChatService",
}
local SCRIPT_TYPES = { Script = true, LocalScript = true, ModuleScript = true }

-- 서버가 받는 한도와 맞춘다. (server/app/tree.py)
local MAX_NODES = 100000
local MAX_NODES_PER_PART = 5000
local MAX_PARTS = 400
local MAX_NAME_CHARS = 80
local MAX_SOURCE_BYTES = 262144
-- 요청 하나의 본문 크기. Studio의 HTTP 요청 한도(약 1MB)보다 넉넉히 작게 잡는다.
local MAX_PART_BYTES = 700000
-- 큰 장소를 읽는 동안 Studio가 멈춘 것처럼 보이지 않게 이 시간(초)마다 한 번 쉰다.
local YIELD_AFTER = 0.02
-- Studio를 켠 뒤 자동으로 보내기 전에 기다리는 시간(초). 장소가 다 열릴 시간을 준다.
local AUTO_DELAY = 5

-- "이 장소를 보낸 적이 있다"와 마지막으로 보낸 시각은 장소마다 따로 기억한다.
-- 다른 게임을 열었을 때 그 트리가 자동으로 덮어쓰지 않게 하기 위해서다.
-- 아직 게시하지 않은 장소(PlaceId 0)는 서로 구분할 수 없어 기억하지 않는다. 그런 장소는 매번 버튼으로 보낸다.
local sentSetting: string? = if game.PlaceId ~= 0 then `StudioBridgeSent_{game.PlaceId}` else nil

-- ---------- 화면 ----------
local toolbar = plugin:CreateToolbar("Studio Bridge")
local sendToolbarButton = toolbar:CreateButton("보내기", "이 장소 전체를 Studio Bridge로 보내기", "")
local panelButton = toolbar:CreateButton("패널", "Studio Bridge 패널 열기/닫기", "")
sendToolbarButton.ClickableWhenViewportHidden = true
panelButton.ClickableWhenViewportHidden = true

local widget = plugin:CreateDockWidgetPluginGui(
	"StudioBridgePanel",
	DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Float, false, false, 300, 150, 240, 120)
)
widget.Title = "Studio Bridge"

local root = Instance.new("ScrollingFrame")
root.Size = UDim2.fromScale(1, 1)
root.BackgroundColor3 = Color3.fromRGB(46, 46, 46)
root.BorderSizePixel = 0
root.CanvasSize = UDim2.new(0, 0, 0, 0)
root.AutomaticCanvasSize = Enum.AutomaticSize.Y
root.ScrollingDirection = Enum.ScrollingDirection.Y
root.ScrollBarThickness = 6
root.Parent = widget

local padding = Instance.new("UIPadding")
padding.PaddingTop = UDim.new(0, 10)
padding.PaddingBottom = UDim.new(0, 10)
padding.PaddingLeft = UDim.new(0, 10)
padding.PaddingRight = UDim.new(0, 14)
padding.Parent = root

local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 6)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = root

local WHITE = Color3.fromRGB(230, 230, 230)
local GRAY = Color3.fromRGB(110, 110, 110)
local BLUE = Color3.fromRGB(0, 120, 215)

local function makeLabel(text: string, order: number, height: number): TextLabel
	local label = Instance.new("TextLabel")
	label.Size = UDim2.new(1, 0, 0, height)
	label.BackgroundTransparency = 1
	label.TextColor3 = WHITE
	label.TextXAlignment = Enum.TextXAlignment.Left
	label.TextYAlignment = Enum.TextYAlignment.Top
	label.TextWrapped = true
	label.Font = Enum.Font.Gotham
	label.TextSize = 13
	label.Text = text
	label.LayoutOrder = order
	label.Parent = root
	return label
end

local function makeButton(text: string, order: number, height: number): TextButton
	local button = Instance.new("TextButton")
	button.Size = UDim2.new(1, 0, 0, height)
	button.BackgroundColor3 = BLUE
	button.TextColor3 = Color3.new(1, 1, 1)
	button.Font = Enum.Font.GothamBold
	button.TextSize = 14
	button.Text = text
	button.AutoButtonColor = true
	button.LayoutOrder = order
	button.Parent = root
	return button
end

local function makeBox(order: number): TextBox
	local box = Instance.new("TextBox")
	box.Size = UDim2.new(1, 0, 0, 26)
	box.BackgroundColor3 = Color3.fromRGB(30, 30, 30)
	box.TextColor3 = Color3.new(1, 1, 1)
	box.Font = Enum.Font.Code
	box.TextSize = 13
	box.TextXAlignment = Enum.TextXAlignment.Left
	box.LayoutOrder = order
	box.Parent = root
	return box
end

-- 평소에 보이는 것은 이 두 가지뿐이다.
local sendButton = makeButton("보내기", 1, 40)
sendButton.TextSize = 16
local statusLabel = makeLabel("", 2, 0)
statusLabel.AutomaticSize = Enum.AutomaticSize.Y

-- 접힌 설정
local settingsToggle = Instance.new("TextButton")
settingsToggle.Size = UDim2.new(1, 0, 0, 20)
settingsToggle.BackgroundTransparency = 1
settingsToggle.TextColor3 = Color3.fromRGB(160, 160, 160)
settingsToggle.TextXAlignment = Enum.TextXAlignment.Left
settingsToggle.Font = Enum.Font.Gotham
settingsToggle.TextSize = 12
settingsToggle.Text = "▸ 설정"
settingsToggle.LayoutOrder = 3
settingsToggle.Parent = root

local settingsParts: { GuiObject } = {}
local function inSettings<T>(item: T): T
	table.insert(settingsParts, item :: any)
	return item
end

inSettings(makeLabel("서버 주소", 10, 16))
local serverBox = inSettings(makeBox(11))
serverBox.ClearTextOnFocus = false
serverBox.Text = (plugin:GetSetting(SETTING_SERVER) :: string?) or DEFAULT_SERVER

inSettings(makeLabel("팀 키 (공유 모드 서버일 때만. 같은 PC면 비워 둠)", 12, 16))
local teamKey: string = (plugin:GetSetting(SETTING_KEY) :: string?) or ""
local keyBox = inSettings(makeBox(13))
keyBox.PlaceholderText = "팀 키 입력 후 Enter"
-- 누르면 가림 표시를 지우고 새 키를 받는다. 아무것도 입력하지 않으면 기존 키를 유지한다.
keyBox.ClearTextOnFocus = true

local checkButton = inSettings(makeButton("연결 확인", 14, 26))
checkButton.BackgroundColor3 = GRAY
local clearKeyButton = makeButton("저장된 팀 키 지우기", 15, 26)
clearKeyButton.BackgroundColor3 = GRAY
local connLabel = inSettings(makeLabel("", 16, 0))
connLabel.AutomaticSize = Enum.AutomaticSize.Y

-- ---------- 상태 ----------
local sending = false
local checking = false
local settingsOpen = false

local TONE_COLORS = {
	info = WHITE,
	busy = Color3.fromRGB(255, 214, 102),
	ok = Color3.fromRGB(120, 220, 140),
	fail = Color3.fromRGB(255, 120, 120),
}
type Tone = "info" | "busy" | "ok" | "fail"

local function setStatus(text: string, tone: Tone)
	statusLabel.Text = text
	statusLabel.TextColor3 = TONE_COLORS[tone]
end

local function setConn(text: string, tone: Tone)
	connLabel.Text = text
	connLabel.TextColor3 = TONE_COLORS[tone]
end

local function lastSentAt(): number?
	if sentSetting == nil then
		return nil
	end
	local saved = plugin:GetSetting(sentSetting)
	return if type(saved) == "number" then saved else nil
end

local function showLastSent(extra: string?)
	local at = lastSentAt()
	local line = if at ~= nil
		then `마지막으로 보낸 시각: {os.date("%Y-%m-%d %H:%M", at)}`
		else "아직 보낸 적 없음"
	setStatus(if extra ~= nil then `{line}\n{extra}` else line, "info")
end

local function refreshSendButton()
	sendButton.Active = not sending
	sendButton.AutoButtonColor = not sending
	sendButton.Text = if sending then "보내는 중..." else "보내기"
	sendButton.BackgroundColor3 = if sending then GRAY else BLUE
end

local function showKeyMask()
	keyBox.Text = if teamKey ~= "" then KEY_MASK else ""
	clearKeyButton.Visible = settingsOpen and teamKey ~= ""
end

local function refreshSettings()
	settingsToggle.Text = if settingsOpen then "▾ 설정" else "▸ 설정"
	for _, item in settingsParts do
		item.Visible = settingsOpen
	end
	showKeyMask()
end

settingsToggle.Activated:Connect(function()
	settingsOpen = not settingsOpen
	refreshSettings()
end)

local function serverUrl(): string
	-- 끝의 / 는 지워서 주소를 이어 붙일 때 // 가 생기지 않게 한다.
	local url = string.gsub(serverBox.Text, "%s+", "")
	url = string.gsub(url, "/+$", "")
	return url
end

serverBox.FocusLost:Connect(function()
	serverBox.Text = serverUrl()
	plugin:SetSetting(SETTING_SERVER, serverBox.Text)
end)

-- ---------- 팀 키 ----------
keyBox.FocusLost:Connect(function()
	local typed = string.gsub(keyBox.Text, "^%s+", "")
	typed = string.gsub(typed, "%s+$", "")
	if typed ~= "" and typed ~= KEY_MASK then
		teamKey = typed
		plugin:SetSetting(SETTING_KEY, teamKey)
		setConn("팀 키를 저장했습니다. '연결 확인'으로 서버가 받아 주는지 확인하세요.", "info")
	end
	showKeyMask()
end)

clearKeyButton.Activated:Connect(function()
	teamKey = ""
	plugin:SetSetting(SETTING_KEY, "")
	showKeyMask()
	setConn("저장된 팀 키를 지웠습니다. 같은 PC의 서버에만 연결됩니다.", "info")
end)

-- 모든 요청에 같은 헤더를 붙인다. 키는 헤더로만 보내고 주소·화면에 넣지 않는다.
local function requestHeaders(json: boolean): { [string]: string }
	local headers = {}
	if json then
		headers["Content-Type"] = "application/json"
	end
	if teamKey ~= "" then
		headers[KEY_HEADER] = teamKey
	end
	return headers
end

-- 연결 자체가 안 될 때 확인할 것. 다른 PC의 localhost는 서버 PC가 아니다.
local CONNECT_HINT =
	"확인: 서버가 켜져 있는지, 다른 PC의 서버라면 '설정'의 주소가 http://서버PC IP:8000인지(localhost 아님), 서버 PC 방화벽이 8000번을 막지 않는지."

local function errorMessage(status: number, body: string): string
	local ok, data = pcall(function()
		return HttpService:JSONDecode(body)
	end)
	if ok and type(data) == "table" and type(data.detail) == "table" and type(data.detail.message) == "string" then
		return `서버 오류 {status}: {data.detail.message}`
	end
	return `서버 오류 {status}`
end

-- ---------- 트리 읽기 ----------
local function readSource(target: Instance): string
	-- 편집기에 열려 있으면 저장 전 편집 내용까지 읽는다. 실패하면 Source 속성을 쓴다.
	local ok, source = pcall(function()
		return ScriptEditorService:GetEditorSource(target :: any)
	end)
	if ok and type(source) == "string" then
		return source
	end
	return (target :: any).Source
end

local function lineCount(code: string): number
	local _, breaks = string.gsub(code, "\n", "")
	return breaks + 1
end

-- 내용이 바뀌었는지만 알아보는 짧은 값. 원문을 되살릴 수 없고 보안용이 아니다.
local function fingerprint(code: string): string
	local h = 5381
	for i = 1, #code do
		h = bit32.bxor(h * 33, string.byte(code, i))
	end
	return string.format("%08x", h)
end

-- 서버로 보낼 수 있는 이름으로 바꾼다. 깨진 글자가 있으면 JSON으로 만들 수 없어 대체 이름을 쓴다.
local function safeName(raw: string): string
	local length = utf8.len(raw)
	if length == nil then
		return "(읽을 수 없는 이름)"
	end
	if length > MAX_NAME_CHARS then
		local cut = utf8.offset(raw, MAX_NAME_CHARS + 1)
		if cut ~= nil then
			return string.sub(raw, 1, cut - 1) .. "…"
		end
	end
	return raw
end

local lastYield = os.clock()
local function breathe()
	if os.clock() - lastYield > YIELD_AFTER then
		task.wait()
		lastYield = os.clock()
	end
end

type Collected = {
	nodes: { { any } },
	-- 노드 번호(0부터) → JSON으로 바꾼 스크립트 원문. 보낼 수 없는 원문은 없다.
	sources: { [number]: string },
	truncated: boolean,
	scripts: number,
	skipped: number,
}

-- 서비스부터 아래로 내려가며 부모가 항상 자식보다 먼저 나오게 담는다.
local function collect(): Collected
	local nodes: { { any } } = {}
	local sources: { [number]: string } = {}
	local scripts = 0
	local skipped = 0
	local truncated = false
	local stack: { { any } } = {}

	for i = #SERVICES, 1, -1 do
		local ok, service = pcall(function()
			return game:FindService(SERVICES[i])
		end)
		if ok and service ~= nil then
			table.insert(stack, { service, -1 })
		end
	end

	while #stack > 0 do
		if #nodes >= MAX_NODES then
			truncated = true
			break
		end
		local item = table.remove(stack) :: { any }
		local inst = item[1] :: Instance
		local okInfo, name, className = pcall(function()
			return inst.Name, inst.ClassName
		end)
		if okInfo then
			local index = #nodes
			local node: { any } = { item[2], safeName(name), className }
			if SCRIPT_TYPES[className] then
				scripts += 1
				local okSource, source = pcall(readSource, inst)
				if okSource and type(source) == "string" then
					node[4] = lineCount(source)
					node[5] = fingerprint(source)
					-- 너무 크거나 깨진 글자가 있는 원문은 보내지 않고 구조만 보낸다.
					local encoded: string? = nil
					if #source <= MAX_SOURCE_BYTES and utf8.len(source) ~= nil then
						local okEncode, text = pcall(function()
							return HttpService:JSONEncode(source)
						end)
						if okEncode and #text <= MAX_PART_BYTES - 1000 then
							encoded = text
						end
					end
					if encoded ~= nil then
						sources[index] = encoded
					else
						skipped += 1
					end
				else
					node[4] = 0
					node[5] = "unreadable"
					skipped += 1
				end
			end
			table.insert(nodes, node)
			breathe()

			local okChildren, children = pcall(function()
				return inst:GetChildren()
			end)
			if okChildren then
				-- 뒤에서부터 쌓아야 꺼낼 때 Explorer와 같은 순서가 된다.
				for i = #children, 1, -1 do
					local child = children[i]
					-- 편집 화면의 카메라는 게임 내용이 아니고 움직일 때마다 바뀌므로 뺀다.
					if not (inst == workspace and child.ClassName == "Camera") then
						table.insert(stack, { child, index })
					end
				end
			end
		end
	end

	return { nodes = nodes, sources = sources, truncated = truncated, scripts = scripts, skipped = skipped }
end

-- 노드와 원문을 요청 하나에 실을 만큼씩 나눈다. 돌려주는 값은 조각마다 `"nodes":[...],"sources":{...}` 문자열이다.
local function encodeParts(collected: Collected): { string }
	local parts: { string } = {}
	local current: { { any } } = {}
	local currentSources: { string } = {}
	local bytes = 0

	local function flush()
		table.insert(
			parts,
			'"nodes":' .. HttpService:JSONEncode(current) .. ',"sources":{' .. table.concat(currentSources, ",") .. "}"
		)
		current = {}
		currentSources = {}
		bytes = 0
		breathe()
	end

	for position, node in collected.nodes do
		local index = position - 1
		local encodedSource = collected.sources[index]
		-- 이름의 한글은 JSON에서 길어질 수 있어 넉넉히 센다.
		local size = #(node[2] :: string) * 2 + #(node[3] :: string) + 48
		if encodedSource ~= nil then
			size += #encodedSource + 16
		end
		if #current > 0 and (#current >= MAX_NODES_PER_PART or bytes + size > MAX_PART_BYTES) then
			flush()
		end
		table.insert(current, node)
		if encodedSource ~= nil then
			table.insert(currentSources, `"{index}":{encodedSource}`)
		end
		bytes += size
	end
	if #current > 0 or #parts == 0 then
		flush()
	end
	return parts
end

-- ---------- 보내기 ----------
-- quiet이면(자동 전송) 실패해도 패널을 열지 않고 상태 줄에만 남긴다.
local function send(quiet: boolean)
	if sending then
		return
	end
	local url = serverUrl()
	if url == "" then
		setStatus("'설정'에 서버 주소를 입력하세요.", "fail")
		return
	end
	sending = true
	refreshSendButton()

	local function fail(text: string)
		sending = false
		refreshSendButton()
		local at = lastSentAt()
		local last = if at ~= nil then `\n마지막으로 보낸 시각: {os.date("%Y-%m-%d %H:%M", at)}` else ""
		setStatus(`보내지 못했습니다 ({os.date("%H:%M")})\n{text}{last}`, "fail")
	end

	setStatus("장소를 읽는 중...", "busy")
	lastYield = os.clock()
	local okCollect, collected = pcall(collect)
	if not okCollect then
		fail(`장소를 읽지 못했습니다.\n{tostring(collected)}`)
		return
	end
	local okEncode, parts = pcall(encodeParts, collected)
	if not okEncode then
		fail(`보낼 모양으로 바꾸지 못했습니다.\n{tostring(parts)}`)
		return
	end
	if #parts > MAX_PARTS then
		fail("장소가 너무 커서 한 번에 보낼 수 없습니다.")
		return
	end

	local syncId = string.lower(HttpService:GenerateGUID(false))
	local head = '{"sync_id":'
		.. HttpService:JSONEncode(syncId)
		.. ',"parts":'
		.. tostring(#parts)
		.. ',"place_name":'
		.. HttpService:JSONEncode(safeName(game.Name))
		.. ',"place_id":'
		.. string.format("%d", game.PlaceId)
		.. ',"truncated":'
		.. tostring(collected.truncated)

	for part, content in parts do
		setStatus(`보내는 중... ({part}/{#parts})`, "busy")
		local body = head .. ',"part":' .. tostring(part) .. "," .. content .. "}"
		local ok, result = pcall(function()
			return HttpService:RequestAsync({
				Url = `{url}/api/projects/{PROJECT_ID}/tree/sync`,
				Method = "POST",
				Headers = requestHeaders(true),
				Body = body,
			})
		end)
		if not ok then
			fail(`서버에 연결하지 못했습니다.\n{tostring(result)}\n{CONNECT_HINT}`)
			return
		end
		local response = result :: { Success: boolean, StatusCode: number, Body: string }
		if not response.Success then
			local hint = if response.StatusCode == 401
				then "\n'설정'에 팀 키를 넣으세요. 키는 서버를 띄운 팀원에게 확인합니다."
				else ""
			fail(`{errorMessage(response.StatusCode, response.Body)}{hint}`)
			return
		end
	end

	sending = false
	refreshSendButton()
	if sentSetting ~= nil then
		plugin:SetSetting(sentSetting, os.time())
	end
	local notes = { `{game.Name} · 항목 {#collected.nodes}개 · 스크립트 {collected.scripts}개` }
	if collected.truncated then
		table.insert(notes, `항목이 {MAX_NODES}개를 넘어 뒤쪽은 보내지 못했습니다.`)
	end
	if collected.skipped > 0 then
		table.insert(notes, `스크립트 {collected.skipped}개는 너무 크거나 읽을 수 없어 내용 없이 구조만 보냈습니다.`)
	end
	if sentSetting == nil then
		table.insert(notes, "아직 게시하지 않은 장소라 자동으로 보내지 않습니다. 바뀌면 다시 눌러 주세요.")
	end
	setStatus(
		`마지막으로 보낸 시각: {os.date("%Y-%m-%d %H:%M")}{if quiet then " (자동)" else ""}\n{table.concat(notes, "\n")}`,
		"ok"
	)
end

sendButton.Activated:Connect(function()
	task.spawn(send, false)
end)

sendToolbarButton.Click:Connect(function()
	widget.Enabled = true
	task.spawn(send, false)
end)

-- ---------- 연결 확인 (설정 안) ----------
local function checkConnection()
	if checking then
		return
	end
	local url = serverUrl()
	if url == "" then
		setConn("서버 주소를 입력하세요.", "fail")
		return
	end
	checking = true
	checkButton.Text = "확인 중..."
	setConn(`확인 중: {url}`, "busy")

	local ok, result = pcall(function()
		return HttpService:RequestAsync({
			Url = `{url}/api/projects/{PROJECT_ID}/access`,
			Method = "GET",
			Headers = requestHeaders(false),
		})
	end)

	checking = false
	checkButton.Text = "연결 확인"
	if not ok then
		setConn(`실패: 서버에 연결하지 못했습니다.\n{tostring(result)}\n{CONNECT_HINT}`, "fail")
		return
	end
	local response = result :: { Success: boolean, StatusCode: number, Body: string }
	if not response.Success then
		local hint = if response.StatusCode == 401
			then "\n팀 키를 서버를 띄운 팀원에게 다시 확인하고 위 칸에 입력하세요."
			else ""
		setConn(`실패: {errorMessage(response.StatusCode, response.Body)}{hint}`, "fail")
		return
	end
	local decodedOk, data = pcall(function()
		return HttpService:JSONDecode(response.Body)
	end)
	if not decodedOk or type(data) ~= "table" or (data.mode ~= "shared" and data.mode ~= "local") then
		setConn("실패: 서버 응답 형식이 맞지 않습니다. Studio Bridge 서버 주소가 맞는지 확인하세요.", "fail")
		return
	end
	local modeText = if data.mode == "shared" then "공유 모드 (팀 키 확인됨)" else "로컬 모드 (이 PC만)"
	setConn(`연결됨: {modeText}\n{url}`, "ok")
end

checkButton.Activated:Connect(function()
	task.spawn(checkConnection)
end)

panelButton.Click:Connect(function()
	widget.Enabled = not widget.Enabled
end)

widget:GetPropertyChangedSignal("Enabled"):Connect(function()
	panelButton:SetActive(widget.Enabled)
end)

refreshSendButton()
refreshSettings()
showLastSent(nil)

-- ---------- 자동 전송 ----------
-- 전에 '보내기'를 누른 적이 있는 장소만, Studio에서 열었을 때 한 번 보낸다.
if lastSentAt() ~= nil then
	task.delay(AUTO_DELAY, function()
		send(true)
	end)
end
