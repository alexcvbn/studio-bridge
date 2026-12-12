--!nonstrict
-- 기본 스킬. 당겼다 놓은 방향으로 튀어 나간다. 돌진 중에 부딪히면 강타가 된다(ArenaSim의 충돌 규칙).
local Dash = {}

function Dash.use(sim, ball, dirX, dirZ)
	local def = sim.config.Skills.Dash
	ball.dirX = dirX
	ball.dirZ = dirZ
	ball.dashUntil = sim.time + def.duration
end

return Dash
