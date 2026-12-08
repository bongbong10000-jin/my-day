import { useState } from 'react'
import { useRegionName } from './regions'
import { parseDiaryCoordinates } from './weather'
import type { Coordinates } from './weather'

export function RegionName({ coordinates, guest = false, home = false, interactive = true }: {
  coordinates: Coordinates; guest?: boolean; home?: boolean; interactive?: boolean
}) {
  const region = useRegionName(coordinates, home ? 'home' : 'diary', guest)
  return (
    <>
      <span aria-live="polite">{region.label}</span>
      {interactive && region.canRetry && <button type="button" className="region-retry" onClick={region.retry}>다시 조회</button>}
    </>
  )
}

export function DiaryPlaceName({ place, approved = false, interactive = true }: {
  place: string; approved?: boolean; interactive?: boolean
}) {
  const [approvedPlace, setApprovedPlace] = useState<string>()
  const coordinates = parseDiaryCoordinates(place)
  if (!coordinates) return place || '—'
  if (approved || approvedPlace === place) return <RegionName coordinates={coordinates} interactive={interactive} />
  return interactive ? <button type="button" className="region-retry" onClick={() => setApprovedPlace(place)}>지역명 조회</button> : '—'
}
