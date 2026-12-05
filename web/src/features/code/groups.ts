import { useSyncExternalStore } from 'react'
import * as Y from 'yjs'
import { QUIET, doc, isSynced, newId, transact } from '../../shared/sync'
import type { TreeIndex } from './tree'

/**
 * 코드의 의미 묶음. Studio 트리의 폴더 몇 개를 "전투", "상점"처럼 뜻으로 모은 것이다.
 *
 * `v2.groups`: 묶음 ID → { name, summary, color, order, source, folders, canvases }
 *   - folders : 폴더 경로 → { sig, was? }   (sig는 그 폴더의 내용 지문)
 *   - canvases: 캔버스 ID → true
 *
 * 캔버스 연결은 폴더가 아니라 묶음에 붙는다. 폴더 이름이 바뀌어도 묶음의 이름·설명·캔버스 연결은 그대로다.
 */

export interface GroupFolder {
  path: string
  sig: string
  /** 자동으로 따라간 경우, 전에 불리던 이름 */
  was?: string
}

export interface Group {
  id: string
  name: string
  summary: string
  color: string
  order: number
  source: 'human' | 'ai'
  folders: GroupFolder[]
  canvases: string[]
}

export const GROUP_COLORS = ['#d9482b', '#2e7d5b', '#2f6fb7', '#7a4fc0', '#b7791f', '#c2417a', '#0f8a8a', '#6b7280']

const groups = doc.getMap<Y.Map<unknown>>('v2.groups')
// 묶음을 마지막으로 맞춘 트리. { sync_id, at(받은 시각) }
const meta = doc.getMap<{ sync_id: string; at: string }>('v2.groupsMeta')

function read(id: string, map: Y.Map<unknown>): Group {
  const folders = map.get('folders') as Y.Map<{ sig: string; was?: string }> | undefined
  const canvases = map.get('canvases') as Y.Map<boolean> | undefined
  return {
    id,
    name: String(map.get('name') ?? ''),
    summary: String(map.get('summary') ?? ''),
    color: String(map.get('color') ?? GROUP_COLORS[0]),
    order: Number(map.get('order')) || 0,
    source: map.get('source') === 'ai' ? 'ai' : 'human',
    folders: folders ? [...folders.entries()].map(([path, v]) => ({ path, sig: v.sig, was: v.was })) : [],
    canvases: canvases ? [...canvases.keys()] : [],
  }
}

const readAll = (): Group[] => [...groups.entries()].map(([id, map]) => read(id, map)).sort((a, b) => a.order - b.order)
let list: Group[] = readAll()
const listeners = new Set<() => void>()
groups.observeDeep(() => {
  list = readAll()
  listeners.forEach((l) => l())
})

export const useGroups = (): Group[] =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => list,
  )
export const getGroups = (): Group[] => list

export interface NewGroup {
  name: string
  summary?: string
  source?: 'human' | 'ai'
  folders?: { path: string; sig: string }[]
}

export function addGroups(newOnes: NewGroup[]): string[] {
  const ids: string[] = []
  transact(() => {
    let order = list.reduce((max, g) => Math.max(max, g.order), -1) + 1
    for (const g of newOnes) {
      const id = newId()
      const map = new Y.Map<unknown>()
      map.set('name', g.name.slice(0, 60))
      map.set('summary', (g.summary ?? '').slice(0, 300))
      map.set('color', GROUP_COLORS[order % GROUP_COLORS.length])
      map.set('order', order++)
      map.set('source', g.source ?? 'human')
      const folders = new Y.Map<{ sig: string }>()
      for (const f of g.folders ?? []) folders.set(f.path, { sig: f.sig })
      map.set('folders', folders)
      map.set('canvases', new Y.Map<boolean>())
      groups.set(id, map)
      ids.push(id)
    }
    // 폴더는 한 묶음에만 들어간다. 새 묶음에 넣은 폴더는 옛 묶음에서 뺀다.
    const taken = new Set(newOnes.flatMap((g) => (g.folders ?? []).map((f) => f.path)))
    groups.forEach((map, id) => {
      if (ids.includes(id)) return
      const folders = map.get('folders') as Y.Map<unknown> | undefined
      folders?.forEach((_, path) => {
        if (taken.has(path)) folders.delete(path)
      })
    })
  }, QUIET)
  return ids
}

export function patchGroup(id: string, fields: Partial<Pick<Group, 'name' | 'summary' | 'color'>>): void {
  const map = groups.get(id)
  if (!map) return
  transact(() => {
    for (const [key, value] of Object.entries(fields)) {
      if (map.get(key) !== value) map.set(key, value)
    }
  }, QUIET)
}

export function deleteGroup(id: string): void {
  transact(() => groups.delete(id), QUIET)
}

