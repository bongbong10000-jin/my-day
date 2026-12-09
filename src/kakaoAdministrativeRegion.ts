import { locate, type Coordinates } from './weather.ts'

type Region = {
  region_type: string
  region_1depth_name: string
  region_2depth_name: string
  region_3depth_name: string
}

type Services = {
  Status: { OK: string; ZERO_RESULT: string }
  Places: new () => {
    keywordSearch(query: string, callback: (places: KakaoPlaceResult[], status: string) => void): void
  }
  Geocoder: new () => {
    coord2RegionCode(x: number, y: number, callback: (regions: Region[], status: string) => void): void
  }
}

type KakaoPlaceResult = {
  id: string
  place_name: string
  road_address_name: string
  address_name: string
  x: string
  y: string
}

export type KakaoPlace = { id: string; name: string; address: string; coordinates?: Coordinates }

type LatLng = { getLat(): number; getLng(): number }
type MapInstance = {
  addControl(control: object, position: number): void
  removeControl(control: object): void
  getCenter(): LatLng
  setCenter(center: LatLng): void
  relayout(): void
}
type Marker = { setMap(map: MapInstance | null): void }
type KakaoMaps = {
  load(callback: () => void): void
  services?: Services
  LatLng: new (latitude: number, longitude: number) => LatLng
  Map: new (container: HTMLElement, options: { center: LatLng; level: number; keyboardShortcuts: boolean }) => MapInstance
  Marker: new (options: { map: MapInstance; position: LatLng; clickable: boolean; title: string }) => Marker
  InfoWindow: new (options: { content: HTMLElement; removable: boolean }) => {
    open(map: MapInstance, marker: Marker): void
    close(): void
  }
  ZoomControl: new () => object
  ControlPosition: { TOPRIGHT: number }
  event: {
    addListener(marker: Marker, type: 'click', callback: () => void): void
    removeListener(marker: Marker, type: 'click', callback: () => void): void
  }
}
type LoadedKakaoMaps = KakaoMaps & { services: Services }

const timeout = 10_000
let sdk: Promise<LoadedKakaoMaps> | undefined
let currentLookup: Promise<string> | undefined
const coordinateLookups = new Map<string, Promise<string>>()

export function formatAdministrativeRegion(regions: Region[]) {
  const region = regions.find(({ region_type }) => region_type === 'H')
  if (!region) return ''
  const province = region.region_1depth_name?.trim()
  const district = region.region_2depth_name?.trim()
  const town = region.region_3depth_name?.trim()
  if (!province || !town || (!district && province !== '세종특별자치시')) return ''
  return [province, district, town].filter(Boolean).join(' ')
}

function loadKakaoMaps(key: string) {
  if (sdk) return sdk
  sdk = new Promise<LoadedKakaoMaps>((resolve, reject) => {
    const script = document.createElement('script')
    const url = new URL('https://dapi.kakao.com/v2/maps/sdk.js')
    url.search = new URLSearchParams({ appkey: key, libraries: 'services', autoload: 'false' }).toString()
    script.src = url.href
    script.async = true

    const timer = window.setTimeout(fail, timeout)
    function fail() {
      window.clearTimeout(timer)
      script.remove()
      reject(new Error('Kakao Maps SDK unavailable'))
    }

    script.onerror = fail
    script.onload = () => {
      const maps = (window as Window & { kakao?: { maps: KakaoMaps } }).kakao?.maps
      if (!maps?.load) return fail()
      maps.load(() => {
        if (!maps.services?.Geocoder) return fail()
        window.clearTimeout(timer)
        resolve(maps as LoadedKakaoMaps)
      })
    }
    document.head.append(script)
  }).catch((error) => {
    sdk = undefined
    throw error
  })
  return sdk
}

