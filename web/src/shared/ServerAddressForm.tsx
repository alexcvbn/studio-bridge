import { useEffect, useState, type FormEvent } from 'react'
import { Server } from 'lucide-react'
import { desktop, type ServerAddress } from './desktop'

/**
 * 설정 창의 "서버 주소" 칸. 데스크톱 앱 안에서만 보인다.
 * 브라우저에서는 연 주소가 곧 서버라 필요 없다. 앱은 어느 컴퓨터의 서버에 붙을지 여기서 정한다.
 * 주소 하나만 받는다. 인터넷 주소(https)는 그대로 쓰고, IP면 서버(8000번)와 실시간(1234번) 주소를 앱이 만든다.
 */
export function ServerAddressForm() {
  const server = desktop()?.server
  const [saved, setSaved] = useState<ServerAddress | null>(null)
  const [host, setHost] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!server) return
    let alive = true
    void server
      .get()
      .then((now) => {
        if (!alive) return
        setSaved(now)
        setHost(now.host ?? '')
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [server])

  if (!server || !saved) return null

  const changed = host.trim() !== (saved.host ?? '')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await server.set(host)
      if (result.error) {
        setError(result.error)
        setBusy(false)
      }
      // 성공하면 앱이 다시 켜진다. 그때까지 버튼을 잠가 둔다.
    } catch {
      setError('저장하지 못했습니다.')
      setBusy(false)
    }
  }

  return (
    <div className="settings-sub settings-sub-divider">
      <div className="settings-card-head">
        <Server aria-hidden />
        <h4>서버 주소</h4>
        <span className="settings-tag">{!saved.host ? '이 PC' : saved.host === saved.teamHost ? '팀 서버' : '원격 · 다른 서버'}</span>
      </div>
      <p className="settings-desc">
        처음에는 팀 서버에 연결합니다. 다른 서버는 알려 받은 주소를 넣고, 비우면 이 PC에서 켠 서버에 연결합니다.
      </p>
      <form className="settings-key" onSubmit={(e) => void submit(e)}>
        <label>
          <input
            className="settings-mono-input"
            aria-label="서버 주소"
            value={host}
            disabled={saved.locked}
            placeholder="https://….trycloudflare.com 또는 IP"
            spellCheck={false}
            autoCapitalize="off"
            onChange={(e) => {
              setHost(e.target.value)
              setError(null)
            }}
          />
        </label>
        <div className="settings-btn-row">
          <button type="submit" className="primary" disabled={busy || saved.locked || !changed}>
            {busy ? '다시 시작하는 중…' : '저장하고 다시 시작'}
          </button>
          {saved.teamHost && host.trim() !== saved.teamHost && (
            <button type="button" disabled={busy || saved.locked} onClick={() => setHost(saved.teamHost ?? '')}>
              팀 서버 주소 넣기
            </button>
          )}
        </div>
      </form>
      {saved.locked && <p className="settings-note">앱을 켤 때 주소를 정해 두어서 여기서는 바꿀 수 없습니다.</p>}
      {error && (
        <p className="settings-alert" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
