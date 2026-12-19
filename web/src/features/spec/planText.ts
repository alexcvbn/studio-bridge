import type { ChatMessage } from '../chat/chatStore'
import { centerOf, contains } from '../plan/geometry'
import { FILLS, type Canvas, type Item } from '../plan/store'

/**
 * 기획방을 AI가 읽을 글로 푼다.
 *
 * 캔버스는 그림이라 그대로는 읽을 수 없다. 여기서 뜻이 있는 관계만 글로 옮긴다.
 * - 구역 안에 무엇이 들어 있는지 (가운데 점이 구역 안에 있으면 그 구역의 것)
 * - 화살표가 무엇에서 무엇으로 가는지
 * - 코멘트와 답글, 그 캔버스의 채팅
 *
 * 항목마다 `c1-7` 같은 짧은 번호를 붙인다. AI는 명세의 근거를 이 번호로 적고, 화면은 번호를 다시 실제 항목으로 바꾼다.
 * 사진은 내용을 읽지 못한다. 사진이 있었다는 것만 적는다.
 */

export interface PlanRef {
  canvas: string
  /** 채팅에서 나온 근거면 null */
  item: string | null
  /** 채팅에서 나온 근거일 때 메시지 ID */
  message?: string | null
  /** 근거로 보여 줄 짧은 글 */
  text: string
}

export interface PlanText {
  text: string
  refs: Map<string, PlanRef>
  canvases: number
  items: number
  messages: number
  images: number
}

const ITEM_CHARS = 1500
const CHAT_KEEP = 150
const ROW = 28
const FILL_NAMES = ['노랑', '살구', '초록', '파랑', '보라', '흰색', '회색']

export const oneLine = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' / ')
    .slice(0, ITEM_CHARS)

const snippet = (text: string, max = 60): string => (text.length > max ? `${text.slice(0, max)}…` : text)

/** 읽는 순서: 위에서 아래로, 같은 줄이면 왼쪽에서 오른쪽으로. */
function readingOrder(list: Item[]): Item[] {
  const sorted = [...list].sort((a, b) => a.y - b.y || a.x - b.x)
  const rows: Item[][] = []
  for (const item of sorted) {
    const row = rows.at(-1)
    if (row && item.y - row[0].y < ROW) row.push(item)
    else rows.push([item])
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x))
}

const area = (item: Item): number => item.w * item.h

function kindOf(item: Item): string {
  if (item.type === 'text') return (item.size ?? 0) >= 24 ? '제목 글' : '글'
  if (item.type === 'shape') {
    const fill = FILLS.indexOf(item.color)
    return fill >= 0 ? `카드·${FILL_NAMES[fill]}` : '카드'
  }
  if (item.type === 'comment') return `코멘트·${item.author?.name || '이름 없음'}${item.resolved ? '·해결됨' : ''}`
  if (item.type === 'image') return '사진(내용은 읽지 못함)'
  return '구역'
}

export function describePlan(canvases: Canvas[], items: Item[], chat: ChatMessage[]): PlanText {
  const refs = new Map<string, PlanRef>()
  const out: string[] = []
  let canvasCount = 0
  let itemCount = 0
  let messageCount = 0
  let imageCount = 0

  canvases.forEach((canvas, canvasIndex) => {
    const mine = items.filter((i) => i.canvas === canvas.id)
    const talk = chat.filter((m) => m.canvas === canvas.id && m.text.trim()).slice(-CHAT_KEEP)
    const nodes = mine.filter((i) => i.type !== 'arrow' && (i.type === 'image' || i.type === 'section' || i.text.trim()))
    if (nodes.length === 0 && talk.length === 0) return
    canvasCount++

    const tag = `c${canvasIndex + 1}`
    const refOf = new Map<string, string>()
    readingOrder(nodes).forEach((item, index) => {
      const ref = `${tag}-${index + 1}`
      refOf.set(item.id, ref)
      const text = oneLine(item.text)
      refs.set(ref, { canvas: canvas.id, item: item.id, text: snippet(text || (item.type === 'image' ? '사진' : '이름 없는 구역')) })
    })

    // 항목마다 자기를 담은 가장 작은 구역을 찾는다.
    const sections = nodes.filter((i) => i.type === 'section')
    const parentOf = new Map<string, string>()
    for (const item of nodes) {
      const center = centerOf(item)
      let best: Item | undefined
      for (const section of sections) {
        if (section.id === item.id || !contains(section, center)) continue
        if (item.type === 'section' && area(section) <= area(item)) continue
        if (!best || area(section) < area(best)) best = section
      }
      if (best) parentOf.set(item.id, best.id)
    }

    const lines: string[] = []
    const write = (item: Item, depth: number) => {
      const pad = '  '.repeat(depth)
      const ref = refOf.get(item.id)
      const text = oneLine(item.text)
      itemCount++
      if (item.type === 'image') imageCount++
      if (item.type === 'section') {
        lines.push(`${pad}- [${ref}] 구역 "${text || '이름 없음'}"`)
        const inside = readingOrder(nodes.filter((i) => parentOf.get(i.id) === item.id))
        if (inside.length === 0) lines.push(`${pad}  (비어 있음)`)
        inside.forEach((child) => write(child, depth + 1))
        return
      }
      lines.push(`${pad}- [${ref}] (${kindOf(item)})${text ? ` ${text}` : ''}`)
      for (const reply of item.replies ?? []) {
        lines.push(`${pad}  └ 답글·${reply.author?.name || '이름 없음'}: ${oneLine(reply.text)}`)
      }
    }
    readingOrder(nodes.filter((i) => !parentOf.has(i.id))).forEach((item) => write(item, 0))

    const arrows: string[] = []
    for (const arrow of mine) {
      if (arrow.type !== 'arrow' || !arrow.from || !arrow.to) continue
      const from = 'item' in arrow.from ? refOf.get(arrow.from.item) : undefined
      const to = 'item' in arrow.to ? refOf.get(arrow.to.item) : undefined
      if (!from || !to) continue
      const label = oneLine(arrow.text)
      arrows.push(
        `- [${from}] ${snippet(refs.get(from)!.text, 24)} → [${to}] ${snippet(refs.get(to)!.text, 24)}${label ? ` (선 위의 글: ${label})` : ''}`,
      )
    }

    out.push(`<canvas ref="${tag}" name="${canvas.name.replace(/"/g, "'")}">`)
    if (lines.length > 0) out.push('항목 (위에서 아래, 왼쪽에서 오른쪽 순서. 들여쓴 것은 그 구역 안에 있다)', ...lines)
    if (arrows.length > 0) out.push('', '화살표', ...arrows)
    if (talk.length > 0) {
      out.push('', '채팅 (오래된 것부터)')
      talk.forEach((message, index) => {
        const ref = `${tag}-m${index + 1}`
        const text = oneLine(message.text)
        const name = message.author?.name || '이름 없음'
        refs.set(ref, { canvas: canvas.id, item: null, message: message.id, text: snippet(`채팅 · ${name}: ${text}`) })
        out.push(`- [${ref}] ${name}: ${text}`)
        messageCount++
      })
    }
    out.push('</canvas>', '')
  })

  return { text: out.join('\n').trim(), refs, canvases: canvasCount, items: itemCount, messages: messageCount, images: imageCount }
}
