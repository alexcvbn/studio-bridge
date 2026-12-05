import { useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { addGroups, namesOf, type Group } from './groups'
import type { TreeIndex } from './tree'
import { aiConfigured, aiEstimate, aiSuggest, ApiError, type Estimate, type ExistingGroup, type Suggestion } from './treeApi'

type Step =
  | { at: 'checking' }
  | { at: 'no-key' }
  | { at: 'confirm'; estimate: Estimate }
  | { at: 'running' }
  | { at: 'review'; suggestion: Suggestion; picked: Set<number> }
  | { at: 'error'; message: string }

/**
 * AI로 정리: 아직 묶이지 않은 폴더를 의미별로 묶는 제안을 받는다.
 * AI는 제안만 한다. 사람이 고르고 "적용"을 눌러야 묶음이 생긴다. 이미 있는 묶음은 건드리지 않는다.
 */
export function AiSuggest({
  tree,
  syncId,
  groups,
  onClose,
  onStale,
}: {
  tree: TreeIndex
  syncId: string
  groups: Group[]
  onClose: () => void
  onStale: () => void
}) {
  const [step, setStep] = useState<Step | null>(null)

  const existing = (): ExistingGroup[] =>
    groups.map((g) => ({
      name: g.name.slice(0, 100),
      summary: g.summary.slice(0, 500),
      node_ids: g.folders.flatMap((f) => tree.byPath.get(f.path) ?? []),
    }))

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'tree_changed') {
      onStale()
      setStep({ at: 'error', message: '그 사이 Studio에서 새 트리가 왔습니다. 새 트리를 불러왔으니 다시 눌러 주세요.' })
    } else if (err instanceof ApiError && err.code === 'ai_not_configured') {
      setStep({ at: 'no-key' })
    } else {
      setStep({ at: 'error', message: err instanceof Error ? err.message : '요청에 실패했습니다.' })
    }
  }

  const start = async () => {
    setStep({ at: 'checking' })
    try {
      if (!(await aiConfigured())) return setStep({ at: 'no-key' })
      setStep({ at: 'confirm', estimate: await aiEstimate(syncId, existing()) })
    } catch (err) {
      fail(err)
    }
  }

  const run = async () => {
    setStep({ at: 'running' })
    try {
      const suggestion = await aiSuggest(syncId, existing())
      setStep({ at: 'review', suggestion, picked: new Set(suggestion.groups.map((_, i) => i)) })
    } catch (err) {
      fail(err)
    }
  }

  const apply = (suggestion: Suggestion, picked: Set<number>) => {
    addGroups(
      suggestion.groups
        .filter((_, i) => picked.has(i))
        .map((g) => ({
          name: g.name,
          summary: g.summary,
          source: 'ai' as const,
          folders: g.node_ids.filter((id) => id < tree.nodes.length).map((id) => ({ path: tree.paths[id], sig: tree.sigs[id] })),
        })),
    )
    onClose()
  }

  if (step === null) {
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
        <p>아직 묶이지 않은 폴더를 AI가 읽고 의미별 묶음을 제안합니다. 이미 만든 묶음은 건드리지 않습니다.</p>
        <p className="ai-warn">실행하면 스크립트 내용이 Anthropic의 AI로 전송됩니다. 먼저 분량과 예상 비용을 보여드립니다.</p>
        <button className="primary" onClick={() => void start()}>
          분량과 비용 확인
        </button>
      </div>
    )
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
      {step.at === 'checking' && <p>분량을 계산하는 중…</p>}
      {step.at === 'no-key' && (
        <p className="ai-warn">
          서버에 AI 키가 없습니다. 서버를 띄우는 PC의 <code>server/.env</code> 파일에 <code>ANTHROPIC_API_KEY</code>를 넣고 서버를 다시 켜면 쓸 수
          있습니다. 키가 없어도 묶음은 손으로 만들 수 있습니다.
        </p>
      )}
      {step.at === 'confirm' && (
        <>
          <dl className="ai-facts">
            <dt>읽는 스크립트</dt>
            <dd>
              {step.estimate.scripts_read.toLocaleString()}개 (전체 {step.estimate.scripts_total.toLocaleString()}개)
            </dd>
            <dt>보내는 분량</dt>
            <dd>약 {step.estimate.input_tokens.toLocaleString()} 토큰</dd>
            <dt>예상 비용</dt>
            <dd>약 ${step.estimate.estimated_usd.toFixed(2)}</dd>
          </dl>
          <p className="ai-warn">실행하면 위 스크립트의 내용이 Anthropic으로 전송되고 비용이 청구됩니다.</p>
          <div className="ai-buttons">
            <button className="primary" onClick={() => void run()}>
              실행
            </button>
            <button onClick={onClose}>취소</button>
          </div>
        </>
      )}
      {step.at === 'running' && <p>AI가 트리를 읽고 있습니다. 1~2분 걸릴 수 있습니다…</p>}
      {step.at === 'error' && (
        <>
          <p className="ai-warn" role="alert">
            {step.message}
          </p>
          <button onClick={() => void start()}>다시 시도</button>
        </>
      )}
      {step.at === 'review' && (
        <>
          {step.suggestion.groups.length === 0 ? (
            <p>새로 제안할 묶음이 없습니다.</p>
          ) : (
            <>
              <p>적용할 묶음을 고르세요. 적용한 뒤에도 이름과 폴더를 고칠 수 있습니다.</p>
              <ul className="ai-list">
                {step.suggestion.groups.map((g, i) => (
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
                      <b>{g.name}</b>
                    </label>
                    <p>{g.summary}</p>
                    <small>
                      {g.node_ids
                        .filter((id) => id < tree.nodes.length)
                        .map((id) => namesOf(tree.paths[id]).join(' / '))
                        .join(' · ')}
                    </small>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="ai-buttons">
            <button className="primary" disabled={step.picked.size === 0} onClick={() => apply(step.suggestion, step.picked)}>
              고른 {step.picked.size}개 적용
            </button>
            <button onClick={onClose}>닫기</button>
          </div>
        </>
      )}
    </div>
  )
}
