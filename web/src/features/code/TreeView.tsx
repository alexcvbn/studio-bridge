import { useEffect, useMemo, useState } from 'react'
import { Box, ChevronDown, ChevronRight, FileCode2, Folder } from 'lucide-react'
import type { Group } from './groups'
import type { TreeIndex } from './tree'

const PAGE = 200
const SCRIPTS = new Set(['Script', 'LocalScript', 'ModuleScript'])

type Row =
  | { kind: 'node'; index: number; depth: number; times: number; nth: number }
  | { kind: 'more'; parent: number; depth: number; left: number }

/** 나누지 않은 원본 Studio 트리. 고른 묶음의 폴더는 펼쳐지고 강조된다. 스크립트 이름을 누르면 원문이 열린다. */
export function TreeView({
  tree,
  syncId,
  groups,
  selected,
  openPath,
  onPut,
  onTake,
  onOpen,
}: {
  tree: TreeIndex
  syncId: string
  groups: Group[]
  selected: Group | null
  openPath: string | null
  onPut: (index: number) => void
  onTake: (path: string) => void
  onOpen: (path: string) => void
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [limits, setLimits] = useState<Map<string, number>>(() => new Map())

  // 묶음을 고르거나 새 트리가 오면, 그 묶음의 폴더가 보이도록 위쪽 폴더를 펼친다.
  const focusKey = `${selected?.id ?? ''}|${selected?.folders.length ?? 0}|${syncId}`
  const [seenKey, setSeenKey] = useState('')
  if (focusKey !== seenKey) {
    setSeenKey(focusKey)
    if (selected) {
      const next = new Set(open)
      for (const folder of selected.folders) {
        let index = tree.byPath.get(folder.path)
        while (index !== undefined && tree.nodes[index][0] >= 0) {
          index = tree.nodes[index][0]
          next.add(tree.paths[index])
        }
      }
      if (next.size !== open.size) setOpen(next)
    }
  }
  useEffect(() => {
    document.querySelector('.tree-row[data-mark="own"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focusKey])

  const groupOf = useMemo(() => {
    const map = new Map<string, Group>()
    for (const group of groups) for (const folder of group.folders) map.set(folder.path, group)
    return map
  }, [groups])

  const rows = useMemo(() => {
    const out: Row[] = []
    const walk = (indexes: number[], depth: number, parent: number) => {
      const limit = limits.get(parent < 0 ? '' : tree.paths[parent]) ?? PAGE
      let shown = 0
      for (let i = 0; i < indexes.length; i++) {
        if (shown >= limit) {
          out.push({ kind: 'more', parent, depth, left: indexes.length - i })
          return
        }
        const index = indexes[i]
        const node = tree.nodes[index]
        // 속이 빈 같은 이름·같은 종류가 이어지면 한 줄로 줄인다. (Part ×450)
        let times = 1
        if (tree.children[index].length === 0 && !groupOf.has(tree.paths[index])) {
          while (i + 1 < indexes.length) {
            const next = tree.nodes[indexes[i + 1]]
            const same = next[1] === node[1] && next[2] === node[2] && tree.children[indexes[i + 1]].length === 0
            if (!same || groupOf.has(tree.paths[indexes[i + 1]])) break
            times++
            i++
          }
        }
        out.push({ kind: 'node', index, depth, times, nth: shown })
        shown++
        if (open.has(tree.paths[index])) walk(tree.children[index], depth + 1, index)
      }
    }
    walk(tree.roots, 0, -1)
    return out
  }, [tree, open, limits, groupOf])

  // 묶음에 든 폴더의 아래쪽도 옅게 칠한다.
  const tint = (index: number): { group: Group; own: boolean } | null => {
    const own = groupOf.get(tree.paths[index])
    if (own) return { group: own, own: true }
    let parent = tree.nodes[index][0]
    while (parent >= 0) {
      const above = groupOf.get(tree.paths[parent])
      if (above) return { group: above, own: false }
      parent = tree.nodes[parent][0]
    }
    return null
  }

  const toggle = (path: string) => {
    const next = new Set(open)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setOpen(next)
  }

  return (
    <div className="tree" role="tree">
      {rows.map((row) => {
        if (row.kind === 'more') {
          const key = row.parent < 0 ? '' : tree.paths[row.parent]
          return (
            <button
              key={`more-${key}`}
              className="tree-more"
              style={{ paddingLeft: 12 + row.depth * 18 }}
              onClick={() => setLimits(new Map(limits).set(key, (limits.get(key) ?? PAGE) + PAGE))}
            >
              {row.left.toLocaleString()}개 더 보기
            </button>
          )
        }
        const { index, depth, times, nth } = row
        const [, name, className, lines] = tree.nodes[index]
        const path = tree.paths[index]
        const hasChildren = tree.children[index].length > 0
        const isOpen = open.has(path)
        const mark = tint(index)
        const inSelected = mark && selected && mark.group.id === selected.id
        const isScript = SCRIPTS.has(className) && typeof lines === 'number'
        const Icon = className === 'Folder' ? Folder : SCRIPTS.has(className) ? FileCode2 : Box
        return (
          <div
            key={path}
            className="tree-row"
            role="treeitem"
            aria-expanded={hasChildren ? isOpen : undefined}
            data-mark={inSelected ? (mark.own ? 'own' : 'inside') : undefined}
            data-open={path === openPath || undefined}
            // --i: 펼쳤을 때 위에서부터 차례로 나타나게 하는 순서 (12번째부터는 같이)
            style={{ paddingLeft: 8 + depth * 18, ['--mark' as string]: mark?.group.color, ['--i' as string]: Math.min(nth, 12) }}
          >
            <button
              className="tree-caret"
              aria-label={isOpen ? '접기' : '펼치기'}
              disabled={!hasChildren}
              onClick={() => toggle(path)}
            >
              {hasChildren ? isOpen ? <ChevronDown /> : <ChevronRight /> : null}
            </button>
            <Icon className="tree-icon" data-kind={className === 'Folder' ? 'folder' : SCRIPTS.has(className) ? 'script' : undefined} aria-hidden />
            {isScript && times === 1 ? (
              <button className="tree-name tree-open" title="원문 보기" onClick={() => onOpen(path)}>
                {name}
              </button>
            ) : (
              <span className="tree-name" onClick={() => hasChildren && toggle(path)}>
                {name}
              </span>
            )}
            {times > 1 && <span className="tree-times">×{times.toLocaleString()}</span>}
            <span className="tree-meta">
              {className !== 'Folder' && className !== name ? className : ''}
              {typeof lines === 'number' ? ` · ${lines}줄` : ''}
              {tree.below[index] > 0 ? ` · 안에 ${tree.below[index].toLocaleString()}개` : ''}
            </span>
            {mark?.own && (
              <span className="tree-badge" title={`'${mark.group.name}' 묶음에 들어 있음`}>
                <i className="dot" style={{ background: mark.group.color }} />
                {mark.group.name}
              </span>
            )}
            {selected && times === 1 && (
              <span className="tree-act">
                {mark?.own && mark.group.id === selected.id ? (
                  <button onClick={() => onTake(path)}>빼기</button>
                ) : (
                  <button onClick={() => onPut(index)}>{mark?.own ? '이 묶음으로 옮기기' : '넣기'}</button>
                )}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
