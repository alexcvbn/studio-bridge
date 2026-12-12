import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, FolderTree, Pencil, Plus, StickyNote, Trash2 } from 'lucide-react'
import { Splitter } from '../../shared/Splitter'
import { useSynced } from '../../shared/sync'
import { usePeers } from '../../shared/me'
import { deleteChatOf } from '../chat/chatStore'
import { unlinkCanvasEverywhere, useGroups } from '../code/groups'
import { Board } from './Board'
import { addCanvas, deleteCanvas, itemsOf, moveCanvas, renameCanvas, useCanvases } from './store'

/** 기획방: 왼쪽에 캔버스 목록, 오른쪽에 고른 캔버스. */
export function PlanTab({
  canvasId,
  onOpenCanvas,
  onOpenGroup,
}: {
  canvasId: string | null
  onOpenCanvas: (id: string) => void
  onOpenGroup: (id: string) => void
}) {
  const canvases = useCanvases()
  const groups = useGroups()
  const peers = usePeers()
  const synced = useSynced()
  const [renaming, setRenaming] = useState<string | null>(null)
  const current = canvases.find((c) => c.id === canvasId) ?? null
  const linked = current ? groups.filter((g) => g.canvases.includes(current.id)) : []

  const remove = (id: string, name: string) => {
    const count = itemsOf(id).length
    const detail = count > 0 ? `항목 ${count}개와 이 캔버스의 채팅이 함께 지워집니다.` : '이 캔버스의 채팅도 함께 지워집니다.'
    if (!confirm(`'${name}' 캔버스를 지울까요?\n${detail} 되돌릴 수 없습니다.`)) return
    deleteCanvas(id, () => {
      deleteChatOf(id)
      unlinkCanvasEverywhere(id)
    })
  }

  return (
    <div className="plan">
      <aside className="sidebar canvas-list" aria-label="캔버스 목록">
        <header>
          <h2>캔버스</h2>
          <button
            className="icon"
            title="캔버스 추가"
            aria-label="캔버스 추가"
            onClick={() => {
              const id = addCanvas(`캔버스 ${canvases.length + 1}`)
              onOpenCanvas(id)
              setRenaming(id)
            }}
          >
            <Plus />
          </button>
        </header>
        <ul>
          {canvases.map((canvas, index) => {
            const here = peers.filter((p) => p.tab === 'plan' && p.canvas === canvas.id)
            return (
              <li key={canvas.id} data-current={canvas.id === canvasId || undefined}>
                {renaming === canvas.id ? (
                  <input
                    autoFocus
                    defaultValue={canvas.name}
                    maxLength={40}
                    aria-label="캔버스 이름"
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => {
                      renameCanvas(canvas.id, e.target.value)
                      setRenaming(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return
                      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                    }}
                  />
                ) : (
                  <button className="canvas-name" onClick={() => onOpenCanvas(canvas.id)} onDoubleClick={() => setRenaming(canvas.id)}>
                    <StickyNote aria-hidden />
                    <span>{canvas.name}</span>
                    {here.map((p) => (
                      <i key={p.clientId} className="dot" style={{ background: p.user.color }} title={`${p.user.name} 님이 보는 중`} />
                    ))}
                  </button>
                )}
                {canvas.id === canvasId && renaming !== canvas.id && (
                  <div className="canvas-actions">
                    <button className="icon" title="이름 바꾸기" aria-label="이름 바꾸기" onClick={() => setRenaming(canvas.id)}>
                      <Pencil />
                    </button>
                    <button className="icon" title="위로" aria-label="위로" disabled={index === 0} onClick={() => moveCanvas(canvas.id, -1)}>
                      <ArrowUp />
                    </button>
                    <button className="icon" title="아래로" aria-label="아래로" disabled={index === canvases.length - 1} onClick={() => moveCanvas(canvas.id, 1)}>
                      <ArrowDown />
                    </button>
                    <button className="icon danger" title="캔버스 삭제" aria-label="캔버스 삭제" disabled={canvases.length <= 1} onClick={() => remove(canvas.id, canvas.name)}>
                      <Trash2 />
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </aside>
      <Splitter
        className="split-side"
        axis="x"
        label="왼쪽 목록 너비"
        storageKey="side.plan"
        cssVar="--side"
        target={() => document.querySelector<HTMLElement>('.app')}
        measure={() => document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 0}
        min={180}
        max={() => Math.min(520, window.innerWidth * 0.45)}
      />

      <section className="editor plan-main">
        {current ? (
          <>
            <div className="editor-tabs" role="tablist" aria-label="캔버스">
              {canvases.map((canvas) => (
                <button key={canvas.id} role="tab" aria-selected={canvas.id === current.id} onClick={() => onOpenCanvas(canvas.id)}>
                  <StickyNote aria-hidden />
                  <span>{canvas.name}</span>
                  {peers
                    .filter((p) => p.tab === 'plan' && p.canvas === canvas.id)
                    .map((p) => (
                      <i key={p.clientId} className="dot" style={{ background: p.user.color }} title={`${p.user.name} 님이 보는 중`} />
                    ))}
                </button>
              ))}
            </div>
            <div className="crumbs">
              <span>기획방</span>
              <ChevronRight aria-hidden />
              <b>{current.name}</b>
              {linked.length > 0 && (
                <span className="crumbs-side">
                  <FolderTree aria-hidden /> 연결된 코드
                  {linked.map((group) => (
                    <button key={group.id} className="chip" onClick={() => onOpenGroup(group.id)} title="코드 트리에서 이 묶음 보기">
                      <i className="dot" style={{ background: group.color }} />
                      {group.name}
                    </button>
                  ))}
                </span>
              )}
            </div>
            <div className="editor-body">
              <Board key={current.id} canvasId={current.id} />
            </div>
          </>
        ) : (
          <p className="plan-wait">{synced ? '왼쪽에서 캔버스를 고르거나 새로 만드세요.' : '기획방을 불러오는 중…'}</p>
        )}
      </section>
    </div>
  )
}
