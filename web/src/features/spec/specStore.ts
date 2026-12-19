import { useSyncExternalStore } from 'react'
import * as Y from 'yjs'
import { QUIET, doc, newId, transact } from '../../shared/sync'

/**
 * 기능 명세. 기획방에서 정한 것을 기능 단위로 정리한 문서다. 프로젝트에 하나만 있다.
 *
 * `v2.spec`    : 기능 ID → { title, summary, rules, decided, open, sources, choices, built, order, source, edited }
 * `v2.specMeta`: { overview: 게임 소개, made: 마지막으로 AI 제안을 적용한 때 }
 *
 * 칸마다 따로 저장한다. 한 사람이 규칙을 고치는 동안 다른 사람이 이름을 고쳐도 서로 지우지 않는다.
 * 줄 목록(rules 등)은 목록째로 바꾼다.
 *
 * 구현은 앱 밖에서 AI 에이전트가 한다. 에이전트는 명세용 MCP(mcp/server.mjs)로 이 문서를 읽고,
 * 구현을 마치면 built(그때의 명세 내용)와 choices(명세에 없어서 스스로 정한 것)를 적는다.
 * mcp/server.mjs가 같은 칸 이름과 같은 textOf 규칙을 쓴다. 한쪽을 바꾸면 다른 쪽도 바꾼다.
 */

/** 명세의 근거. 캔버스의 항목 하나이거나(item), 그 캔버스의 채팅이다(item이 null). */
export interface SpecSource {
  canvas: string
  item: string | null
  /** 채팅 근거일 때 메시지 ID (이전 명세에는 없을 수 있음) */
  message?: string | null
  text: string
}

export interface Built {
  at: number
  by: string
  /** 구현할 때의 명세 내용(textOf). 지금 내용과 다르면 다시 구현해야 한다. */
  text: string
  /** 에이전트가 남긴 메모 */
  notes: string
}

export interface Feature {
  id: string
  title: string
  /** 플레이어가 겪는 일 */
  summary: string
  /** 규칙과 수치 */
  rules: string[]
  /** 정한 것 */
  decided: string[]
  /** 아직 안 정한 것 */
  open: string[]
  sources: SpecSource[]
  /** AI가 구현하면서 스스로 정한 것. 사람이 받아들이면 규칙으로 옮긴다. */
  choices: string[]
  /** 마지막으로 구현했을 때의 기록. 한 번도 구현하지 않았으면 null */
  built: Built | null
  order: number
  source: 'human' | 'ai'
  /** AI가 쓴 뒤에 사람이 고쳤는지. 다시 정리할 때 덮어쓰기 전에 알려 준다. */
  edited: boolean
}

export type FeatureText = Pick<Feature, 'title' | 'summary' | 'rules' | 'decided' | 'open'>
export type LineField = 'rules' | 'decided' | 'open'
export type BuildStatus = 'none' | 'built' | 'stale'

/** 구현할 내용 전체를 한 줄로. 구현했을 때의 값과 비교해 바뀌었는지 본다. */
export const textOf = (f: FeatureText): string => JSON.stringify([f.title, f.summary, f.rules, f.decided, f.open])

export function statusOf(f: Feature): BuildStatus {
  if (!f.built) return 'none'
  return f.built.text === textOf(f) ? 'built' : 'stale'
}

const features = doc.getMap<Y.Map<unknown>>('v2.spec')
const meta = doc.getMap<unknown>('v2.specMeta')

const lines = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])

function read(id: string, map: Y.Map<unknown>): Feature {
  const sources = map.get('sources')
  return {
    id,
    title: String(map.get('title') ?? ''),
    summary: String(map.get('summary') ?? ''),
    rules: lines(map.get('rules')),
    decided: lines(map.get('decided')),
    open: lines(map.get('open')),
    sources: Array.isArray(sources) ? (sources as SpecSource[]) : [],
    choices: lines(map.get('choices')),
    built: (map.get('built') as Built | undefined) ?? null,
    order: Number(map.get('order')) || 0,
    source: map.get('source') === 'ai' ? 'ai' : 'human',
    edited: map.get('edited') === true,
  }
}

const readAll = (): Feature[] => [...features.entries()].map(([id, map]) => read(id, map)).sort((a, b) => a.order - b.order)
let list: Feature[] = readAll()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
features.observeDeep(() => {
  list = readAll()
  listeners.forEach((l) => l())
})

export interface SpecMeta {
  overview: string
  made: { at: number; by: string } | null
}
const readMeta = (): SpecMeta => ({
  overview: String(meta.get('overview') ?? ''),
  made: (meta.get('made') as SpecMeta['made'] | undefined) ?? null,
})
let metaNow = readMeta()
meta.observe(() => {
  metaNow = readMeta()
  listeners.forEach((l) => l())
})

