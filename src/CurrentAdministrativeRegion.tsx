import { useId, useState } from 'react'
import { lookupCurrentAdministrativeRegion } from './kakaoAdministrativeRegion'

export default function CurrentAdministrativeRegion() {
  const privacyId = useId()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  async function checkLocation() {
    setStatus('위치를 확인하는 중입니다.')
    setBusy(true)
    try {
      setStatus(await lookupCurrentAdministrativeRegion(import.meta.env.VITE_KAKAO_MAP_API_KEY))
    } catch {
      setStatus('위치 확인 불가')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="current-administrative-region">
      <div>
        <span role="status">현재 위치{status && ` · ${status}`}</span>
        <button type="button" className="region-retry" disabled={busy}
          onClick={checkLocation} aria-describedby={privacyId}>
          {status && !busy ? '위치 다시 확인' : '위치 확인'}
        </button>
      </div>
      <p id={privacyId} className="weather-note">행정동 확인을 위해 현재 좌표를 카카오맵에 전송합니다. 조회한 위치는 화면에만 표시됩니다.</p>
    </div>
  )
}
