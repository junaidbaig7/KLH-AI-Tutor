import { useCallback, useEffect, useState } from 'react'
import { api, message } from '../services/api'

export function useLoad<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!url) return
    let live = true
    setError('')
    api.get<T>(url).then((d) => live && setData(d), (e) => live && setError(message(e)))
    return () => { live = false }
  }, [url, n])
  const reload = useCallback(() => setN((x) => x + 1), [])
  return { data, setData, error, reload }
}
