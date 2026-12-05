import { useMemo, useSyncExternalStore } from 'react'
import * as Y from 'yjs'
import { LOCAL, QUIET, doc, makeQueue, newId, transact, whenSynced } from '../../shared/sync'
import type { Person } from '../../shared/me'

/**
 * 기획방의 캔버스와 항목.
 *
 * - `v2.canvases`: 캔버스 ID → { id, name, order, created_at }
 * - `v2.items`   : 항목 ID → 항목의 칸들(위치·크기·글·색 …)을 담은 작은 지도
 *
 * 항목은 칸마다 따로 저장한다. 옮기면 x·y만, 글을 고치면 text만 간다.
 * 한 사람이 옮기는 동안 다른 사람이 글을 고쳐도 서로 지우지 않는다.
 */

export type ItemType = 'text' | 'shape' | 'image' | 'comment' | 'section' | 'arrow'
export type Shape = 'rect' | 'round' | 'ellipse' | 'diamond'
/** 화살표의 끝. 항목에 붙였으면 그 항목을, 빈 곳이면 좌표를 기억한다. */
export type End = { item: string } | { x: number; y: number }

export interface Reply {
  id: string
  author: Person
  text: string
  at: number
}

export interface Item {
  id: string
  canvas: string
  type: ItemType
  x: number
  y: number
  w: number
  h: number
  rot: number
  z: number
  color: string
  text: string
  shape?: Shape
  /** 글자 크기(px). 텍스트 항목만 쓴다. */
  size?: number
  /** 서버에 올린 사진의 file_id */
  image?: string
  author?: Person
  at?: number
  replies?: Reply[]
  resolved?: boolean
  from?: End
  to?: End
}

export interface Canvas {
  id: string
  name: string
  order: number
  created_at: number
}

const canvases = doc.getMap<Canvas>('v2.canvases')
const items = doc.getMap<Y.Map<unknown>>('v2.items')

// ---------- 읽기 ----------
function read(id: string, map: Y.Map<unknown>): Item {
  const raw = map.toJSON() as Partial<Item>
  return {
    id,
    canvas: String(raw.canvas ?? ''),
    type: (raw.type ?? 'text') as ItemType,
    x: Number(raw.x) || 0,
    y: Number(raw.y) || 0,
    w: Number(raw.w) || 0,
    h: Number(raw.h) || 0,
    rot: Number(raw.rot) || 0,
    z: Number(raw.z) || 0,
    color: String(raw.color ?? ''),
    text: String(raw.text ?? ''),
    shape: raw.shape,
    size: raw.size,
    image: raw.image,
    author: raw.author,
    at: raw.at,
    replies: raw.replies,
    resolved: raw.resolved === true,
    from: raw.from,
    to: raw.to,
  }
}

// 바뀐 항목만 새 객체로 바꾼다. 바뀌지 않은 항목은 같은 객체라서 화면이 다시 그리지 않는다.
const cache = new Map<string, Item>()
// 이미 받아 둔 내용이 있으면 그것부터 읽는다.
items.forEach((map, id) => cache.set(id, read(id, map)))
let itemList: Item[] = [...cache.values()]
const itemListeners = new Set<() => void>()

items.observeDeep((events) => {
  for (const event of events) {
    if (event.target === items) {
      for (const [id, change] of event.changes.keys) {
        const map = items.get(id)
        if (change.action === 'delete' || !map) cache.delete(id)
        else cache.set(id, read(id, map))
      }
    } else {
      const id = String(event.path[0])
      const map = items.get(id)
      if (map) cache.set(id, read(id, map))
    }
  }
  itemList = [...cache.values()]
  itemListeners.forEach((l) => l())
})

export function subscribeItems(listener: () => void): () => void {
  itemListeners.add(listener)
  return () => {
    itemListeners.delete(listener)
  }
}
export const allItems = (): Item[] => itemList
export const itemsOf = (canvas: string): Item[] => itemList.filter((i) => i.canvas === canvas)
export const getItem = (id: string): Item | undefined => cache.get(id)

export function useCanvasItems(canvas: string): Item[] {
  const all = useSyncExternalStore(subscribeItems, allItems)
  return useMemo(() => all.filter((i) => i.canvas === canvas), [all, canvas])
}

const sortedCanvases = (): Canvas[] =>
  [...canvases.values()].sort((a, b) => a.order - b.order || a.created_at - b.created_at)
