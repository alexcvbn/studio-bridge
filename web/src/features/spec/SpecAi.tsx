import { useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { allMessages } from '../chat/chatStore'
import { allItems, getCanvases } from '../plan/store'
import { getMe } from '../../shared/me'
import { describePlan, type PlanText } from './planText'
import { aiConfigured, ApiError, specEstimate, specSuggest, type SpecEstimate, type SpecRequest } from './specApi'
import { applySuggestion, textOf, type AppliedFeature, type Feature, type SpecMeta } from './specStore'

interface Proposal extends AppliedFeature {
  /** 새 기능인지, 이미 있는 기능이 바뀐 것인지 */
  kind: 'new' | 'changed'
  /** 덮어쓰면 사람이 고친 내용이 사라지는지 */
  edited: boolean
}

interface Review {
  overview: string
  proposals: Proposal[]
  same: number
  /** 지금 명세에는 있는데 AI가 기획에서 찾지 못한 기능 */
  dropped: string[]
}

type Step =
  | { at: 'checking' }
  | { at: 'no-key' }
  | { at: 'empty' }
  | { at: 'confirm'; estimate: SpecEstimate; plan: PlanText }
  | { at: 'running' }
  | { at: 'review'; review: Review; picked: Set<number> }
  | { at: 'error'; message: string }

/**
 * AI로 정리: 기획방의 캔버스와 채팅을 읽고 기능 명세를 제안받는다.
 * AI는 제안만 한다. 새 기능과 바뀐 기능만 보여 주고, 사람이 고른 것만 명세에 들어간다.
 */
export function SpecAi({ features, meta, onClose }: { features: Feature[]; meta: SpecMeta; onClose: () => void }) {
  const [step, setStep] = useState<Step | null>(null)

  const request = (plan: PlanText): SpecRequest => ({
    plan: plan.text,
    overview: meta.overview,
    existing: features.map((f) => ({
      id: f.id,
      title: f.title.slice(0, 100),
      summary: f.summary.slice(0, 1000),
      rules: f.rules.slice(0, 30),
      decided: f.decided.slice(0, 30),
      open: f.open.slice(0, 30),
      edited: f.edited || f.source === 'human',
    })),
  })

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'ai_not_configured') setStep({ at: 'no-key' })
    else setStep({ at: 'error', message: err instanceof Error ? err.message : '요청에 실패했습니다.' })
  }

  const start = async () => {
    setStep({ at: 'checking' })
    try {
      const plan = describePlan(getCanvases(), allItems(), allMessages())
      if (plan.text === '') return setStep({ at: 'empty' })
      if (!(await aiConfigured())) return setStep({ at: 'no-key' })
      setStep({ at: 'confirm', estimate: await specEstimate(request(plan)), plan })
    } catch (err) {
      fail(err)
    }
  }

  const run = async (plan: PlanText) => {
    setStep({ at: 'running' })
    try {
      const suggestion = await specSuggest(request(plan))
      const byId = new Map(features.map((f) => [f.id, f]))
      const proposals: Proposal[] = []
      let same = 0
      for (const s of suggestion.features) {
        const old = s.id ? byId.get(s.id) : undefined
        if (old && textOf(old) === textOf(s)) {
          same++
          continue
        }
        proposals.push({
          id: old ? old.id : null,
          kind: old ? 'changed' : 'new',
          edited: old ? old.edited || old.source === 'human' : false,
          title: s.title,
          summary: s.summary,
          rules: s.rules,
          decided: s.decided,
          open: s.open,
          // AI가 적은 번호 중 실제로 있는 것만 근거로 남긴다.
          sources: s.sources.flatMap((ref) => plan.refs.get(ref) ?? []),
        })
      }
      const kept = new Set(suggestion.features.map((s) => s.id))
      const review: Review = {
        overview: suggestion.overview,
        proposals,
        same,
        dropped: features.filter((f) => !kept.has(f.id)).map((f) => f.title),
      }
      // 사람이 고친 기능은 기본으로 고르지 않는다. 덮어쓸지는 사람이 정한다.
      setStep({ at: 'review', review, picked: new Set(proposals.flatMap((p, i) => (p.edited ? [] : [i]))) })
    } catch (err) {
      fail(err)
    }
  }

  const apply = (review: Review, picked: Set<number>) => {
    applySuggestion(
      review.proposals.filter((_, i) => picked.has(i)),
      review.overview && review.overview !== meta.overview ? review.overview : null,
      getMe().name,
    )
    onClose()
  }

  return (
    <div className="ai">
      <header>
        <h3>
          <Sparkles /> AI로 정리
        </h3>
        <button className="icon" aria-label="닫기" onClick={onClose}>
          <X />
        </button>
      </header>
      {step === null && (
        <>
          <p>
            기획방의 캔버스와 채팅을 AI가 읽고 기능 단위로 정리합니다.{' '}
            {features.length > 0 ? '지금 명세와 달라진 기능만 보여 드리고, 고른 것만 바꿉니다.' : '제안을 보고 고른 것만 명세에 넣습니다.'}
          </p>
          <p className="ai-warn">실행하면 캔버스와 채팅의 글이 Anthropic의 AI로 전송됩니다. 먼저 분량과 예상 비용을 보여드립니다.</p>
          <button className="primary" onClick={() => void start()}>
            분량과 비용 확인
          </button>
        </>
      )}
      {step?.at === 'checking' && <p>기획방을 읽고 분량을 계산하는 중…</p>}
      {step?.at === 'empty' && <p className="ai-warn">기획방에 아직 읽을 내용이 없습니다. 캔버스에 기획을 적은 뒤 다시 눌러 주세요.</p>}
      {step?.at === 'no-key' && (
        <p className="ai-warn">
          서버에 AI 키가 없습니다. 서버를 띄우는 PC의 <code>server/.env</code> 파일에 <code>ANTHROPIC_API_KEY</code>를 넣고 서버를 다시 켜면 쓸 수
          있습니다. 키가 없어도 기능은 손으로 적을 수 있습니다.
        </p>
      )}
      {step?.at === 'confirm' && (
        <>
          <dl className="ai-facts">
            <dt>읽는 캔버스</dt>
            <dd>
              {step.plan.canvases}개 (항목 {step.plan.items.toLocaleString()}개, 채팅 {step.plan.messages.toLocaleString()}개)
            </dd>
            <dt>보내는 분량</dt>
            <dd>약 {step.estimate.input_tokens.toLocaleString()} 토큰</dd>
            <dt>예상 비용</dt>
            <dd>약 ${step.estimate.estimated_usd.toFixed(2)}</dd>
          </dl>
          {step.plan.images > 0 && <p>사진 {step.plan.images}장은 내용을 읽지 못합니다. 사진에만 있는 내용은 명세에 빠집니다.</p>}
          <p className="ai-warn">실행하면 위 캔버스와 채팅의 글이 Anthropic으로 전송되고 비용이 청구됩니다.</p>
          <div className="ai-buttons">
            <button className="primary" onClick={() => void run(step.plan)}>
              실행
            </button>
            <button onClick={onClose}>취소</button>
          </div>
        </>
      )}
      {step?.at === 'running' && <p>AI가 기획을 읽고 있습니다. 1~2분 걸릴 수 있습니다…</p>}
      {step?.at === 'error' && (
        <>
          <p className="ai-warn" role="alert">
            {step.message}
          </p>
          <button onClick={() => void start()}>다시 시도</button>
        </>
      )}
      {step?.at === 'review' && (
        <>
          {step.review.proposals.length === 0 ? (
            <p>지금 명세가 기획과 맞습니다. 바꿀 기능이 없습니다.</p>
          ) : (
            <>
              <p>명세에 넣을 기능을 고르세요. 넣은 뒤에도 고칠 수 있습니다.</p>
              <ul className="ai-list">
                {step.review.proposals.map((p, i) => (
                  <li key={i}>
                    <label>
                      <input
                        type="checkbox"
                        checked={step.picked.has(i)}
                        onChange={(e) => {
                          const picked = new Set(step.picked)
                          if (e.target.checked) picked.add(i)
                          else picked.delete(i)
                          setStep({ ...step, picked })
                        }}
                      />
                      <b>{p.title}</b>
                      <em className="spec-badge" data-kind={p.kind}>
                        {p.kind === 'new' ? '새 기능' : '바뀜'}
                      </em>
                    </label>
                    <p>{p.summary}</p>
                    <small>
                      규칙 {p.rules.length} · 정한 것 {p.decided.length} · 안 정한 것 {p.open.length} · 근거 {p.sources.length}
                    </small>
                    {p.edited && <p className="ai-warn">사람이 고친 기능입니다. 고르면 고친 내용이 AI의 글로 바뀝니다.</p>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {step.review.same > 0 && <p className="spec-note">그대로인 기능 {step.review.same}개는 건드리지 않습니다.</p>}
          {step.review.dropped.length > 0 && (
            <p className="spec-note">
              기획에서 찾지 못한 기능: {step.review.dropped.join(', ')}. 지우지 않고 그대로 둡니다. 필요 없으면 직접 지워 주세요.
            </p>
          )}
          <div className="ai-buttons">
            <button className="primary" disabled={step.picked.size === 0} onClick={() => apply(step.review, step.picked)}>
              고른 {step.picked.size}개 적용
            </button>
            <button onClick={onClose}>닫기</button>
          </div>
        </>
      )}
    </div>
  )
}
