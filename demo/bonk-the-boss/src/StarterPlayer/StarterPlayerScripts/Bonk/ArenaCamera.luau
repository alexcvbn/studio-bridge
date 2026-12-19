--!nonstrict
-- 보스전 동안 카메라를 아레나 바로 위에 고정한다. 싸움은 납작한 2D라서 위에서 내려다본다.
-- 화면 아래쪽이 로비 쪽(내 공이 놓이는 쪽), 위쪽이 아레나 안쪽이다.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local ArenaCamera = {}
local connection

function ArenaCamera.enter(center, half)
	ArenaCamera.leave()
	local view = CFrame.lookAt(center + Vector3.new(0, half * 2.1, 0), center, Vector3.new(0, 0, 1))
	connection = RunService.RenderStepped:Connect(function()
		local camera = workspace.CurrentCamera
		if camera then
			camera.CameraType = Enum.CameraType.Scriptable
			camera.FieldOfView = 70
			camera.CFrame = view
		end
	end)
end

function ArenaCamera.leave()
	if not connection then
		return
	end
	connection:Disconnect()
	connection = nil
	local camera = workspace.CurrentCamera
	if camera then
		camera.CameraType = Enum.CameraType.Custom
		local character = Players.LocalPlayer.Character
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if humanoid then
			camera.CameraSubject = humanoid
		end
	end
end

return ArenaCamera