export function lookupAdministrativeRegion({ longitude, latitude }: Coordinates, key: string | undefined) {
  if (!key?.trim()) return Promise.reject(new Error('Kakao Maps JavaScript key missing'))
  const coordinateKey = `${longitude},${latitude}`
  const existing = coordinateLookups.get(coordinateKey)
  if (existing) return existing

  const request = loadKakaoMaps(key.trim()).then(({ services }) => {
    const geocoder = new services.Geocoder()
    return new Promise<string>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Kakao region lookup timed out')), timeout)
      try {
        geocoder.coord2RegionCode(longitude, latitude, (regions, status) => {
          window.clearTimeout(timer)
          const name = status === services.Status.OK && Array.isArray(regions)
            ? formatAdministrativeRegion(regions) : ''
          if (name) resolve(name)
          else reject(new Error('Administrative region unavailable'))
        })
      } catch (error) {
        window.clearTimeout(timer)
        reject(error)
      }
    })
  }).finally(() => coordinateLookups.delete(coordinateKey))
  coordinateLookups.set(coordinateKey, request)
  return request
}

export function lookupCurrentAdministrativeRegion(key: string | undefined) {
  if (currentLookup) return currentLookup
  if (!key?.trim()) return Promise.reject(new Error('Kakao Maps JavaScript key missing'))
  currentLookup = locate().then((coordinates) => lookupAdministrativeRegion(coordinates, key))
    .finally(() => { currentLookup = undefined })
  return currentLookup
}

export async function searchKakaoPlaces(query: string, key: string | undefined): Promise<KakaoPlace[]> {
  const keyword = query.trim()
  if (!keyword) return []
  if (!key?.trim()) throw new Error('Kakao Maps JavaScript key missing')
  const { services } = await loadKakaoMaps(key.trim())
  const places = new services.Places()

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Kakao place search timed out')), timeout)
    try {
      places.keywordSearch(keyword, (results, status) => {
        window.clearTimeout(timer)
        if (status === services.Status.ZERO_RESULT) {
          resolve([])
        } else if (status === services.Status.OK && Array.isArray(results)) {
          resolve(results.filter((place) => place.id && place.place_name).map((place) => {
            const latitude = Number(place.y?.trim() || NaN)
            const longitude = Number(place.x?.trim() || NaN)
            const coordinates = Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
              ? { latitude, longitude } : undefined
            return {
              id: place.id,
              name: place.place_name,
              address: place.road_address_name || place.address_name,
              coordinates,
            }
          }))
        } else {
          reject(new Error('Kakao place search failed'))
        }
      })
    } catch (error) {
      window.clearTimeout(timer)
      reject(error)
    }
  })
}

export async function showKakaoPlaceMap(container: HTMLElement, place: KakaoPlace, key: string | undefined, signal: AbortSignal) {
  if (!place.coordinates || !key?.trim()) throw new Error('Kakao place map unavailable')
  const maps = await loadKakaoMaps(key.trim())
  signal.throwIfAborted()
  const { latitude, longitude } = place.coordinates
  const center = new maps.LatLng(latitude, longitude)
  const map = new maps.Map(container, { center, level: 3, keyboardShortcuts: true })
  const zoom = new maps.ZoomControl()
  map.addControl(zoom, maps.ControlPosition.TOPRIGHT)
  const marker = new maps.Marker({ map, position: center, clickable: true, title: place.name })
  const content = document.createElement('div')
  content.className = 'diary-place-map-label'
  content.textContent = place.name
  const info = new maps.InfoWindow({ content, removable: true })
  const openLabel = () => info.open(map, marker)
  maps.event.addListener(marker, 'click', openLabel)
  const resize = new ResizeObserver(() => {
    if (!container.clientWidth || !container.clientHeight) return
    const previousCenter = map.getCenter()
    map.relayout()
    map.setCenter(previousCenter)
  })
  resize.observe(container)
  signal.addEventListener('abort', () => {
    resize.disconnect()
    maps.event.removeListener(marker, 'click', openLabel)
    info.close()
    marker.setMap(null)
    map.removeControl(zoom)
    container.replaceChildren()
  }, { once: true })
}
