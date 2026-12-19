import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  ViewportPortal,
  type NodeChange,
  type Viewport,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  ArrowUpRight,
  BringToFront,
  Circle,
  Copy,
  Diamond,
  Frame,
  Image as ImageIcon,
  MessageSquare,
  MousePointer2,
  Redo2,
  SendToBack,
  Square,
  SquareRoundCorner,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react'
import type { FocusTarget } from '../../App'
import { getMe, setCursor, usePeers } from '../../shared/me'
import { imagesFrom, uploadImage } from '../../shared/uploads'
import { newId } from '../../shared/sync'
import { shortcut } from '../../shared/keys'
import { useTheme } from '../../shared/theme'
import { BoardContext } from './boardContext'
import { contains, hitTest, resolveArrow, type Point, type Rect } from './geometry'
import { ItemNode, type ItemNodeType } from './ItemNode'
import { SelectionHandles } from './SelectionHandles'
import {
  addItem,
  addItems,
  beginGesture,
  FILLS,
  INKS,
  itemsOf,
  live,
  patchItem,
  redoOnce,
  removeItems,
  reorder,
  setViewCenter,
  shownInk,
  subscribeItems,
  undoOnce,
  useCanvasItems,
  useUndoState,
  type End,
  type Item,
  type NewItem,
  type Shape,
} from './store'

type Tool = 'select' | 'text' | 'shape' | 'comment' | 'section' | 'arrow'
type Draft = { kind: 'box'; a: Point; b: Point } | { kind: 'arrow'; from: End; a: Point; b: Point }

const nodeTypes = { item: ItemNode }
const NO_EDGES: never[] = []
const SECTION_DEPTH = 1_000_000
const viewports = new Map<string, Viewport>()
// 복사한 항목. 다른 캔버스에도 붙여 넣을 수 있게 캔버스 밖에 둔다.
let clipboard: Item[] = []
let pasteCount = 0

const SHAPES: { kind: Shape; label: string; icon: typeof Square }[] = [
  { kind: 'rect', label: '사각형', icon: Square },
  { kind: 'round', label: '둥근 사각형', icon: SquareRoundCorner },
  { kind: 'ellipse', label: '원', icon: Circle },
  { kind: 'diamond', label: '마름모', icon: Diamond },
]

// 캔버스를 연 직후 한꺼번에 들어오는 항목은 그냥 두고, 그 뒤에 새로 생긴 항목만 나타나는 효과를 준다.
const BORN_AFTER_MS = 800

function toNodes(prev: ItemNodeType[], items: Item[], dragging: Set<string>, fresh = false): ItemNodeType[] {
  const old = new Map(prev.map((n) => [n.id, n]))
  return items
    .filter((item) => item.type !== 'arrow')
    .map((item) => {
      const before = old.get(item.id)
      // 바뀌지 않은 항목은 같은 객체를 돌려줘서 다시 그리지 않는다.
      if (before && before.data.item === item) return before
      return {
        ...(before ? { selected: before.selected, measured: before.measured, dragging: before.dragging } : {}),
        id: item.id,
        // 내가 만들었든 팀원이 만들었든, 새로 생긴 항목에 표시를 단다. (board-theme.css의 it-born)
        className: before ? before.className : fresh ? 'it-born' : undefined,
        type: 'item' as const,
        // 내가 끌고 있는 항목은 내 손의 위치가 우선이다.
        position: before && dragging.has(item.id) ? before.position : { x: item.x, y: item.y },
        width: item.w,
        // 코멘트는 내용에 따라 높이가 정해진다.
        height: item.type === 'comment' ? undefined : item.h,
        zIndex: item.type === 'section' ? item.z - SECTION_DEPTH : item.z,
        data: { item },
      }
    })
}

