import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, FileCode2, Lock, X } from 'lucide-react'
import { namesOf } from './groups'
import { tokenize, toLines } from './lua'
import type { TreeIndex } from './tree'
import { ApiError, fetchSource, type ScriptSource } from './treeApi'

// 원문이 아주 길면 색칠을 건너뛴다. 화면이 느려지지 않게.
const COLOR_LIMIT = 120_000

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: ScriptSource }

/** 코드 트리 오른쪽의 읽기 전용 원문 칸. 고친 내용은 Studio로 돌아가지 않으므로 고칠 수 없게 둔다. */
export function SourceView({
  tree,
  syncId,
  index,
  onClose,
  onStale,
}: {
  tree: TreeIndex
  syncId: string
  index: number
  onClose: () => void
  onStale: () => void
}) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [copied, setCopied] = useState(false)
  const key = `${syncId}|${index}`
  const [loadedKey, setLoadedKey] = useState('')
  if (key !== loadedKey) {
    setLoadedKey(key)
    setState({ kind: 'loading' })
    setCopied(false)
  }

  useEffect(() => {
    let alive = true
    fetchSource(syncId, index)
      .then((data) => alive && setState({ kind: 'ready', data }))
      .catch((err) => {
        if (!alive) return
        // 그사이 Studio가 새 트리를 보냈다. 트리를 다시 받으면 같은 스크립트를 새 번호로 다시 연다.
        if (err instanceof ApiError && err.code === 'tree_stale') onStale()
        else setState({ kind: 'error', message: err instanceof Error ? err.message : '원문을 불러오지 못했습니다.' })
      })
    return () => {
      alive = false
    }
  }, [syncId, index, onStale])

  // Esc로 닫는다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const source = state.kind === 'ready' ? state.data.source : null
  const lines = useMemo(() => {
    if (source === null) return []
    if (source.length > COLOR_LIMIT) return source.split('\n').map((line) => [['plain', line] as const])
    return toLines(tokenize(source))
  }, [source])

  const names = namesOf(tree.paths[index] ?? '')
  const [, name, className] = tree.nodes[index] ?? [0, '', '']

  const copy = async () => {
    if (source === null) return
    try {
      await navigator.clipboard.writeText(source)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // 브라우저가 막으면 조용히 넘긴다. 직접 드래그해서 복사할 수 있다.
    }
  }

  return (
    <section className="source" aria-label={`${name} 원문`}>
      <header className="source-head">
        <FileCode2 className="tree-icon" data-kind="script" aria-hidden />
        <div className="source-title">
          <small>{names.slice(0, -1).join(' / ')}</small>
          <b>{name}</b>
        </div>
        <span className="source-tag" title="여기서 고쳐도 Studio에는 반영되지 않습니다">
          <Lock aria-hidden /> 읽기 전용
        </span>
        <button className="icon" title={copied ? '복사했습니다' : '원문 복사'} aria-label="원문 복사" disabled={source === null} onClick={copy}>
          {copied ? <Check /> : <Copy />}
        </button>
        <button className="icon" title="닫기 (Esc)" aria-label="원문 닫기" onClick={onClose}>
          <X />
        </button>
      </header>
      <p className="source-meta">
        {className}
        {state.kind === 'ready' && ` · ${state.data.lines.toLocaleString()}줄`}
        {' · '}Studio에서 마지막으로 보낸 내용
      </p>

      {state.kind === 'loading' && <p className="source-note">원문을 불러오는 중…</p>}
      {state.kind === 'error' && <p className="source-note" data-tone="fail">{state.message}</p>}
      {state.kind === 'ready' && source === null && (
        <div className="source-note">
          <p>이 스크립트는 원문이 없습니다.</p>
          <p>스크립트가 아주 크면 Studio 플러그인이 구조만 보내고 원문은 보내지 않습니다. Studio에서 직접 열어 주세요.</p>
        </div>
      )}
      {state.kind === 'ready' && source !== null && (
        <pre className="source-code" tabIndex={0}>
          <code>
            {lines.map((tokens, n) => (
              <span className="source-line" key={n}>
                <span className="source-no" aria-hidden>
                  {n + 1}
                </span>
                <span className="source-text">
                  {tokens.length === 0
                    ? ' '
                    : tokens.map(([kind, text], t) =>
                        kind === 'plain' ? (
                          text
                        ) : (
                          <span key={t} className={`tok-${kind}`}>
                            {text}
                          </span>
                        ),
                      )}
                </span>
              </span>
            ))}
          </code>
        </pre>
      )}
    </section>
  )
}
