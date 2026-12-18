import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronRight, MessageSquare, Pencil, Plus, Sparkles, StickyNote, Trash2, X } from 'lucide-react'
import { useCanvases } from '../plan/store'
import { Splitter } from '../../shared/Splitter'
import { SpecAi } from './SpecAi'
import {
  addFeature,
  answerOpen,
  deleteFeature,
  moveFeature,
  patchFeature,
  setOverview,
  settleChoice,
  statusOf,
  useFeatures,
  useSpecMeta,
  type BuildStatus,
  type Feature,
  type LineField,
  type SpecSource,
} from './specStore'

const SECTIONS: { field: LineField; title: string; hint: string }[] = [
  { field: 'rules', title: '규칙과 수치', hint: '만들 때 지켜야 하는 것. 한 줄에 하나씩' },
  { field: 'decided', title: '정한 것', hint: '회의에서 고른 것과 이유. 한 줄에 하나씩' },
  { field: 'open', title: '아직 안 정한 것', hint: '만들기 전에 정해야 하는 질문. 한 줄에 하나씩' },
]

const STATUS: Record<BuildStatus, string> = { none: '미구현', built: '구현됨', stale: '다시 구현 필요' }

const toLines = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

const number = (index: number): string => String(index + 1).padStart(2, '0')
const when = (at: number): string => new Date(at).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

/** 안 정한 것 한 줄. '답하기'를 누르면 그 자리에서 답을 적는다. 답하면 '정한 것'으로 옮겨진다. */
function OpenLine({ question, onAnswer }: { question: string; onAnswer: (answer: string) => void }) {
  const [answering, setAnswering] = useState(false)
  if (!answering) {
    return (
      <li>
        <span>{question}</span>
        <button className="chip" onClick={() => setAnswering(true)}>
          답하기
        </button>
      </li>
    )
  }
  return (
    <li>
      <span>{question}</span>
      <form
        className="spec-answer"
        onSubmit={(e) => {
          e.preventDefault()
          const answer = new FormData(e.currentTarget).get('answer')
          if (typeof answer === 'string' && answer.trim()) onAnswer(answer)
        }}
      >
        <input
          name="answer"
          autoFocus
          maxLength={400}
          placeholder="정한 내용을 적고 Enter"
          aria-label={`답: ${question}`}
          onKeyDown={(e) => e.key === 'Escape' && setAnswering(false)}
        />
        <button className="primary" type="submit">
          정함
        </button>
        <button type="button" onClick={() => setAnswering(false)}>
          취소
        </button>
      </form>
    </li>
  )
}

