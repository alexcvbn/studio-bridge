import { joinPath, segment } from './groups'
import type { TreeNode } from './treeApi'

/** 서버가 준 납작한 트리를 화면에서 쓰기 좋게 정리한 것. */
export interface TreeIndex {
  nodes: TreeNode[]
  roots: number[]
  children: number[][]
  /** 노드 번호 → 경로 */
  paths: string[]
  byPath: Map<string, number>
  /** 노드 번호 → 내용 지문. 자기 이름은 빼고, 종류와 안에 든 것들로 만든다. */
  sigs: string[]
  bySig: Map<string, number[]>
  /** 지문으로 구분할 수 있는 노드인지(안에 뭔가 있거나 스크립트) */
  distinct: boolean[]
  /** 노드 번호 → 아래에 있는 모든 노드 수 */
  below: number[]
}

// 짧고 빠른 문자열 지문. 보안용이 아니라 같은 내용인지 알아보는 용도다.
function hash(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

export const EMPTY_TREE: TreeIndex = {
  nodes: [],
  roots: [],
  children: [],
  paths: [],
  byPath: new Map(),
  sigs: [],
  bySig: new Map(),
  distinct: [],
  below: [],
}

export function buildIndex(nodes: TreeNode[]): TreeIndex {
  const count = nodes.length
  const children: number[][] = Array.from({ length: count }, () => [])
  const roots: number[] = []
  const paths: string[] = new Array(count)
  const byPath = new Map<string, number>()
  // 부모가 항상 자식보다 먼저 나오므로 앞에서부터 경로를 만들 수 있다.
  const seen: Map<string, number>[] = Array.from({ length: count + 1 }, () => new Map())
  for (let i = 0; i < count; i++) {
    const [parent, name] = nodes[i]
    const siblings = seen[parent + 1]
    const nth = siblings.get(name) ?? 0
    siblings.set(name, nth + 1)
    paths[i] = joinPath(parent < 0 ? '' : paths[parent], segment(name, nth))
    byPath.set(paths[i], i)
    if (parent < 0) roots.push(i)
    else children[parent].push(i)
  }

  // 자식이 항상 뒤에 있으므로 뒤에서부터 지문과 아래 개수를 만든다.
  const sigs: string[] = new Array(count)
  const below: number[] = new Array(count).fill(0)
  const distinct: boolean[] = new Array(count).fill(false)
  const bySig = new Map<string, number[]>()
  for (let i = count - 1; i >= 0; i--) {
    const node = nodes[i]
    const inner = children[i].map((c) => `${nodes[c][1]}:${sigs[c]}`).sort()
    sigs[i] = hash(`${node[2]}|${node[4] ?? ''}|${inner.join(',')}`)
    below[i] = children[i].reduce((sum, c) => sum + 1 + below[c], 0)
    distinct[i] = children[i].length > 0 || node.length === 5
    const same = bySig.get(sigs[i])
    if (same) same.push(i)
    else bySig.set(sigs[i], [i])
  }
  return { nodes, roots, children, paths, byPath, sigs, bySig, distinct, below }
}

/** 경로의 모든 조상 경로 */
export function ancestorsOf(tree: TreeIndex, index: number): number[] {
  const out: number[] = []
  let parent = tree.nodes[index][0]
  while (parent >= 0) {
    out.push(parent)
    parent = tree.nodes[parent][0]
  }
  return out
}
