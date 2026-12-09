import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { transformWithOxc } from 'vite'

test('keeps Seoul today separate from the chosen date across month navigation and remounts', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T15:30:00Z') })
  const source = new URL('../src/DatedTodos.tsx', import.meta.url)
  const { code } = await transformWithOxc(await readFile(source, 'utf8'), 'DatedTodos.tsx', { jsx: { runtime: 'automatic' } })
  let slots = []
  let slot = 0
  globalThis.calendarTestState = (initial) => {
    const index = slot++
    if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
    return [slots[index], (value) => { slots[index] = value }]
  }

  const stubs = {
    react: 'export const useState = globalThis.calendarTestState, useEffect = () => {}, useRef = () => ({})',
    './DiaryList': 'export const DiaryDetails = () => null',
    './diaries': 'export const useDiaries = () => ({})',
    './regions': 'export const useRegionName = () => ({})',
    './TodoDetailDialog': 'export default () => null',
    './TodoRegistration': 'export default () => null',
    './useCalendarHolidays': 'export const useCalendarHolidays = () => undefined',
    './useCalendarWeather': `import { seoulDateKey } from ${JSON.stringify(new URL('../src/weather.ts', import.meta.url).href)};
      export const useCalendarWeather = () => ({ today: seoulDateKey(new Date()) })`,
    './todos': 'export const useTodos = () => ({ todos: [] })',
  }
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === source.href) {
        if (specifier in stubs) return { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, shortCircuit: true }
        if (specifier === './weather') return nextResolve('./weather.ts', context)
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      return url === source.href ? { format: 'module', source: code, shortCircuit: true } : nextLoad(url, context)
    },
  })
  t.after(() => { hooks.deregister(); delete globalThis.calendarTestState })
  const { CalendarTodos } = await import(source)

  function elements(element) {
    if (Array.isArray(element)) return element.flatMap(elements)
    return element?.props ? [element, ...elements(element.props.children)] : []
  }
  function render() {
    slot = 0
    return elements(CalendarTodos({ ownerId: 'test' })).map(({ props }) => props)
  }
  const days = () => render().filter((props) => props.className === 'calendar-day')
  const highlighted = () => days().findIndex((props) => props['aria-current'] === 'date')
  const move = (label) => render().find((props) => props['aria-label'] === label).onClick()

  assert.equal(highlighted(), 0)
  days()[4].onClick()
  assert.equal(days()[4]['aria-pressed'], true)
  assert.equal(highlighted(), 0)
  for (const [away, back] of [['이전 달', '다음 달'], ['다음 달', '이전 달']]) {
    move(away)
    assert.equal(highlighted(), -1)
    move(back)
    assert.equal(highlighted(), 0)
  }
  slots = []
  assert.equal(highlighted(), 0)
  t.mock.timers.setTime(new Date('2027-01-01T15:00:00Z').getTime())
  assert.equal(highlighted(), 1)
})
