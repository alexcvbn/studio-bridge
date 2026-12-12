import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, ChevronUp, ImagePlus, MessagesSquare, SquareArrowOutUpRight } from 'lucide-react'
import { AuthedImage } from '../../shared/AuthedImage'
import { Splitter } from '../../shared/Splitter'
import { initials, timeText, useMe } from '../../shared/me'
import { imagesFrom, uploadImage } from '../../shared/uploads'
import { markRead, promote, sendMessage, useChat, useUnread } from './chatStore'

/**
 * 에디터 아래의 채팅 패널. 접으면 한 줄, 펼치면 기록이 보인다.
 * 접든 펼치든 입력칸은 같은 자리의 같은 요소라 치던 글과 포커스가 그대로 남는다.
 * 캔버스마다 따로 저장되고, 지금 보는(또는 마지막으로 본) 캔버스의 채팅이 나온다.
 */
export function ChatStrip({ canvasId, canvasName }: { canvasId: string; canvasName: string }) {
  const me = useMe()
  const messages = useChat(canvasId)
  const unread = useUnread(canvasId, messages, me.name || '이름 없음')
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [raised, setRaised] = useState<string | null>(null)
  const log = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const last = messages.at(-1)

  // 글이 길어지면 입력칸이 늘어난다 (최대 높이는 CSS에서 막는다)
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text, open])

  // 펼쳐 둔 동안에는 새 메시지가 오면 맨 아래로 내리고 읽은 것으로 친다.
  useEffect(() => {
    if (!open) return
    if (log.current) log.current.scrollTop = log.current.scrollHeight
    if (last) markRead(canvasId, last.at)
  }, [open, last, canvasId])

  const send = () => {
    if (text.trim() === '' || busy) return
    sendMessage(canvasId, text)
    setText('')
    setOpen(true)
  }

  const sendImages = async (files: File[]) => {
    setBusy(true)
    setError(null)
    try {
      for (const [index, file] of files.entries()) {
        const up = await uploadImage(file)
        sendMessage(canvasId, index === 0 ? text : '', up.fileId)
      }
      setText('')
      setOpen(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : '사진을 올리지 못했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="chat" data-open={open || undefined} aria-label={`${canvasName} 채팅`}>
      {open && (
        <Splitter
          className="split-chat"
          axis="y"
          invert
          label="채팅 높이"
          storageKey="chat"
          cssVar="--chat-h"
          target={() => document.querySelector<HTMLElement>('.chat')}
          measure={() => document.querySelector('.chat-log')?.getBoundingClientRect().height ?? 240}
          min={100}
          max={() => window.innerHeight - 280}
        />
      )}
      <button type="button" className="chat-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MessagesSquare />
        <b>채팅</b>
        <span>{canvasName}</span>
        {unread > 0 && !open && <em>{unread}</em>}
        {open ? <ChevronDown className="chat-chevron" /> : <ChevronUp className="chat-chevron" />}
      </button>
      {!open && (
        <p className="chat-preview" onClick={() => setOpen(true)}>
          {last ? (
            <>
              <b>{last.author.name}</b> {last.text || '사진'}
            </>
          ) : (
            '아직 메시지가 없습니다'
          )}
        </p>
      )}
      {open && (
        <div className="chat-log" ref={log}>
          {messages.length === 0 && <p className="chat-empty">'{canvasName}' 캔버스의 채팅입니다. 첫 메시지를 남겨 보세요.</p>}
          {messages.map((m) => (
            <article key={m.id} className="chat-msg" data-mine={m.author.name === (me.name || '이름 없음') || undefined}>
              <span className="avatar" style={{ background: m.author.color }}>
                {initials(m.author.name)}
              </span>
              <div>
                <header>
                  <b>{m.author.name}</b>
                  <time>{timeText(m.at)}</time>
                  <button
                    type="button"
                    className="chat-raise"
                    title="이 메시지를 캔버스에 코멘트(사진은 사진)로 올립니다"
                    onClick={() => {
                      promote(m)
                      setRaised(m.id)
                    }}
                  >
                    <SquareArrowOutUpRight /> {raised === m.id ? '올렸습니다' : '캔버스로 올리기'}
                  </button>
                </header>
                {m.text && <p>{m.text}</p>}
                {m.image && <AuthedImage fileId={m.image} alt={`${m.author.name} 님이 보낸 사진`} className="chat-img" />}
              </div>
            </article>
          ))}
        </div>
      )}
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <button type="button" className="icon" title="사진 보내기 (붙여넣기도 됩니다)" aria-label="사진 보내기" disabled={busy} onClick={() => fileInput.current?.click()}>
          <ImagePlus />
        </button>
        <textarea
          ref={box}
          rows={1}
          value={text}
          placeholder={busy ? '사진을 올리는 중…' : '메시지 입력 (줄바꿈은 Shift+Enter)'}
          maxLength={2000}
          aria-label="메시지"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter는 보내기. 한글 조합 중에 누른 Enter는 글자 확정이라 보내지 않는다 (229는 Safari의 조합 중 신호)
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            send()
          }}
          onPaste={(e) => {
            const images = imagesFrom(e.clipboardData)
            if (images.length === 0) return
            e.preventDefault()
            void sendImages(images)
          }}
        />
        <button type="submit" className="primary chat-send" title="보내기 (Enter)" aria-label="보내기" disabled={text.trim() === '' || busy}>
          <ArrowUp />
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length > 0) void sendImages(files)
          }}
        />
      </form>
      {error && (
        <p className="chat-error" role="alert" onClick={() => setError(null)}>
          {error}
        </p>
      )}
    </section>
  )
}