export const useFeatures = (): Feature[] => useSyncExternalStore(subscribe, () => list)
export const useSpecMeta = (): SpecMeta => useSyncExternalStore(subscribe, () => metaNow)

export function setOverview(text: string): void {
  const trimmed = text.trim().slice(0, 1000)
  if (trimmed !== metaNow.overview) transact(() => meta.set('overview', trimmed), QUIET)
}

export function addFeature(): string {
  const id = newId()
  transact(() => {
    const map = new Y.Map<unknown>()
    map.set('title', '새 기능')
    map.set('order', list.reduce((max, f) => Math.max(max, f.order), -1) + 1)
    map.set('source', 'human')
    features.set(id, map)
  }, QUIET)
  return id
}

/** 사람이 고친 것. AI가 쓴 기능이면 "사람이 고침" 표시가 붙는다. */
export function patchFeature(id: string, fields: Partial<FeatureText>): void {
  const map = features.get(id)
  if (!map) return
  transact(() => {
    let changed = false
    for (const [key, value] of Object.entries(fields)) {
      if (JSON.stringify(map.get(key) ?? (Array.isArray(value) ? [] : '')) === JSON.stringify(value)) continue
      map.set(key, value)
      changed = true
    }
    if (changed && map.get('source') === 'ai' && map.get('edited') !== true) map.set('edited', true)
  }, QUIET)
}

export function deleteFeature(id: string): void {
  transact(() => features.delete(id), QUIET)
}

/** 기능을 위(-1)나 아래(+1)로 한 칸 옮긴다. */
export function moveFeature(id: string, direction: -1 | 1): void {
  const index = list.findIndex((f) => f.id === id)
  const other = list[index + direction]
  if (index < 0 || !other) return
  transact(() => {
    list.forEach((f, i) => {
      const order = f.id === id ? i + direction : f.id === other.id ? index : i
      if (f.order !== order) features.get(f.id)?.set('order', order)
    })
  }, QUIET)
}

/** 안 정한 것 하나에 답한다. 질문은 빠지고, 질문과 답이 '정한 것'에 들어간다. */
export function answerOpen(id: string, index: number, answer: string): void {
  const feature = list.find((f) => f.id === id)
  const question = feature?.open[index]
  const trimmed = answer.trim().slice(0, 400)
  if (!feature || question === undefined || !trimmed) return
  patchFeature(id, {
    open: feature.open.filter((_, i) => i !== index),
    decided: [...feature.decided, `${question} → ${trimmed}`].slice(0, 30),
  })
}

/**
 * AI가 정한 것 하나를 받아들이거나(규칙으로 옮김) 버린다.
 * 받아들인 값은 이미 그렇게 구현돼 있다. 구현 기록도 같이 맞춰서 "다시 구현 필요"가 뜨지 않게 한다.
 */
export function settleChoice(id: string, index: number, accept: boolean): void {
  const feature = list.find((f) => f.id === id)
  const map = features.get(id)
  const choice = feature?.choices[index]
  if (!feature || !map || choice === undefined) return
  transact(() => {
    map.set(
      'choices',
      feature.choices.filter((_, i) => i !== index),
    )
    if (!accept) return
    const rules = [...feature.rules, choice].slice(0, 30)
    map.set('rules', rules)
    if (feature.built && statusOf(feature) === 'built') {
      map.set('built', { ...feature.built, text: textOf({ ...feature, rules }) })
    }
  }, QUIET)
}

export interface AppliedFeature extends FeatureText {
  /** 이미 있는 기능을 바꾸면 그 ID, 새 기능이면 null */
  id: string | null
  sources: SpecSource[]
}

/** AI 제안에서 사람이 고른 기능을 명세에 넣는다. 순서와 구현 기록은 그대로 둔다. */
export function applySuggestion(picked: AppliedFeature[], overview: string | null, by: string): void {
  transact(() => {
    let order = list.reduce((max, f) => Math.max(max, f.order), -1) + 1
    for (const feature of picked) {
      let map = feature.id ? features.get(feature.id) : undefined
      if (!map) {
        map = new Y.Map<unknown>()
        map.set('order', order++)
        features.set(newId(), map)
      }
      map.set('title', feature.title)
      map.set('summary', feature.summary)
      map.set('rules', feature.rules)
      map.set('decided', feature.decided)
      map.set('open', feature.open)
      map.set('sources', feature.sources)
      map.set('source', 'ai')
      map.set('edited', false)
    }
    if (overview !== null) meta.set('overview', overview.slice(0, 1000))
    meta.set('made', { at: Date.now(), by })
  }, QUIET)
}
