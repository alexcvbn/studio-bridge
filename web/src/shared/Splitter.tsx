import { useEffect, useRef } from 'react'

/**
 * 두 칸 사이의 경계. 끌면 크기가 바뀌고, 두 번 누르면 처음 크기로 돌아간다.
 * 크기는 CSS 변수(cssVar)로 target 요소에 쓰고, 이 브라우저에 기억한다.
 * 키보드: 경계에 초점을 두고 화살표로 16px씩 (Shift는 64px).
 */
export function Splitter({
  axis,
  target,
  measure,
  cssVar,
  storageKey,
  min,
  max,
  invert = false,
  className,
  label,
}: {
  /** x: 좌우로 끈다(세로 경계), y: 위아래로 끈다(가로 경계) */
  axis: 'x' | 'y'
  /** CSS 변수를 쓸 요소 */
  target: () => HTMLElement | null
  /** 지금 크기(px) */
  measure: () => number
  cssVar: string
  storageKey: string
  min: number
  max: () => number
  /** 끄는 방향과 크기가 반대일 때 (아래 칸의 위쪽 경계 등) */
  invert?: boolean
  className?: string
  label: string
}) {
  const drag = useRef<{ start: number; size: number } | null>(null)
  const key = `studio-bridge.size.${storageKey}`

  const clamp = (size: number) => Math.round(Math.min(Math.max(size, min), Math.max(min, max())))
  const set = (size: number) => target()?.style.setProperty(cssVar, `${clamp(size)}px`)
  const save = () => {
    const value = target()?.style.getPropertyValue(cssVar)
    try {
      if (value) localStorage.setItem(key, value)
    } catch {
      // 기억하지 못해도 지금 화면에서는 바뀐다.
    }
  }

  // 기억해 둔 크기를 다시 쓴다. 이 경계가 사라지면 원래 크기로 돌린다(탭을 바꿀 때 등).
  useEffect(() => {
    const el = target()
    try {
      const saved = Number.parseFloat(localStorage.getItem(key) ?? '')
      if (el && Number.isFinite(saved)) el.style.setProperty(cssVar, `${saved}px`)
    } catch {
      // 저장소를 못 읽으면 기본 크기
    }
    return () => {
      el?.style.removeProperty(cssVar)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cssVar])

  const pos = (e: { clientX: number; clientY: number }) => (axis === 'x' ? e.clientX : e.clientY)

  return (
    <div
      className={`splitter ${className ?? ''}`}
      data-axis={axis}
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      title={`${label} (끌어서 크기 조절, 두 번 누르면 처음 크기)`}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { start: pos(e), size: measure() }
        document.documentElement.dataset.resizing = axis
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const delta = (pos(e) - d.start) * (invert ? -1 : 1)
        set(d.size + delta)
      }}
      onPointerUp={(e) => {
        if (!drag.current) return
        drag.current = null
        e.currentTarget.releasePointerCapture(e.pointerId)
        delete document.documentElement.dataset.resizing
        save()
      }}
      onLostPointerCapture={() => {
        if (!drag.current) return
        drag.current = null
        delete document.documentElement.dataset.resizing
        save()
      }}
      onDoubleClick={() => {
        target()?.style.removeProperty(cssVar)
        try {
          localStorage.removeItem(key)
        } catch {
          // 무시
        }
      }}
      onKeyDown={(e) => {
        const back = axis === 'x' ? 'ArrowLeft' : 'ArrowUp'
        const forward = axis === 'x' ? 'ArrowRight' : 'ArrowDown'
        if (e.key !== back && e.key !== forward) return
        e.preventDefault()
        const step = (e.shiftKey ? 64 : 16) * (e.key === forward ? 1 : -1) * (invert ? -1 : 1)
        set(measure() + step)
        save()
      }}
    />
  )
}
