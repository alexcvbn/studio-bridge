import { useEffect, useState, type FormEvent } from 'react'
import { desktop, type ServerAddress } from './desktop'

/**
 * 설정 창의 "서버 주소" 칸. 데스크톱 앱 안에서만 보인다.
 * 브라우저에서는 연 주소가 곧 서버라 필요 없다. 앱은 어느 서버에 붙을지 여기서 정한다.
 */
export function ServerAddressForm() {
  const server = desktop()?.server
  const [saved, setSaved] = useState<ServerAddress | null>(null)
  const [apiUrl, setApiUrl] = useState('')
  const [syncUrl, setSyncUrl] = useState('')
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
        setApiUrl(now.apiUrl)
        setSyncUrl(now.syncUrl)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [server])

  if (!server || !saved) return null

  const lockedAll = Boolean(saved.locked?.apiUrl && saved.locked?.syncUrl)
  const changed = apiUrl.trim() !== saved.apiUrl || syncUrl.trim() !== saved.syncUrl

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await server.set({ apiUrl, syncUrl })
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
    <>
      <h4>서버 주소</h4>
      <p>
        팀 서버에 붙으려면 서버를 켠 사람에게 받은 주소를 넣습니다. 비워 두면 이 PC의 서버를 씁니다.
      </p>
      <form className="settings-key" onSubmit={(e) => void submit(e)}>
        <label>
          <input
            aria-label="서버 주소"
            value={apiUrl}
            disabled={saved.locked?.apiUrl}
            placeholder="http://127.0.0.1:8000"
            spellCheck={false}
            onChange={(e) => {
              setApiUrl(e.target.value)
              setError(null)
            }}
          />
        </label>
        <label>
          <input
            aria-label="실시간 주소"
            value={syncUrl}
            disabled={saved.locked?.syncUrl}
            placeholder="ws://127.0.0.1:1234"
            spellCheck={false}
            onChange={(e) => {
              setSyncUrl(e.target.value)
              setError(null)
            }}
          />
        </label>
        <button type="submit" disabled={busy || lockedAll || !changed}>
          {busy ? '다시 시작하는 중…' : '저장하고 다시 시작'}
        </button>
      </form>
      {(saved.locked?.apiUrl || saved.locked?.syncUrl) && (
        <p className="settings-note">앱을 켤 때 주소를 정해 두어서 여기서는 바꿀 수 없는 칸이 있습니다.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