function rectOf(node: ItemNodeType): Rect {
  const item = node.data.item
  return {
    x: node.position.x,
    y: node.position.y,
    w: node.measured?.width ?? item.w,
    h: node.measured?.height ?? (item.h || 120),
    rot: item.rot,
  }
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

function arrowHead(a: Point, b: Point): string {
  const angle = Math.atan2(b.y - a.y, b.x - a.x)
  const size = 11
  const left = { x: b.x - size * Math.cos(angle - 0.42), y: b.y - size * Math.sin(angle - 0.42) }
  const right = { x: b.x - size * Math.cos(angle + 0.42), y: b.y - size * Math.sin(angle + 0.42) }
  return `${b.x},${b.y} ${left.x},${left.y} ${right.x},${right.y}`
}

function PeerCursors({ canvasId }: { canvasId: string }) {
  const peers = usePeers()
  const { zoom } = useViewport()
  return (
    <>
      {peers
        .filter((p) => p.tab === 'plan' && p.canvas === canvasId && p.cursor)
        .map((p) => (
          <div
            key={p.clientId}
            className="peer-cursor"
            style={{ transform: `translate(${p.cursor!.x}px, ${p.cursor!.y}px) scale(${1 / zoom})` }}
          >
            <svg width="16" height="18" viewBox="0 0 16 18" aria-hidden>
              <path d="M1 1l5.2 15 2.3-6.2L15 7.6z" fill={p.user.color} stroke="#fff" strokeWidth="1.4" />
            </svg>
            <span style={{ background: p.user.color }}>{p.user.name}</span>
          </div>
        ))}
    </>
  )
}

function BoardInner({
  canvasId,
  focusTarget,
  onFocusConsumed,
}: {
  canvasId: string
  focusTarget?: FocusTarget | null
  onFocusConsumed?: (seq: number) => void
}) {
  const flow = useReactFlow<ItemNodeType>()
  const wrapper = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const dragging = useRef(new Set<string>())
  const followers = useRef(new Map<string, { section: string; dx: number; dy: number }>())
  const arrowFollowers = useRef(new Map<string, { section: string; from?: Point; to?: Point }>())
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const items = useCanvasItems(canvasId)
  const theme = useTheme()
  const [nodes, setNodes] = useState<ItemNodeType[]>(() => toNodes([], itemsOf(canvasId), new Set()))
  const [flowReady, setFlowReady] = useState(false)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [shape, setShape] = useState<Shape>('round')
  const [shapeMenu, setShapeMenu] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [arrowSel, setArrowSel] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const undoState = useUndoState()

  useEffect(() => {
    const openedAt = Date.now()
    const sync = () =>
      setNodes((prev) => toNodes(prev, itemsOf(canvasId), dragging.current, Date.now() - openedAt > BORN_AFTER_MS))
    const off = subscribeItems(sync)
    // 화면을 그린 직후와 구독 사이에 온 변경을 놓치지 않게 한 번 더 맞춘다.
    const timer = setTimeout(sync, 0)
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [canvasId])

  const rects = useMemo(() => new Map(nodes.map((n) => [n.id, rectOf(n)])), [nodes])
  const arrows = useMemo(() => items.filter((i) => i.type === 'arrow' && i.from && i.to), [items])
  const selectedIds = useMemo(() => nodes.filter((n) => n.selected).map((n) => n.id), [nodes])
  const selectedItems = useMemo(() => {
    const picked = new Set(arrowSel ? [...selectedIds, arrowSel] : selectedIds)
    return items.filter((i) => picked.has(i.id))
  }, [items, selectedIds, arrowSel])

  const select = useCallback((ids: string[]) => {
    const picked = new Set(ids)
    setNodes((ns) => ns.map((n) => (n.selected === picked.has(n.id) ? n : { ...n, selected: picked.has(n.id) })))
  }, [])

  // 명세 근거에서 넘어온 카드 위치로 카메라를 이동하고 잠시 강조한다.
  useEffect(() => {
    if (!flowReady || !focusTarget || focusTarget.canvasId !== canvasId || !focusTarget.itemId) return
    const targetId = focusTarget.itemId
    const seq = focusTarget.seq
    const raf = requestAnimationFrame(() => {
      const target = itemsOf(canvasId).find((i) => i.id === targetId)
      if (!target) {
        setNotice('근거로 연결된 카드가 캔버스에서 삭제되었습니다.')
        onFocusConsumed?.(seq)
        return
      }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      setTool('select')
      setArrowSel(null)
      setEditingId(null)
      select([target.id])
      setHighlightedId(target.id)
      clearTimeout(highlightTimer.current)
      highlightTimer.current = setTimeout(() => setHighlightedId(null), 2400)
      // 작은 카드와 큰 구역(section) 모두 화면 안에 알맞게 들어오도록 fitView로 맞춘다.
      void flow.fitView({
        nodes: [{ id: target.id }],
        padding: 0.45,
        minZoom: 0.35,
        maxZoom: 1.1,
        duration: reduced ? 0 : 420,
      })
      onFocusConsumed?.(seq)
    })
    return () => cancelAnimationFrame(raf)
  }, [flowReady, focusTarget, canvasId, flow, select, onFocusConsumed])

  useEffect(() => () => clearTimeout(highlightTimer.current), [])

  const renderedNodes = useMemo(
    () =>
      highlightedId
        ? nodes.map((n) =>
            n.id === highlightedId ? { ...n, className: [n.className, 'it-focus-pulse'].filter(Boolean).join(' ') } : n,
          )
        : nodes,
    [nodes, highlightedId],
  )

  const point = useCallback(
    (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
    [flow],
  )
  const viewCenter = useCallback((): Point => {
    const box = wrapper.current?.getBoundingClientRect()
    return box ? point({ clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }) : { x: 0, y: 0 }
  }, [point])

  /** 화살표를 붙일 수 있는 항목(구역 제외) 중 점 아래 맨 위의 것 */
  const hit = useCallback(
    (p: Point): string | null => {
      const order = new Map<string, number>()
      for (const n of flow.getNodes()) if (n.data.item.type !== 'section') order.set(n.id, n.data.item.z)
      return hitTest(p, new Map(flow.getNodes().map((n) => [n.id, rectOf(n)])), order)
    },
    [flow],
  )
  const endAt = useCallback(
    (p: Point): End => {
      const id = hit(p)
      return id ? { item: id } : { x: p.x, y: p.y }
    },
    [hit],
  )

  // ---------- 끌기 ----------
  const onNodesChange = useCallback((changes: NodeChange<ItemNodeType>[]) => {
    setNodes((ns) => applyNodeChanges(changes.filter((c) => c.type !== 'remove'), ns))
    if (changes.some((c) => c.type === 'select' && c.selected)) setArrowSel(null)
  }, [])

  const onNodeDragStart = useCallback(
    (_e: unknown, _node: ItemNodeType, dragged: ItemNodeType[]) => {
      beginGesture()
      const ids = new Set(dragged.map((n) => n.id))
      followers.current.clear()
      arrowFollowers.current.clear()
      // 구역을 끌면 그 안에 놓인 항목이 같이 움직인다.
      for (const section of dragged.filter((n) => n.data.item.type === 'section')) {
        const area = rectOf(section)
        for (const n of flow.getNodes()) {
          if (ids.has(n.id) || followers.current.has(n.id)) continue
          const r = rectOf(n)
          if (!contains(area, { x: r.x + r.w / 2, y: r.y + r.h / 2 })) continue
          followers.current.set(n.id, {
            section: section.id,
            dx: n.position.x - section.position.x,
            dy: n.position.y - section.position.y,
          })
        }
        // 빈 곳에 그은 화살표의 끝도 구역 안에 있으면 같이 움직인다.
        for (const arrow of itemsOf(canvasId)) {
          if (arrow.type !== 'arrow' || !arrow.from || !arrow.to || arrowFollowers.current.has(arrow.id)) continue
          const offset = (end: End) =>
            'x' in end && contains(area, end)
              ? { x: end.x - section.position.x, y: end.y - section.position.y }
              : undefined
          const from = offset(arrow.from)
          const to = offset(arrow.to)
          if (from || to) arrowFollowers.current.set(arrow.id, { section: section.id, from, to })
        }
      }
      dragging.current = new Set([...ids, ...followers.current.keys()])
    },
    [flow, canvasId],
  )

  const onNodeDrag = useCallback((_e: unknown, _node: ItemNodeType, dragged: ItemNodeType[]) => {
    const at = new Map(dragged.map((n) => [n.id, n.position]))
    for (const n of dragged) live.patch(n.id, { x: n.position.x, y: n.position.y })
    if (followers.current.size > 0) {
      const moved = new Map<string, Point>()
      followers.current.forEach((f, id) => {
        const base = at.get(f.section)
        if (!base) return
        moved.set(id, { x: base.x + f.dx, y: base.y + f.dy })
        live.patch(id, moved.get(id)!)
      })
      setNodes((ns) => ns.map((n) => (moved.has(n.id) ? { ...n, position: moved.get(n.id)! } : n)))
    }
    arrowFollowers.current.forEach((f, id) => {
      const base = at.get(f.section)
      if (!base) return
      const fields: Partial<Item> = {}
      if (f.from) fields.from = { x: base.x + f.from.x, y: base.y + f.from.y }
      if (f.to) fields.to = { x: base.x + f.to.x, y: base.y + f.to.y }
      live.patch(id, fields)
    })
  }, [])

  const onNodeDragStop = useCallback(() => {
    live.flush()
    dragging.current = new Set()
    followers.current.clear()
    arrowFollowers.current.clear()
  }, [])

  // ---------- 만들기 ----------
  const create = useCallback(
    (fields: NewItem, edit = false) => {
      const id = addItem(fields)
      setArrowSel(fields.type === 'arrow' ? id : null)
      select(fields.type === 'arrow' ? [] : [id])
      setEditingId(edit ? id : null)
      setTool('select')
      return id
    },
    [select],
  )

  const addImages = useCallback(
    async (files: File[], at: Point) => {
      for (const [index, file] of files.entries()) {
        setNotice('사진을 올리는 중…')
        try {
          const up = await uploadImage(file)
          const w = Math.min(360, up.width)
          const h = (w * up.height) / up.width
          create({
            canvas: canvasId,
            type: 'image',
            x: at.x - w / 2 + index * 24,
            y: at.y - h / 2 + index * 24,
            w,
            h,
            image: up.fileId,
          })
          setNotice(null)
        } catch (err) {
          setNotice(err instanceof Error ? err.message : '사진을 올리지 못했습니다.')
        }
      }
    },
    [canvasId, create],
  )

  // 도구를 고른 동안에는 캔버스 위에 투명한 판을 깔아, 누른 자리에 항목을 만든다.
  const onDrawDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = point(e)
    setDraft(tool === 'arrow' ? { kind: 'arrow', from: endAt(p), a: p, b: p } : { kind: 'box', a: p, b: p })
  }
  const onDrawMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draft) setDraft({ ...draft, b: point(e) })
  }
  const onDrawUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draft) return
    const b = point(e)
    const { a } = draft
    setDraft(null)
    const base = { canvas: canvasId, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }
    const w = Math.abs(b.x - a.x)
    const h = Math.abs(b.y - a.y)
    const dragged = w > 8 || h > 8
    if (draft.kind === 'arrow') {
      if (!dragged) return
      create({ ...base, type: 'arrow', x: 0, y: 0, w: 0, h: 0, color: INKS[0], from: draft.from, to: endAt(b) })
    } else if (tool === 'text') {
      create({ ...base, type: 'text', y: a.y - 14, w: dragged ? Math.max(w, 80) : 240, h: 34, color: INKS[0], size: 18 }, true)
    } else if (tool === 'comment') {
      create(
        { ...base, x: a.x, y: a.y, type: 'comment', w: 260, h: 0, color: FILLS[0], author: getMe(), at: Date.now(), replies: [] },
        true,
      )
    } else if (tool === 'section') {
      create({ ...base, type: 'section', w: dragged ? w : 480, h: dragged ? h : 320, color: FILLS[6], text: '' }, true)
    } else if (tool === 'shape') {
      const size = dragged ? { w: Math.max(w, 24), h: Math.max(h, 24) } : { w: 160, h: 100 }
      create({ ...base, ...size, type: 'shape', shape, color: FILLS[0] })
    }
  }

  // ---------- 복사·붙여넣기·삭제 ----------
  const copy = useCallback((): Item[] => {
    const picked = new Set(flow.getNodes().filter((n) => n.selected).map((n) => n.id))
    const out = itemsOf(canvasId).filter((item) => {
      if (item.type !== 'arrow') return picked.has(item.id)
      if (item.id === arrowSel) return true
      // 양 끝이 모두 고른 항목에 붙은 화살표는 같이 복사한다.
      return [item.from, item.to].every((end) => end && 'item' in end && picked.has(end.item))
    })
    return out
  }, [flow, canvasId, arrowSel])

  const paste = useCallback(
    (source: Item[]) => {
      if (source.length === 0) return
      pasteCount += 1
      const shift = 28 * pasteCount
      const ids = new Map(source.map((item) => [item.id, newId()]))
      const move = (end: End | undefined): End | undefined => {
        if (!end) return end
        if ('item' in end) {
          // 같이 복사하지 않은 항목에 붙어 있던 끝은 그 자리의 좌표로 바꾼다.
          const copied = ids.get(end.item)
          if (copied) return { item: copied }
          const rect = rects.get(end.item)
          return rect ? { x: rect.x + rect.w / 2 + shift, y: rect.y + rect.h / 2 + shift } : undefined
        }
        return { x: end.x + shift, y: end.y + shift }
      }
      const list = source
        .map((item) => ({ ...item, id: ids.get(item.id)!, canvas: canvasId, x: item.x + shift, y: item.y + shift, from: move(item.from), to: move(item.to) }))
        .filter((item) => item.type !== 'arrow' || (item.from && item.to))
        .sort((a, b) => a.z - b.z)
      const made = addItems(list)
      select(made.filter((id) => list.find((item) => item.id === id)?.type !== 'arrow'))
      setArrowSel(null)
    },
    [canvasId, rects, select],
  )

  const removeSelected = useCallback(() => {
    const ids = flow.getNodes().filter((n) => n.selected).map((n) => n.id)
    removeItems(arrowSel ? [...ids, arrowSel] : ids)
    setArrowSel(null)
  }, [flow, arrowSel])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (e.key === 'Delete' || e.key === 'Backspace') {
        removeSelected()
      } else if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redoOnce()
        else undoOnce()
      } else if (mod && key === 'y') {
        e.preventDefault()
        redoOnce()
      } else if (mod && key === 'c') {
        const copied = copy()
        if (copied.length > 0) {
          clipboard = copied
          pasteCount = 0
        }
      } else if (mod && key === 'd') {
        e.preventDefault()
        pasteCount = 0
        paste(copy())
      } else if (mod && key === 'a') {
        e.preventDefault()
        select(flow.getNodes().map((n) => n.id))
      } else if (e.key === 'Escape') {
        setTool('select')
        setShapeMenu(false)
        setDraft(null)
        setArrowSel(null)
        select([])
      }
    }
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target)) return
      const images = imagesFrom(e.clipboardData)
      if (images.length > 0) {
        e.preventDefault()
        void addImages(images, viewCenter())
      } else if (clipboard.length > 0) {
        e.preventDefault()
        paste(clipboard)
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [flow, copy, paste, removeSelected, select, addImages, viewCenter])

  // ---------- 화살표 고치기 ----------
  const dragArrowEnd = (e: ReactPointerEvent, arrow: Item, which: 'from' | 'to') => {
    e.stopPropagation()
    beginGesture()
    const move = (ev: PointerEvent) => live.patch(arrow.id, { [which]: endAt(point(ev)) })
    const up = () => {
      window.removeEventListener('pointermove', move)
      live.flush()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
  }
  const pressArrow = (e: ReactPointerEvent, arrow: Item) => {
    e.stopPropagation()
    select([])
    setArrowSel(arrow.id)
    // 양 끝이 모두 빈 곳에 있는 화살표는 통째로 끌어 옮길 수 있다.
    const { from, to } = arrow
    if (!from || !to || 'item' in from || 'item' in to) return
    beginGesture()
    const start = point(e)
    const move = (ev: PointerEvent) => {
      const p = point(ev)
      const dx = p.x - start.x
      const dy = p.y - start.y
      live.patch(arrow.id, { from: { x: from.x + dx, y: from.y + dy }, to: { x: to.x + dx, y: to.y + dy } })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      live.flush()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
  }

  const rememberView = useCallback(
    (viewport?: Viewport) => {
      if (viewport) viewports.set(canvasId, viewport)
      setViewCenter(canvasId, viewCenter())
    },
    [canvasId, viewCenter],
  )

  const context = useMemo(() => ({ editingId, setEditingId }), [editingId])
  const pickTool = (next: Tool) => {
    setTool(next)
    setShapeMenu(false)
    setEditingId(null)
  }
  const paints = selectedItems.every((i) => i.type === 'text' || i.type === 'arrow') ? INKS : FILLS
  const onlyShapes = selectedItems.length > 0 && selectedItems.every((i) => i.type === 'shape')
  const onlyText = selectedItems.length > 0 && selectedItems.every((i) => i.type === 'text')
  const hasPaint = selectedItems.some((i) => i.type !== 'image')
  const draftArrow = draft?.kind === 'arrow' ? resolveArrow(draft.from, { x: draft.b.x, y: draft.b.y }, rects) : null

  return (
    <BoardContext.Provider value={context}>
      <div
        className="board"
        ref={wrapper}
        data-tool={tool}
        onPointerMove={(e) => setCursor(point(e))}
        onPointerLeave={() => setCursor(null)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const images = imagesFrom(e.dataTransfer)
          if (images.length === 0) return
          e.preventDefault()
          void addImages(images, point(e))
        }}
      >
        <ReactFlow
          nodes={renderedNodes}
          edges={NO_EDGES}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onPaneClick={() => {
            setArrowSel(null)
            setEditingId(null)
          }}
          onInit={() => {
            setFlowReady(true)
            rememberView()
          }}
          onMoveEnd={(_e, viewport) => rememberView(viewport)}
          defaultViewport={viewports.get(canvasId) ?? { x: 60, y: 80, zoom: 1 }}
          minZoom={0.2}
          maxZoom={2.5}
          deleteKeyCode={null}
          elevateNodesOnSelect={false}
          nodesConnectable={false}
          zoomOnDoubleClick={false}
          nodeDragThreshold={2}
          colorMode={theme}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} color="var(--dots)" />
          <Controls showInteractive={false} position="bottom-left" />
          <ViewportPortal>
            <svg className="arrows">
              {arrows.map((arrow) => {
                const ends = resolveArrow(arrow.from!, arrow.to!, rects)
                if (!ends) return null
                const [a, b] = ends
                const color = shownInk(arrow.color)
                const chosen = arrow.id === arrowSel
                return (
                  <g key={arrow.id} data-selected={chosen || undefined}>
                    <line className="arrow-hit" x1={a.x} y1={a.y} x2={b.x} y2={b.y} onPointerDown={(e) => pressArrow(e, arrow)} />
                    {chosen && <line className="arrow-glow" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />}
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} style={{ stroke: color }} strokeWidth={2} strokeLinecap="round" />
                    <polygon points={arrowHead(a, b)} style={{ fill: color }} />
                    {chosen && (
                      <>
                        <circle className="arrow-end" cx={a.x} cy={a.y} r={6} onPointerDown={(e) => dragArrowEnd(e, arrow, 'from')} />
                        <circle className="arrow-end" cx={b.x} cy={b.y} r={6} onPointerDown={(e) => dragArrowEnd(e, arrow, 'to')} />
                      </>
                    )}
                  </g>
                )
              })}
              {draftArrow && (
                <g>
                  <line x1={draftArrow[0].x} y1={draftArrow[0].y} x2={draftArrow[1].x} y2={draftArrow[1].y} style={{ stroke: shownInk(undefined) }} strokeWidth={2} strokeDasharray="6 5" />
                  <polygon points={arrowHead(draftArrow[0], draftArrow[1])} style={{ fill: shownInk(undefined) }} />
                </g>
              )}
            </svg>
            {draft?.kind === 'box' && (tool === 'shape' || tool === 'section') && (
              <div
                className="draft-box"
                style={{
                  left: Math.min(draft.a.x, draft.b.x),
                  top: Math.min(draft.a.y, draft.b.y),
                  width: Math.abs(draft.b.x - draft.a.x),
                  height: Math.abs(draft.b.y - draft.a.y),
                }}
              />
            )}
            {tool === 'select' && <SelectionHandles nodes={nodes} editingId={editingId} />}
            <PeerCursors canvasId={canvasId} />
          </ViewportPortal>
        </ReactFlow>

        {tool !== 'select' && (
          <div className="draw-layer" onPointerDown={onDrawDown} onPointerMove={onDrawMove} onPointerUp={onDrawUp} />
        )}

        <div className="toolbar" role="toolbar" aria-label="캔버스 도구">
          <button aria-pressed={tool === 'select'} title="선택 (Esc)" onClick={() => pickTool('select')}>
            <MousePointer2 />
            <span>선택</span>
          </button>
          <button aria-pressed={tool === 'text'} title="텍스트: 누른 자리에 글을 씁니다" onClick={() => pickTool('text')}>
            <Type />
            <span>텍스트</span>
          </button>
          <div className="tool-with-menu">
            <button
              aria-pressed={tool === 'shape'}
              title="도형: 누르거나 끌어서 그립니다"
              onClick={() => {
                setTool('shape')
                setShapeMenu(!shapeMenu || tool !== 'shape')
              }}
            >
              {(() => {
                const Icon = SHAPES.find((s) => s.kind === shape)!.icon
                return <Icon />
              })()}
              <span>도형</span>
            </button>
            {shapeMenu && (
              <div className="tool-menu">
                {SHAPES.map(({ kind, label, icon: Icon }) => (
                  <button
                    key={kind}
                    aria-pressed={shape === kind}
                    title={label}
                    onClick={() => {
                      setShape(kind)
                      setShapeMenu(false)
                      setTool('shape')
                    }}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
            )}
          </div>
          <button title="사진 올리기 (붙여넣기·끌어다 놓기도 됩니다)" onClick={() => fileInput.current?.click()}>
            <ImageIcon />
            <span>사진</span>
          </button>
          <button aria-pressed={tool === 'comment'} title="코멘트: 누른 자리에 남깁니다" onClick={() => pickTool('comment')}>
            <MessageSquare />
            <span>코멘트</span>
          </button>
          <button aria-pressed={tool === 'section'} title="구역: 끌어서 틀을 만듭니다. 안의 항목이 같이 움직입니다" onClick={() => pickTool('section')}>
            <Frame />
            <span>구역</span>
          </button>
          <button aria-pressed={tool === 'arrow'} title="화살표: 끌어서 긋습니다. 항목에 붙이면 따라옵니다" onClick={() => pickTool('arrow')}>
            <ArrowUpRight />
            <span>화살표</span>
          </button>
          <i className="tool-gap" />
          <button className="icon" title={`되돌리기 (${shortcut('Z')})`} aria-label="되돌리기" disabled={!undoState.canUndo} onClick={undoOnce}>
            <Undo2 />
          </button>
          <button className="icon" title={`다시 하기 (${shortcut('Shift+Z')})`} aria-label="다시 하기" disabled={!undoState.canRedo} onClick={redoOnce}>
            <Redo2 />
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length > 0) void addImages(files, viewCenter())
            }}
          />
        </div>

        {selectedItems.length > 0 && tool === 'select' && (
          <div className="context-bar" role="toolbar" aria-label="고른 항목">
            {hasPaint &&
              paints.map((color) => (
                <button
                  key={color}
                  className="swatch"
                  title="색"
                  aria-label={`색 ${color}`}
                  style={{ background: paints === INKS ? shownInk(color) : color }}
                  onClick={() => {
                    beginGesture()
                    selectedItems.forEach((i) => i.type !== 'image' && patchItem(i.id, { color }))
                  }}
                />
              ))}
            {onlyShapes &&
              SHAPES.map(({ kind, label, icon: Icon }) => (
                <button key={kind} className="icon" title={label} aria-label={label} onClick={() => selectedItems.forEach((i) => patchItem(i.id, { shape: kind }))}>
                  <Icon />
                </button>
              ))}
            {onlyText &&
              [14, 18, 26, 40].map((size, index) => (
                <button
                  key={size}
                  className="icon"
                  title={`글자 크기 ${size}`}
                  aria-pressed={selectedItems.every((i) => (i.size ?? 18) === size)}
                  onClick={() => selectedItems.forEach((i) => patchItem(i.id, { size }))}
                >
                  <b style={{ fontSize: 11 + index * 2 }}>가</b>
                </button>
              ))}
            <i className="tool-gap" />
            <button className="icon" title="맨 앞으로" aria-label="맨 앞으로" onClick={() => reorder(selectedItems.map((i) => i.id), 'front')}>
              <BringToFront />
            </button>
            <button className="icon" title="맨 뒤로" aria-label="맨 뒤로" onClick={() => reorder(selectedItems.map((i) => i.id), 'back')}>
              <SendToBack />
            </button>
            <button
              className="icon"
              title={`복제 (${shortcut('D')})`}
              aria-label="복제"
              onClick={() => {
                pasteCount = 0
                paste(copy())
              }}
            >
              <Copy />
            </button>
            <button className="icon danger" title="삭제 (Delete)" aria-label="삭제" onClick={removeSelected}>
              <Trash2 />
            </button>
          </div>
        )}

        {notice && (
          <p className="board-notice" role="status" onClick={() => setNotice(null)}>
            {notice}
          </p>
        )}
        {items.length === 0 && tool === 'select' && (
          <div className="board-empty">
            <h3>어떤 판부터 짜 볼까요?</h3>
            <p>하나를 고른 뒤 빈 곳을 누르면 바로 시작돼요.</p>
            {/* 누르면 그 도구가 골라진다. 도구가 바뀌면 이 안내는 사라진다 */}
            <ul>
              <li>
                <button type="button" onClick={() => pickTool('section')}>
                  <Frame aria-hidden /> 구역으로 큰 틀 나누기
                </button>
              </li>
              <li>
                <button type="button" onClick={() => pickTool('shape')}>
                  <Square aria-hidden /> 도형에 아이디어 적기
                </button>
              </li>
              <li>
                <button type="button" onClick={() => pickTool('comment')}>
                  <MessageSquare aria-hidden /> 코멘트 남기기
                </button>
              </li>
            </ul>
            <small>사진은 끌어다 놓거나 붙여 넣어도 돼요.</small>
          </div>
        )}
      </div>
    </BoardContext.Provider>
  )
}

export function Board({
  canvasId,
  focusTarget,
  onFocusConsumed,
}: {
  canvasId: string
  focusTarget?: FocusTarget | null
  onFocusConsumed?: (seq: number) => void
}) {
  return (
    <ReactFlowProvider>
      <BoardInner canvasId={canvasId} focusTarget={focusTarget} onFocusConsumed={onFocusConsumed} />
    </ReactFlowProvider>
  )
}
