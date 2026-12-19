import type { End } from './store'

export interface Point {
  x: number
  y: number
}
export interface Rect extends Point {
  w: number
  h: number
  rot: number
}

export const centerOf = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

export function rotate(p: Point, degrees: number): Point {
  const rad = (degrees * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos }
}

/** 돌아간 사각형 안에 점이 있는지 */
export function contains(r: Rect, p: Point): boolean {
  const c = centerOf(r)
  const local = rotate({ x: p.x - c.x, y: p.y - c.y }, -r.rot)
  return Math.abs(local.x) <= r.w / 2 && Math.abs(local.y) <= r.h / 2
}

/** 사각형의 가운데에서 toward 쪽으로 나갈 때 테두리와 만나는 점. gap만큼 바깥으로 띄운다. */
export function edgePoint(r: Rect, toward: Point, gap = 6): Point {
  const c = centerOf(r)
  const d = rotate({ x: toward.x - c.x, y: toward.y - c.y }, -r.rot)
  const length = Math.hypot(d.x, d.y)
  if (length < 0.001) return c
  const t = Math.min(d.x === 0 ? Infinity : r.w / 2 / Math.abs(d.x), d.y === 0 ? Infinity : r.h / 2 / Math.abs(d.y))
  const scale = t + gap / length
  const out = rotate({ x: d.x * scale, y: d.y * scale }, r.rot)
  return { x: c.x + out.x, y: c.y + out.y }
}

/** 화살표의 실제 양 끝 점. 붙어 있던 항목이 사라졌으면 null. */
export function resolveArrow(from: End, to: End, rects: Map<string, Rect>): [Point, Point] | null {
  const ra = 'item' in from ? rects.get(from.item) : undefined
  const rb = 'item' in to ? rects.get(to.item) : undefined
  const pa = 'item' in from ? (ra ? centerOf(ra) : null) : from
  const pb = 'item' in to ? (rb ? centerOf(rb) : null) : to
  if (!pa || !pb) return null
  return [ra ? edgePoint(ra, pb) : pa, rb ? edgePoint(rb, pa) : pb]
}

/** 점 위에 있는 항목 중 맨 위의 것 */
export function hitTest(point: Point, rects: Map<string, Rect>, order: Map<string, number>): string | null {
  let best: string | null = null
  let bestZ = -Infinity
  rects.forEach((rect, id) => {
    const z = order.get(id)
    if (z === undefined || z < bestZ || !contains(rect, point)) return
    best = id
    bestZ = z
  })
  return best
}
