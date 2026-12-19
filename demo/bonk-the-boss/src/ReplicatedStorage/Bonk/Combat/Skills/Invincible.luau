--!nonstrict
-- 방패 보스의 스킬. 잠깐 동안 어떤 피해도 받지 않는다. 방향이 없어서 그냥 누른다.
local Invincible = {}

function Invincible.use(sim, ball)
	local def = sim.config.Skills.Invincible
	ball.invUntil = sim.time + def.duration
end

return Invincible
