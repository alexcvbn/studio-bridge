import { memo, useContext, useState, type CSSProperties } from 'react'
import type { Node, NodeProps } from '@xyflow/react'
import { Check } from 'lucide-react'
import { AuthedImage } from '../../shared/AuthedImage'
import { getMe, initials, timeText } from '../../shared/me'
import { BoardContext } from './boardContext'
import { addReply, getItem, INKS, live, patchItem, removeItems, typing, type Item } from './store'

export type ItemNodeType = Node<{ item: Item }, 'item'>

/** 두 번 눌러 고치는 글. 고치는 동안 약 0.3초마다 다른 사람에게 보낸다. */
function Editable({
  value,
  editing,
  placeholder,
  className,
  style,
  onInput,
  onDone,
}: {
  value: string
  editing: boolean
  placeholder: string
  className: string
  style?: CSSProperties
  onInput: (text: string, el: HTMLElement) => void
  onDone: () => void
}) {
  if (!editing) {
    return (
      <div key="view" className={className} style={style} data-empty={value === '' || undefined}>
        {value || placeholder}
      </div>
    )
  }
  return (
    <div
      // 보기용과 다른 요소로 새로 만든다. 같은 요소를 다시 쓰면 두 번째로 고칠 때 준비가 건너뛰어진다.
      key="edit"
      // 처음 한 번만 내용을 넣고 커서를 끝에 둔다. 그 뒤로는 브라우저가 내용을 가진다(한글 조합이 끊기지 않게).
      ref={(el) => {
        if (!el || el.dataset.ready) return
        el.dataset.ready = '1'
        el.textContent = value
        // 방금 만든 항목은 크기를 재기 전까지 잠깐 숨겨져 있어 바로 잡히지 않는다. 보일 때까지 몇 번 다시 잡는다.
        const focus = (tries: number) => {
          if (!el.isConnected) return
          el.focus()
          if (document.activeElement !== el) {
            if (tries > 0) requestAnimationFrame(() => focus(tries - 1))
            return
          }
          const range = document.createRange()
          range.selectNodeContents(el)
          range.collapse(false)
          const selection = getSelection()
          selection?.removeAllRanges()
          selection?.addRange(range)
        }
        focus(20)
      }}
      className={`${className} nodrag nopan nowheel editing`}
      style={style}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      onInput={(e) => onInput(e.currentTarget.innerText.replace(/\n$/, ''), e.currentTarget)}
      onBlur={onDone}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') e.currentTarget.blur()
      }}
    />
  )
}

function ShapeBackground({ item }: { item: Item }) {
  const fill = item.color || '#ffffff'
  // 마름모만 선으로 그린다. 나머지는 테두리와 둥근 모서리로 충분하다.
  if (item.shape === 'diamond') {
    return (
      <svg className="it-shape-bg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <polygon points="50,1 99,50 50,99 1,50" fill={fill} stroke="#25221e" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
    )
  }
  return <div className="it-shape-bg" data-shape={item.shape ?? 'rect'} style={{ background: fill }} />
}

function CommentCard({ item, editing, onInput, onDone }: { item: Item; editing: boolean } & Pick<Parameters<typeof Editable>[0], 'onInput' | 'onDone'>) {
  const [draft, setDraft] = useState('')
  const author = item.author ?? { name: '이름 없음', color: '#948c7f' }
  const send = () => {
    addReply(item.id, getMe(), draft)
    setDraft('')
  }
  return (
    <div className="cm" style={{ background: item.color || '#fff3bf' }} data-resolved={item.resolved || undefined}>
      <header>
        <span className="avatar" style={{ background: author.color }}>
          {initials(author.name)}
        </span>
        <b>{author.name}</b>
        <time>{item.at ? timeText(item.at) : ''}</time>
        <button
          type="button"
          className="cm-resolve nodrag"
          aria-pressed={item.resolved === true}
          title={item.resolved ? '다시 열기' : '해결됨으로 접기'}
          onClick={() => patchItem(item.id, { resolved: !item.resolved })}
        >
          <Check /> {item.resolved ? '해결됨' : '해결'}
        </button>
      </header>
      <Editable
        className="cm-text"
        value={item.text}
        editing={editing}
        placeholder="두 번 눌러 코멘트를 쓰세요"
        onInput={onInput}
        onDone={onDone}
      />
      {!item.resolved && (
        <>
          {(item.replies ?? []).map((reply) => (
            <div className="cm-reply" key={reply.id}>
              <span className="avatar small" style={{ background: reply.author.color }}>
                {initials(reply.author.name)}
              </span>
              <p>
                <b>{reply.author.name}</b> <time>{timeText(reply.at)}</time>
                <br />
                {reply.text}
              </p>
            </div>
          ))}
          <input
            className="cm-input nodrag nopan"
            value={draft}
            placeholder="답글 달기"
            maxLength={500}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              // 한글을 조합하는 중의 Enter는 보내기가 아니다.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) send()
            }}
          />
        </>
      )}
    </div>
  )
}

function ItemNodeView({ id, data, selected }: NodeProps<ItemNodeType>) {
  const { item } = data
  const { editingId, setEditingId } = useContext(BoardContext)
  const editing = editingId === id

  const onInput = (text: string, el: HTMLElement) => {
    typing.patch(id, { text })
    // 텍스트 상자는 글이 넘치면 아래로 늘어난다.
    if (item.type === 'text' && el.scrollHeight > item.h + 1) live.patch(id, { h: el.scrollHeight })
  }
  const onDone = () => {
    typing.flush()
    live.flush()
    setEditingId(null)
    // 아무것도 쓰지 않은 텍스트 상자는 남기지 않는다.
    const latest = getItem(id)
    if (latest?.type === 'text' && latest.text.trim() === '') removeItems([id])
  }

  const startEdit = () => {
    if (item.type !== 'image') setEditingId(id)
  }

  let body
  if (item.type === 'text') {
    body = (
      <Editable
        className="it-text"
        style={{ fontSize: item.size ?? 18, color: item.color || INKS[0] }}
        value={item.text}
        editing={editing}
        placeholder="글을 입력하세요"
        onInput={onInput}
        onDone={onDone}
      />
    )
  } else if (item.type === 'shape') {
    body = (
      <>
        <ShapeBackground item={item} />
        <Editable
          className="it-shape-text"
          value={item.text}
          editing={editing}
          placeholder=""
          onInput={onInput}
          onDone={onDone}
        />
      </>
    )
  } else if (item.type === 'image') {
    body = item.image ? <AuthedImage fileId={item.image} alt="캔버스에 올린 사진" className="it-img" /> : null
  } else if (item.type === 'comment') {
    body = <CommentCard item={item} editing={editing} onInput={onInput} onDone={onDone} />
  } else {
    body = (
      <div className="sec" style={{ background: `${item.color || '#e9e5dc'}66`, borderColor: '#25221e33' }}>
        <Editable
          className="sec-label"
          value={item.text}
          editing={editing}
          placeholder="구역 이름"
          onInput={onInput}
          onDone={onDone}
        />
      </div>
    )
  }

  return (
    <div
      className={`it it-${item.type}`}
      data-selected={selected || undefined}
      style={{ transform: item.rot ? `rotate(${item.rot}deg)` : undefined }}
      onDoubleClick={startEdit}
    >
      {body}
    </div>
  )
}

export const ItemNode = memo(ItemNodeView)
