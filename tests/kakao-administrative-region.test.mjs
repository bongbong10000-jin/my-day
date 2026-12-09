import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatAdministrativeRegion, lookupCurrentAdministrativeRegion, searchKakaoPlaces, showKakaoPlaceMap } from '../src/kakaoAdministrativeRegion.ts'

function region(province, district, town, type = 'H') {
  return { region_type: type, region_1depth_name: province, region_2depth_name: district, region_3depth_name: town }
}

test('uses the administrative region and its administrative levels', () => {
  assert.equal(formatAdministrativeRegion([
    region('서울특별시', '성동구', '성수동1가', 'B'),
    { ...region('서울특별시', '성동구', '성수1가제1동'), address_name: '상세 주소' },
  ]), '서울특별시 성동구 성수1가제1동')
  assert.equal(formatAdministrativeRegion([region('경기도', '양평군', '양서면')]), '경기도 양평군 양서면')
  assert.equal(formatAdministrativeRegion([region('경기도', '가평군', '가평읍')]), '경기도 가평군 가평읍')
  assert.equal(formatAdministrativeRegion([region('세종특별자치시', '', '조치원읍')]), '세종특별자치시 조치원읍')
  assert.equal(formatAdministrativeRegion([region('서울특별시', '성동구', '성수동1가', 'B')]), '')
})

test('shares pending location requests and can retry after denial', async (t) => {
  let denied = true
  let scriptLoads = 0
  let lookups = 0
  let click
  let resize
  const maps = []
  const markers = []
  const labels = []
  const getCurrentPosition = t.mock.fn((resolve, reject) => {
    if (denied) reject({ code: 1 })
    else resolve({ coords: { longitude: 127, latitude: 37 } })
  })
  const globals = {
    navigator: { geolocation: { getCurrentPosition } },
    window: {
      setTimeout, clearTimeout,
      kakao: { maps: {
        load: (callback) => callback(),
        LatLng: class {
          constructor(latitude, longitude) { this.coordinates = [latitude, longitude] }
        },
        Map: class {
          constructor(container, options) {
            this.center = options.center
            this.relayout = t.mock.fn()
            this.addControl = t.mock.fn()
            this.removeControl = t.mock.fn()
            maps.push(this)
          }
          getCenter() { return this.center }
          setCenter(center) { this.center = center }
        },
        Marker: class {
          constructor({ position }) { this.position = position; markers.push(this) }
          setMap(map) { this.map = map }
        },
        InfoWindow: class {
          constructor({ content }) { this.content = content }
          open() { labels.push(this.content.textContent) }
          close() { labels.push(null) }
        },
        ZoomControl: class {},
        ControlPosition: { TOPRIGHT: 1 },
        event: {
          addListener(marker, type, callback) { click = callback },
          removeListener(marker, type, callback) { assert.equal(click, callback); click = undefined },
        },
        services: {
          Status: { OK: 'OK', ZERO_RESULT: 'ZERO_RESULT' },
          Places: class {
            keywordSearch(keyword, callback) {
              if (keyword === '없는 장소') return callback([], 'ZERO_RESULT')
              if (keyword === '오류') return callback([], 'ERROR')
              assert.equal(keyword, '서울 중구 세종대로 110')
              callback([{
                id: '1234', place_name: '서울시청', road_address_name: '서울 중구 세종대로 110',
                address_name: '서울 중구 태평로1가 31', x: '126.978', y: '37.566',
              }], 'OK')
            }
          },
          Geocoder: class {
            coord2RegionCode(x, y, callback) {
              lookups += 1
              assert.deepEqual([x, y], [127, 37])
              callback([region('경기도', '양평군', '양서면')], 'OK')
            }
          },
        },
      } },
    },
    document: {
      createElement: () => ({}),
      head: { append(script) {
        scriptLoads += 1
        assert.equal(new URL(script.src).searchParams.get('libraries'), 'services')
        script.onload()
      } },
    },
    ResizeObserver: class {
      constructor(callback) { resize = callback }
      observe() {}
      disconnect() { resize = undefined }
    },
  }
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name))
  }

  await assert.rejects(lookupCurrentAdministrativeRegion(''), /key missing/)
  await assert.rejects(lookupCurrentAdministrativeRegion('test-key'), /위치 접근이 차단/)
  denied = false
  const first = lookupCurrentAdministrativeRegion('test-key')
  assert.equal(first, lookupCurrentAdministrativeRegion('test-key'))
  assert.equal(await first, '경기도 양평군 양서면')
  assert.equal(await lookupCurrentAdministrativeRegion('test-key'), '경기도 양평군 양서면')
  assert.equal(getCurrentPosition.mock.callCount(), 3)
  assert.equal(scriptLoads, 1)
  assert.equal(lookups, 2)
  const places = await searchKakaoPlaces(' 서울 중구 세종대로 110 ', 'test-key')
  assert.deepEqual(places, [
    { id: '1234', name: '서울시청', address: '서울 중구 세종대로 110', coordinates: { latitude: 37.566, longitude: 126.978 } },
  ])
  assert.deepEqual(await searchKakaoPlaces('없는 장소', 'test-key'), [])
  await assert.rejects(searchKakaoPlaces('오류', 'test-key'), /search failed/)

  const container = { clientWidth: 400, clientHeight: 240, replaceChildren: t.mock.fn() }
  const firstMap = new AbortController()
  await showKakaoPlaceMap(container, places[0], 'test-key', firstMap.signal)
  assert.deepEqual(maps[0].center.coordinates, [37.566, 126.978])
  assert.equal(markers[0].position, maps[0].center)
  assert.equal(maps[0].addControl.mock.callCount(), 1)
  click()
  assert.deepEqual(labels, ['서울시청'])
  resize()
  assert.equal(maps[0].relayout.mock.callCount(), 1)
  firstMap.abort()
  assert.equal(markers[0].map, null)
  assert.equal(click, undefined)
  assert.equal(resize, undefined)
  assert.equal(container.replaceChildren.mock.callCount(), 1)

  const replacement = new AbortController()
  await showKakaoPlaceMap(container, { ...places[0], name: '다른 장소', coordinates: { latitude: 35, longitude: 129 } }, 'test-key', replacement.signal)
  assert.deepEqual(markers[1].position.coordinates, [35, 129])
  click()
  assert.deepEqual(labels, ['서울시청', null, '다른 장소'])
  replacement.abort()
  assert.equal(markers[1].map, null)
  assert.equal(scriptLoads, 1)
})
