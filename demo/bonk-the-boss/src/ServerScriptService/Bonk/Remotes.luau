--!nonstrict
-- 서버와 클라이언트가 주고받는 통로 두 개.
--   Round: 서버 → 클라이언트 ("start" | "down" | "end" | "notice", 내용)
--   Input: 클라이언트 → 서버 ("drag" | "skill", 방향 x, 방향 z)
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local folder = Instance.new("Folder")
folder.Name = "BonkRemotes"

local round = Instance.new("RemoteEvent")
round.Name = "Round"
round.Parent = folder

local input = Instance.new("RemoteEvent")
input.Name = "Input"
input.Parent = folder

folder.Parent = ReplicatedStorage

local Remotes = { Round = round, Input = input }

-- 화면 위쪽에 잠깐 뜨는 안내
function Remotes.notify(player, text)
	round:FireClient(player, "notice", { text = text })
end

return Remotes
