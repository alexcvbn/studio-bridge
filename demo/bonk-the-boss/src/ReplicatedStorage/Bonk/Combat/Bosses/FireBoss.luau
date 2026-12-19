--!nonstrict
-- 보스 2. 가장 가까운 공을 겨눠 예고선을 보인 뒤, 그 방향으로 불을 뿜는다.
-- 방향은 예고할 때 정해지고 바뀌지 않는다. 보스 앞쪽은 위험하고 뒤쪽은 안전하다.
local FireBoss = {}

function FireBoss.update(sim, boss)
	local pattern = boss.def.pattern
	local mem = boss.mem
	local now = sim.time
	if not mem.state then
		mem.state = "rest"
		mem.untilAt = now + pattern.rest
	end
	if now < mem.untilAt then
		return
	end

	if mem.state == "rest" then
		local bestX, bestZ, bestDist
		for _, id in ipairs(sim.order) do
			local ball = sim.balls[id]
			if ball.alive then
				local dx, dz = ball.x - boss.x, ball.z - boss.z
				local dist = math.sqrt(dx * dx + dz * dz)
				if dist > 0.001 and (not bestDist or dist < bestDist) then
					bestX, bestZ, bestDist = dx / dist, dz / dist, dist
				end
			end
		end
		if bestDist then
			boss.aimX, boss.aimZ = bestX, bestZ
		end
		mem.state = "telegraph"
		mem.untilAt = now + pattern.telegraph
		boss.telegraph = "fire"
	elseif mem.state == "telegraph" then
		mem.state = "flame"
		mem.untilAt = now + pattern.flame
		boss.telegraph = nil
		boss.flame = true
	else
		mem.state = "rest"
		mem.untilAt = now + pattern.rest
		boss.flame = false
	end
end

return FireBoss