let canvasList: Canvas[] = sortedCanvases()
const canvasListeners = new Set<() => void>()
canvases.observe(() => {
  canvasList = sortedCanvases()
  canvasListeners.forEach((l) => l())
})

export const useCanvases = (): Canvas[] =>
  useSyncExternalStore(
    (l) => {
      canvasListeners.add(l)
      return () => {
        canvasListeners.delete(l)
      }
    },
    () => canvasList,
  )
export const getCanvases = (): Canvas[] => canvasList

// 아무 캔버스도 없으면 하나 만든다. 두 사람이 동시에 열어도 같은 ID라 하나만 생긴다.
whenSynced(() => {
  if (canvases.size === 0) {
    transact(() => canvases.set('first', { id: 'first', name: '첫 캔버스', order: 0, created_at: Date.now() }), QUIET)
  }
})

// ---------- 캔버스 ----------
export function addCanvas(name: string): string {
  const id = newId()
  const order = canvasList.reduce((max, c) => Math.max(max, c.order), -1) + 1
  transact(() => canvases.set(id, { id, name, order, created_at: Date.now() }), QUIET)
  return id
}

export function renameCanvas(id: string, name: string): void {
  const current = canvases.get(id)
  const trimmed = name.trim().slice(0, 40)
  if (current && trimmed && trimmed !== current.name) {
    transact(() => canvases.set(id, { ...current, name: trimmed }), QUIET)
  }
}

/** 캔버스를 위(-1)나 아래(+1)로 한 칸 옮긴다. */
export function moveCanvas(id: string, direction: -1 | 1): void {
  const index = canvasList.findIndex((c) => c.id === id)
  const other = canvasList[index + direction]
  if (index < 0 || !other) return
  transact(() => {
    canvasList.forEach((c, i) => {
      const order = c.id === id ? i + direction : c.id === other.id ? index : i
      if (c.order !== order) canvases.set(c.id, { ...c, order })
    })
  }, QUIET)
}

/** 캔버스와 그 안의 항목을 지운다. 채팅과 묶음 연결은 부르는 쪽에서 같이 지운다. 되돌릴 수 없다. */
export function deleteCanvas(id: string, alsoDelete: () => void): void {
  transact(() => {
    for (const item of itemsOf(id)) items.delete(item.id)
    canvases.delete(id)
    alsoDelete()
  }, QUIET)
}

// ---------- 항목 ----------
export type NewItem = Partial<Item> & Pick<Item, 'canvas' | 'type' | 'x' | 'y'>

function write(map: Y.Map<unknown>, fields: Partial<Item>) {
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'id') continue
    if (value === undefined) map.delete(key)
    else if (map.get(key) !== value) map.set(key, value)
  }
}

export function topZ(canvas: string): number {
  return itemsOf(canvas).reduce((max, i) => Math.max(max, i.z), 0) + 1
}
function bottomZ(canvas: string): number {
  return itemsOf(canvas).reduce((min, i) => Math.min(min, i.z), 0) - 1
}

/** 항목을 여러 개 한 번에 만든다. 한 번의 되돌리기로 모두 사라진다. */
export function addItems(list: NewItem[]): string[] {
  undo.stopCapturing()
  const ids: string[] = []
  transact(() => {
    let z = list.length > 0 ? topZ(list[0].canvas) : 0
    for (const fields of list) {
      const id = fields.id ?? newId()
      const map = new Y.Map<unknown>()
      write(map, { w: 160, h: 100, rot: 0, color: '', text: '', ...fields, z: z++ })
      items.set(id, map)
      ids.push(id)
    }
  })
  undo.stopCapturing()
  return ids
}
export const addItem = (fields: NewItem): string => addItems([fields])[0]

/** 한 번의 동작(색 바꾸기, 해결 표시 등). 앞뒤 동작과 따로 되돌려진다. */
export function patchItem(id: string, fields: Partial<Item>): void {
  const map = items.get(id)
  if (!map) return
  undo.stopCapturing()
  transact(() => write(map, fields))
  undo.stopCapturing()
}

function applyBatch(batch: Map<string, Partial<Item>>) {
  transact(() => {
    for (const [id, fields] of batch) {
      const map = items.get(id)
      if (map) write(map, fields)
    }
  })
}
/** 끌기·크기 조절·회전: 약 30ms 간격으로 보낸다. */
export const live = makeQueue<Item>(30, applyBatch)
/** 글자 입력: 약 0.3초 간격으로 보낸다. 칸을 벗어나지 않아도 다른 사람에게 보인다. */
export const typing = makeQueue<Item>(300, applyBatch)