const foldersOf = (id: string) => groups.get(id)?.get('folders') as Y.Map<{ sig: string; was?: string }> | undefined
const canvasesOf = (id: string) => groups.get(id)?.get('canvases') as Y.Map<boolean> | undefined

/** 폴더를 묶음에 넣는다. 다른 묶음에 있었으면 거기서는 뺀다. */
export function addFolder(id: string, path: string, sig: string): void {
  transact(() => {
    groups.forEach((_, other) => {
      if (other !== id) foldersOf(other)?.delete(path)
    })
    foldersOf(id)?.set(path, { sig })
  }, QUIET)
}

export function removeFolder(id: string, path: string): void {
  transact(() => foldersOf(id)?.delete(path), QUIET)
}

export function linkCanvas(id: string, canvas: string, linked: boolean): void {
  transact(() => {
    if (linked) canvasesOf(id)?.set(canvas, true)
    else canvasesOf(id)?.delete(canvas)
  }, QUIET)
}

/** 캔버스를 지울 때 묶음의 연결도 지운다. 이미 열린 transact 안에서 부른다. */
export function unlinkCanvasEverywhere(canvas: string): void {
  groups.forEach((_, id) => canvasesOf(id)?.delete(canvas))
}

/**
 * 새 트리가 오면 묶음의 폴더를 맞춘다.
 * - 경로가 그대로 있으면: 내용 지문을 최신으로 바꿔 둔다(다음에 이름이 바뀌어도 찾을 수 있게).
 * - 경로가 사라졌는데 지문이 같은 폴더가 딱 하나 있으면: 이름이 바뀌거나 옮겨진 것으로 보고 따라간다.
 * - 그 밖에는 그대로 둔다. 화면에 "찾을 수 없음"으로 나온다.
 * 여러 사람이 동시에 실행해도 같은 값을 쓰므로 결과는 하나다.
 * 아직 옛 트리를 보고 있는 화면은 아무것도 쓰지 않는다(새 트리를 본 화면과 서로 덮어쓰지 않게).
 */
export function followTree(tree: TreeIndex, sync: { sync_id: string; received_at: string }): void {
  if (!isSynced() || tree.nodes.length === 0) return
  const aligned = meta.get('tree')
  if (aligned && aligned.at > sync.received_at) return
  const taken = new Set(list.flatMap((g) => g.folders.map((f) => f.path)))
  const moves: { group: string; from: string; to: string; sig: string; was: string }[] = []
  const refresh: { group: string; path: string; sig: string; was?: string }[] = []

  for (const group of list) {
    for (const folder of group.folders) {
      const index = tree.byPath.get(folder.path)
      if (index !== undefined) {
        if (tree.sigs[index] !== folder.sig) {
          refresh.push({ group: group.id, path: folder.path, sig: tree.sigs[index], was: folder.was })
        }
        continue
      }
      const matches = tree.bySig.get(folder.sig) ?? []
      const target = matches.length === 1 ? matches[0] : undefined
      // 속이 빈 폴더끼리는 지문이 같아서 구분할 수 없다. 안에 뭔가 있거나 스크립트일 때만 따라간다.
      if (target === undefined || !tree.distinct[target]) continue
      const to = tree.paths[target]
      if (taken.has(to)) continue
      taken.add(to)
      moves.push({ group: group.id, from: folder.path, to, sig: folder.sig, was: nameOf(folder.path) })
    }
  }
  if (moves.length === 0 && refresh.length === 0 && aligned?.sync_id === sync.sync_id) return
  transact(() => {
    meta.set('tree', { sync_id: sync.sync_id, at: sync.received_at })
    for (const r of refresh) foldersOf(r.group)?.set(r.path, r.was ? { sig: r.sig, was: r.was } : { sig: r.sig })
    for (const m of moves) {
      const folders = foldersOf(m.group)
      folders?.delete(m.from)
      folders?.set(m.to, { sig: m.sig, was: m.was })
    }
  }, QUIET)
}

// ---------- 경로 ----------
// 경로는 서비스부터 그 폴더까지의 이름을 이어 붙인 것이다. 같은 이름의 형제는 몇 번째인지로 구분한다.
const SEP = '\u0001'
const NTH = '\u0002'

export function segment(name: string, nth: number): string {
  return nth > 0 ? `${name}${NTH}${nth}` : name
}
export const joinPath = (parent: string, seg: string): string => (parent ? `${parent}${SEP}${seg}` : seg)
export const namesOf = (path: string): string[] => path.split(SEP).map((s) => s.split(NTH)[0])
export const nameOf = (path: string): string => namesOf(path).at(-1) ?? ''
export const parentPathOf = (path: string): string => path.split(SEP).slice(0, -1).join(SEP)
