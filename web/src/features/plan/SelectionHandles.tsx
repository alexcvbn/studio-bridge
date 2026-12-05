import type { PointerEvent as ReactPointerEvent } from 'react'
import { useReactFlow, useViewport } from '@xyflow/react'
import { RotateCw } from 'lucide-react'
import { rotate } from './geometry'
import type { ItemNodeType } from './ItemNode'
import { beginGesture, live, type Item } from './store'

const MIN_SIDE = 24
const CORNERS = [
  { at: 'nw', sx: -1, sy: -1 },
  { at: 'ne', sx: 1, sy: -1 },
  { at: 'sw', sx: -1, sy: 1 },
  { at: 'se', sx: 1, sy: 1 },
] as const

/**
 * 고른 항목의 크기 조절 모서리와 돌리기 손잡이.
 * 항목 안이 아니라 맨 위 층에 그려서 다른 항목이나 화살표에 가려지지 않는다.
 * 화면을 축소해도 손잡이는 같은 크기로 보이고 잡힌다.
 */
export function SelectionHandles({ nodes, editingId }: { nodes: ItemNodeType[]; editingId: string | null }) {
  const flow = useReactFlow()
  const { zoom } = useViewport()

  const flowPoint = (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })

  const track = (e: ReactPointerEvent, move: (ev: PointerEvent) => void) => {
    e.stopPropagation()
    e.preventDefault()
    beginGesture()
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      live.flush()
      // 손잡이 밖에서 손을 떼면 그 클릭이 빈 캔버스로 가서 선택이 풀린다. 바로 뒤따르는 클릭 한 번은 막는다.
      const swallow = (click: MouseEvent) => click.stopPropagation()
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, true), 0)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  // 모서리를 끌면 반대쪽 모서리는 제자리에 둔 채 크기가 바뀐다. 돌아간 항목도 같은 방식으로 계산한다.
  const startResize = (e: ReactPointerEvent, item: Item, sx: number, sy: number) => {
    const start = flowPoint(e)
    const { id, x, y, w, h, rot } = item
    const anchorOffset = rotate({ x: (-sx * w) / 2, y: (-sy * h) / 2 }, rot)
    const anchor = { x: x + w / 2 + anchorOffset.x, y: y + h / 2 + anchorOffset.y }
    track(e, (ev) => {
      const p = flowPoint(ev)
      const local = rotate({ x: p.x - start.x, y: p.y - start.y }, -rot)
      let nw = Math.max(MIN_SIDE, w + sx * local.x)
      let nh = Math.max(MIN_SIDE, h + sy * local.y)
      if (item.type === 'image' || ev.shiftKey) {
        // 사진은 비율을 지킨다. 다른 항목은 Shift를 누르면 지킨다.
        const scale = Math.max(nw / w, nh / h)
        nw = w * scale
        nh = h * scale
      }
      const half = rotate({ x: (sx * nw) / 2, y: (sy * nh) / 2 }, rot)
      live.patch(id, { x: anchor.x + half.x - nw / 2, y: anchor.y + half.y - nh / 2, w: nw, h: nh })
    })
  }

  const startRotate = (e: ReactPointerEvent, item: Item) => {
    const cx = item.x + item.w / 2
    const cy = item.y + item.h / 2
    track(e, (ev) => {
      const p = flowPoint(ev)
      let angle = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90
      // 45도 근처에서는 딱 맞게 붙는다. Shift를 누르면 15도씩 돈다.
      const near = Math.round(angle / 45) * 45
      if (ev.shiftKey) angle = Math.round(angle / 15) * 15
      else if (Math.abs(angle - near) < 4) angle = near
      live.patch(item.id, { rot: ((Math.round(angle) + 540) % 360) - 180 })
    })
  }

  return (
    <>
      {nodes.map((node) => {
        const item = node.data.item
        if (!node.selected || node.id === editingId || item.type === 'comment') return null
        // 화면에 보이는 크기에 맞춰 손잡이를 줄인다. 아주 작은 항목에서 손잡이끼리 겹치지 않게 한다.
        const shown = Math.min(item.w, item.h) * zoom
        const hit = Math.max(12, Math.min(24, shown * 0.6))
        return (
          <div
            key={node.id}
            className="handles"
            style={{
              left: node.position.x,
              top: node.position.y,
              width: item.w,
              height: item.h,
              transform: item.rot ? `rotate(${item.rot}deg)` : undefined,
              ['--k' as string]: 1 / zoom,
              ['--hit' as string]: `${hit}px`,
            }}
          >
            {CORNERS.map((c) => (
              <i key={c.at} className={`grip ${c.at}`} onPointerDown={(e) => startResize(e, item, c.sx, c.sy)} />
            ))}
            {item.type !== 'section' && (
              <i className="turn" title="끌어서 돌리기" onPointerDown={(e) => startRotate(e, item)}>
                <RotateCw />
              </i>
            )}
          </div>
        )
      })}
    </>
  )
}
