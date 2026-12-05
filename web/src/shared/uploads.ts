import { apiFetch, getTeamKey } from './connection'

/**
 * 사진은 서버에 따로 올리고, 실시간 문서에는 file_id만 넣는다.
 * 그래서 사진 항목을 옮길 때 위치 숫자만 가고 사진은 다시 보내지 않는다.
 */

const BASE = '/api/projects/studio-bridge/uploads'
const MAX_SIDE = 1600

export interface Uploaded {
  fileId: string
  width: number
  height: number
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('이미지를 읽지 못했습니다.'))
    }
    img.src = url
  })
}

/** 긴 변이 1600px를 넘으면 줄인다. GIF는 움직임을 지키려고 그대로 둔다. */
async function shrink(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const img = await loadImage(file)
  const { naturalWidth: w, naturalHeight: h } = img
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  if (file.type === 'image/gif' || (scale === 1 && file.size < 1024 * 1024)) {
    return { blob: file, width: w, height: h }
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86))
  return { blob: blob ?? file, width: canvas.width, height: canvas.height }
}

export async function uploadImage(file: Blob): Promise<Uploaded> {
  if (!file.type.startsWith('image/')) throw new Error('이미지 파일만 올릴 수 있습니다.')
  const { blob, width, height } = await shrink(file)
  let res: Response
  try {
    res = await apiFetch(BASE, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type } })
  } catch {
    throw new Error('서버에 연결하지 못해 사진을 올리지 못했습니다.')
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.detail?.message ?? `사진을 올리지 못했습니다. (${res.status})`)
  return { fileId: body.file_id, width, height }
}

// 공유 모드에서는 <img>가 팀 키 헤더를 붙일 수 없어, 직접 받아 온 뒤 브라우저 안의 주소로 보여준다.
const cache = new Map<string, Promise<string>>()

export function imageSrc(fileId: string): Promise<string> {
  const direct = `${BASE}/${encodeURIComponent(fileId)}`
  if (!getTeamKey()) return Promise.resolve(direct)
  let hit = cache.get(fileId)
  if (!hit) {
    hit = apiFetch(direct).then(async (res) => {
      if (!res.ok) throw new Error(String(res.status))
      return URL.createObjectURL(await res.blob())
    })
    hit.catch(() => cache.delete(fileId))
    cache.set(fileId, hit)
  }
  return hit
}

/** 붙여넣기·끌어다 놓기에서 이미지 파일만 골라낸다. */
export function imagesFrom(data: DataTransfer | null): File[] {
  if (!data) return []
  return [...data.files].filter((f) => f.type.startsWith('image/'))
}