function FeatureArticle({
  feature,
  index,
  last,
  editing,
  onEdit,
  onOpenSource,
}: {
  feature: Feature
  index: number
  last: boolean
  editing: boolean
  onEdit: (on: boolean) => void
  onOpenSource: (source: SpecSource) => void
}) {
  const canvases = useCanvases()
  const canvasName = (id: string) => canvases.find((c) => c.id === id)?.name
  const status = statusOf(feature)

  return (
    <article className="spec-feature" id={`spec-${feature.id}`} data-feature-id={feature.id} data-editing={editing || undefined}>
      <header>
        <span className="spec-no">{number(index)}</span>
        {editing ? (
          <input
            key={`title-${feature.title}`}
            className="spec-title"
            defaultValue={feature.title}
            maxLength={100}
            placeholder="기능 이름"
            aria-label="기능 이름"
            onBlur={(e) => patchFeature(feature.id, { title: e.target.value.trim() || feature.title })}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
          />
        ) : (
          <h3>{feature.title || '이름 없는 기능'}</h3>
        )}
        <em
          className="spec-badge"
          data-status={status}
          title={feature.built ? `${when(feature.built.at)}에 ${feature.built.by || 'AI'}가 구현` : '아직 구현하지 않았습니다'}
        >
          {STATUS[status]}
        </em>
        {feature.edited && <em className="spec-badge">사람이 고침</em>}
        <span className="spec-tools">
          {editing ? (
            <button className="primary" onClick={() => onEdit(false)}>
              <Check /> 완료
            </button>
          ) : (
            <>
              <button className="icon" title="위로" aria-label={`${feature.title} 위로`} disabled={index === 0} onClick={() => moveFeature(feature.id, -1)}>
                <ArrowUp />
              </button>
              <button className="icon" title="아래로" aria-label={`${feature.title} 아래로`} disabled={last} onClick={() => moveFeature(feature.id, 1)}>
                <ArrowDown />
              </button>
              <button className="icon" title="고치기" aria-label={`${feature.title} 고치기`} onClick={() => onEdit(true)}>
                <Pencil />
              </button>
              <button
                className="icon"
                title="기능 삭제"
                aria-label={`${feature.title} 삭제`}
                onClick={() => {
                  if (confirm(`'${feature.title}' 기능을 명세에서 지울까요? 기획 캔버스는 그대로 남습니다.`)) deleteFeature(feature.id)
                }}
              >
                <Trash2 />
              </button>
            </>
          )}
        </span>
      </header>

      {editing ? (
        <textarea
          key={`summary-${feature.summary}`}
          className="spec-summary"
          defaultValue={feature.summary}
          maxLength={1000}
          rows={3}
          placeholder="플레이어가 무엇을 하고 무슨 일이 일어나는지"
          aria-label="플레이어가 겪는 일"
          onBlur={(e) => patchFeature(feature.id, { summary: e.target.value.trim() })}
        />
      ) : (
        feature.summary && <p className="spec-summary">{feature.summary}</p>
      )}

      {SECTIONS.map(({ field, title, hint }) => {
        const lines = feature[field]
        if (!editing && lines.length === 0) return null
        return (
          <section key={field} className="spec-part" data-part={field}>
            <h4>
              {title}
              {!editing && <small>{lines.length}</small>}
            </h4>
            {editing ? (
              <textarea
                key={`${field}-${lines.join('\n')}`}
                defaultValue={lines.join('\n')}
                rows={Math.max(3, lines.length + 1)}
                placeholder={hint}
                aria-label={title}
                onBlur={(e) => patchFeature(feature.id, { [field]: toLines(e.target.value).slice(0, 30) })}
              />
            ) : field === 'open' ? (
              <ul>
                {lines.map((line, i) => (
                  <OpenLine key={`${i}-${line}`} question={line} onAnswer={(answer) => answerOpen(feature.id, i, answer)} />
                ))}
              </ul>
            ) : (
              <ul>
                {lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
          </section>
        )
      })}

      {(feature.choices.length > 0 || feature.built?.notes) && (
        <section className="spec-part" data-part="choices">
          <h4>
            AI가 구현하며 정한 것
            <small>{feature.choices.length}</small>
          </h4>
          {feature.choices.length > 0 && (
            <ul>
              {feature.choices.map((choice, i) => (
                <li key={`${i}-${choice}`}>
                  <span>{choice}</span>
                  <button className="chip" title="이대로 좋습니다. 규칙으로 옮깁니다" onClick={() => settleChoice(feature.id, i, true)}>
                    <Check aria-hidden /> 규칙으로
                  </button>
                  <button
                    className="icon"
                    title="목록에서 지우기. 다르게 하고 싶으면 규칙에 원하는 값을 적으세요"
                    aria-label={`지우기: ${choice}`}
                    onClick={() => settleChoice(feature.id, i, false)}
                  >
                    <X />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {feature.built?.notes && <p className="spec-note">구현 메모: {feature.built.notes}</p>}
        </section>
      )}

      {feature.sources.length > 0 && (
        <footer>
          <div className="spec-links">
            <h4>근거</h4>
            <ul>
              {feature.sources.map((source, i) => {
                const name = canvasName(source.canvas)
                const hint = !name
                  ? '지워진 캔버스입니다'
                  : source.item
                    ? `'${name}' 캔버스의 해당 카드로 이동`
                    : `'${name}' 캔버스의 채팅으로 이동`
                return (
                  <li key={i}>
                    <button
                      className="chip"
                      disabled={!name}
                      title={hint}
                      onClick={() => onOpenSource(source)}
                    >
                      {source.item ? <StickyNote aria-hidden /> : <MessageSquare aria-hidden />}
                      <b>{name ?? '지워진 캔버스'}</b>
                      <span>{source.text}</span>
                      {name && <ArrowUpRight className="spec-chip-go" aria-hidden />}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </footer>
      )}
    </article>
  )
}

/**
 * 기능 명세: 왼쪽에 기능 목록, 오른쪽에 문서.
 * 기획방에서 정한 것을 기능 단위로 읽고, 안 정한 것에 답하고, AI가 구현한 뒤 돌려 적은 것을 확인한다.
 */
export function SpecTab({ onOpenSource }: { onOpenSource: (source: SpecSource) => void }) {
  const features = useFeatures()
  const meta = useSpecMeta()
  const [ai, setAi] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [editingOverview, setEditingOverview] = useState(false)
  const docRef = useRef<HTMLDivElement>(null)

  const openCount = features.reduce((sum, f) => sum + f.open.length, 0)
  const builtCount = features.filter((f) => statusOf(f) === 'built').length
  const staleCount = features.filter((f) => statusOf(f) === 'stale').length

  // 스크롤 위치에 따라 왼쪽 목차의 현재 기능 표시를 맞춘다.
  useEffect(() => {
    const root = docRef.current
    if (!root || features.length === 0) return
    const cards = [...root.querySelectorAll<HTMLElement>('.spec-feature[data-feature-id]')]
    if (cards.length === 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const topId = visible[0]?.target.getAttribute('data-feature-id')
        if (topId) setActiveId(topId)
      },
      { root, rootMargin: '-8% 0px -70% 0px', threshold: 0 },
    )
    cards.forEach((card) => observer.observe(card))
    return () => observer.disconnect()
  }, [features])

  const jump = (id: string) => {
    setActiveId(id)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(`spec-${id}`)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  }
  const add = () => {
    const id = addFeature()
    setEditing(id)
    requestAnimationFrame(() => jump(id))
  }

  return (
    <div className="spec">
      <aside className="sidebar groups spec-side" aria-label="기능 목록">
        <header>
          <h2>기능</h2>
          <button className="side-action" onClick={() => setAi(true)} title="AI가 기획방을 읽고 명세를 제안합니다">
            <Sparkles /> AI로 정리
          </button>
          <button className="icon" title="기능 추가" aria-label="기능 추가" onClick={add}>
            <Plus />
          </button>
        </header>
        {ai && <SpecAi features={features} meta={meta} onClose={() => setAi(false)} />}
        {features.length === 0 && !ai && (
          <p className="groups-empty">
            기획방에서 정한 것을 기능 단위로 정리해 두는 곳입니다. 'AI로 정리'를 누르면 캔버스와 채팅을 읽고 명세를 제안합니다.
          </p>
        )}
        <ol className="spec-outline">
          {features.map((f, i) => {
            const status = statusOf(f)
            const current = (activeId ?? features[0]?.id) === f.id
            return (
              <li key={f.id}>
                <button data-active={current || undefined} onClick={() => jump(f.id)} title={STATUS[status]}>
                  <span className="spec-no">{number(i)}</span>
                  <b>{f.title || '이름 없는 기능'}</b>
                  {f.open.length > 0 && <small title="아직 안 정한 것">{f.open.length}</small>}
                  <i className="spec-dot" data-status={status} />
                </button>
              </li>
            )
          })}
        </ol>
      </aside>
      <Splitter
        className="split-side"
        axis="x"
        label="왼쪽 목록 너비"
        storageKey="side.spec"
        cssVar="--side"
        target={() => document.querySelector<HTMLElement>('.app')}
        measure={() => document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 0}
        min={260}
        max={() => Math.min(640, window.innerWidth * 0.45)}
      />

      <section className="editor spec-pane">
        <div className="crumbs">
          <b>기능 명세</b>
          <ChevronRight aria-hidden />
          <span>
            기능 {features.length}개 · 구현됨 {builtCount}개
            {staleCount > 0 && <em> · 다시 구현 필요 {staleCount}개</em>}
            {openCount > 0 && <em> · 아직 안 정한 것 {openCount}개</em>}
          </span>
          {meta.made && (
            <span className="crumbs-side">
              {when(meta.made.at)}에 AI로 정리{meta.made.by && ` · ${meta.made.by}`}
            </span>
          )}
        </div>
        <div className="spec-doc" ref={docRef}>
          {features.length === 0 ? (
            <div className="spec-empty">
              <h3>아직 정리된 명세가 없어요</h3>
              <p>
                기획방에 기획을 적은 뒤 왼쪽의 <b>AI로 정리</b>를 누르면, 캔버스와 채팅을 읽고 기능 단위로 정리한 명세를 제안합니다.
              </p>
              <p>제안은 바로 들어가지 않습니다. 읽어 보고 고른 것만 명세가 됩니다.</p>
              <div className="spec-empty-actions">
                <button className="primary" onClick={() => setAi(true)}>
                  <Sparkles aria-hidden /> AI로 정리
                </button>
                <button onClick={add}>
                  <Plus aria-hidden /> 직접 기능 추가
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="spec-overview">
                {editingOverview ? (
                  <textarea
                    autoFocus
                    defaultValue={meta.overview}
                    maxLength={1000}
                    rows={3}
                    placeholder="이 게임이 무엇인지 두세 문장으로"
                    aria-label="게임 소개"
                    onBlur={(e) => {
                      setOverview(e.target.value)
                      setEditingOverview(false)
                    }}
                  />
                ) : (
                  <p>
                    {meta.overview || <span className="spec-none">게임 소개가 없습니다.</span>}
                    <button className="icon" title="게임 소개 고치기" aria-label="게임 소개 고치기" onClick={() => setEditingOverview(true)}>
                      <Pencil />
                    </button>
                  </p>
                )}
              </div>
              {features.map((f, i) => (
                <FeatureArticle
                  key={f.id}
                  feature={f}
                  index={i}
                  last={i === features.length - 1}
                  editing={editing === f.id}
                  onEdit={(on) => setEditing(on ? f.id : null)}
                  onOpenSource={onOpenSource}
                />
              ))}
              <button className="spec-add" onClick={add}>
                <Plus /> 기능 추가
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
