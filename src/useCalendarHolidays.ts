import { useEffect, useState } from 'react'
import { getCachedCalendarHolidays, getCalendarHolidays } from './calendarHolidays'

export function useCalendarHolidays(year: number) {
  const [result, setResult] = useState<{ year: number; data: Awaited<ReturnType<typeof getCalendarHolidays>> }>()

  useEffect(() => {
    let active = true

    function refresh() {
      void getCalendarHolidays(year).then((data) => {
        if (active) setResult({ year, data })
      }).catch(() => {
        // Keep the calendar and any last successful holiday data available.
      })
    }

    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [year])

  return result?.year === year ? result.data : getCachedCalendarHolidays(year)
}