/** 항목을 지운다. 지운 항목에 붙어 있던 화살표도 같이 지운다. */
export function removeItems(ids: string[]): void {
  if (ids.length === 0) return
  const gone = new Set(ids)
  for (const item of itemList) {
    if (item.type !== 'arrow') continue
    const ends = [item.from, item.to]
    if (ends.some((end) => end && 'item' in end && gone.has(end.item))) gone.add(item.id)
  }
  live.flush()
  typing.flush()
  undo.stopCapturing()
  transact(() => gone.forEach((id) => items.delete(id)))
  undo.stopCapturing()
}

export function reorder(ids: string[], where: 'front' | 'back'): void {
  const first = getItem(ids[0])
  if (!first) return
  undo.stopCapturing()
  transact(() => {
    let z = where === 'front' ? topZ(first.canvas) : bottomZ(first.canvas) - ids.length
    for (const id of ids) items.get(id)?.set('z', z++)
  })
}

export function addReply(id: string, author: Person, text: string): void {
  const item = getItem(id)
  if (!item || !text.trim()) return
  const reply: Reply = { id: newId(), author, text: text.trim(), at: Date.now() }
  patchItem(id, { replies: [...(item.replies ?? []), reply] })
}

// ---------- 되돌리기 ----------
// 내가 한 것만 되돌린다. 다른 사람이 한 변경은 건드리지 않는다.
const undo = new Y.UndoManager(items, { trackedOrigins: new Set([LOCAL]), captureTimeout: 600 })
let undoState = { canUndo: false, canRedo: false }
const undoListeners = new Set<() => void>()
const refreshUndo = () => {
  undoState = { canUndo: undo.undoStack.length > 0, canRedo: undo.redoStack.length > 0 }
  undoListeners.forEach((l) => l())
}
undo.on('stack-item-added', refreshUndo)
undo.on('stack-item-popped', refreshUndo)
undo.on('stack-cleared', refreshUndo)

export const useUndoState = () =>
  useSyncExternalStore(
    (l) => {
      undoListeners.add(l)
      return () => {
        undoListeners.delete(l)
      }
    },
    () => undoState,
  )

function settle() {
  live.flush()
  typing.flush()
}
export function undoOnce(): void {
  settle()
  undo.undo()
}
export function redoOnce(): void {
  settle()
  undo.redo()
}
/** 새 동작의 시작. 앞의 동작과 한 덩어리로 되돌려지지 않게 끊는다. */
export function beginGesture(): void {
  settle()
  undo.stopCapturing()
}

// ---------- 보고 있는 자리 ----------
// 채팅에서 "캔버스로 올리기"를 누르면 그 캔버스에서 마지막으로 보던 화면 가운데에 놓는다.
const centers = new Map<string, { x: number; y: number }>()
export const setViewCenter = (canvas: string, point: { x: number; y: number }) => centers.set(canvas, point)
export function dropPoint(canvas: string): { x: number; y: number } {
  const center = centers.get(canvas) ?? { x: 200, y: 160 }
  // 여러 개를 올려도 겹치지 않게 조금씩 비킨다.
  const shift = (itemsOf(canvas).length % 6) * 18
  return { x: center.x - 130 + shift, y: center.y - 60 + shift }
}

// ---------- 색 ----------
/** 도형·구역·코멘트의 바탕색 */
export const FILLS = ['#fff3bf', '#ffd8c9', '#d5edd9', '#d2e4f8', '#e5dbf6', '#ffffff', '#e9e5dc']
/** 글자·화살표의 색 */
export const INKS = ['#25221e', '#d9482b', '#2e7d5b', '#2f6fb7', '#7a4fc0', '#948c7f']

/**
 * 저장된 글자·화살표 색을 화면에 칠할 색으로 바꾼다.
 * 정해 둔 색은 테마마다 값이 다른 CSS 변수(--ink-N)로 바꿔, 어두운 바탕에서도 읽히게 한다. 저장된 값은 건드리지 않는다.
 */
export function shownInk(color: string | undefined): string {
  const index = color ? INKS.indexOf(color) : 0
  return index >= 0 ? `var(--ink-${index})` : color!
}
