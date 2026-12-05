import { useEffect, useState } from 'react'
import { imageSrc } from './uploads'

/** 서버에 올린 사진을 보여준다. 팀 키가 필요한 서버에서도 보이게 직접 받아 온다. */
export function AuthedImage({ fileId, alt, className }: { fileId: string; alt: string; className?: string }) {
  const [state, setState] = useState<{ id: string; src: string | null; failed: boolean }>({
    id: fileId,
    src: null,
    failed: false,
  })

  useEffect(() => {
    let alive = true
    imageSrc(fileId).then(
      (src) => alive && setState({ id: fileId, src, failed: false }),
      () => alive && setState({ id: fileId, src: null, failed: true }),
    )
    return () => {
      alive = false
    }
  }, [fileId])

  const current = state.id === fileId ? state : { src: null, failed: false }
  if (current.failed) return <div className={`img-missing ${className ?? ''}`}>사진을 불러오지 못했습니다</div>
  if (!current.src) return <div className={`img-loading ${className ?? ''}`} />
  return <img className={className} src={current.src} alt={alt} draggable={false} />
}
