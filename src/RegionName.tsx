import { useRegionName } from './regions'
import { parseDiaryCoordinates } from './weather'
import type { Coordinates } from './weather'

export function RegionName({ coordinates }: { coordinates: Coordinates }) {
  const region = useRegionName(coordinates)
  return (
    <>
      <span aria-live="polite">{region.label}</span>
      {region.failed && <button type="button" className="region-retry" onClick={region.retry}>다시 조회</button>}
    </>
  )
}

export function DiaryPlaceName({ place }: { place: string }) {
  const coordinates = parseDiaryCoordinates(place)
  return coordinates ? <RegionName coordinates={coordinates} /> : place || '—'
}
