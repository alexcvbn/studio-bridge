--!nonstrict
-- 보스 1. 주기적으로 방패를 든다. 들기 전에 예고가 보인다.
-- 방패 중에 부딪히면 보스는 피해를 받지 않는다. 방패가 내려간 틈에 돌진을 맞혀야 한다.
local ShieldBoss = {}

function ShieldBoss.update(sim, boss)
	local pattern = boss.def.pattern
	local cycle = pattern.open + pattern.telegraph + pattern.shield
	local phase = (sim.time - sim.wakeAt) % cycle
	if phase < pattern.open then
		boss.shield = false
		boss.telegraph = nil
	elseif phase < pattern.open + pattern.telegraph then
		boss.shield = false
		boss.telegraph = "shield"
	else
		boss.shield = true
		boss.telegraph = nil
	end
end

return ShieldBoss
