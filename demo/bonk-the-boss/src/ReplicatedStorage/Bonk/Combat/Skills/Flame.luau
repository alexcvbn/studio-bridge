--!nonstrict
-- 불 보스의 스킬. 당겼다 놓은 방향으로 2초 동안 불을 뿜는다. 공이 굴러가도 불의 방향은 그대로다.
local Flame = {}

function Flame.use(sim, ball, dirX, dirZ)
	local def = sim.config.Skills.Flame
	ball.flameX = dirX
	ball.flameZ = dirZ
	ball.flameUntil = sim.time + def.duration
end

return Flame
