'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

// LINEで承認したあと別のブラウザ（Safari など）に移っても、この画面に戻ってくれば自動でログインする
export function LineHandoff() {
  const router = useRouter()
  const [waiting, setWaiting] = useState(true)
  useEffect(() => {
    let stop = false
    const check = async () => {
      if (stop || document.visibilityState !== 'visible') return
      try {
        const r = (await (await fetch('/api/auth/line/claim', { method: 'POST' })).json()) as { status: string }
        if (r.status === 'ok') {
          stop = true
          router.replace('/')
          router.refresh()
        } else if (r.status === 'none') {
          stop = true
          setWaiting(false)
        }
      } catch {
        /* 次の回に */
      }
    }
    void check()
    const t = setInterval(check, 2500)
    const onVis = () => {
      void check()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      stop = true
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [router])
  if (!waiting) return null
  return (
    <p className="rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand">
      LINEで「許可する」を押したあと、この画面に戻ってくると自動でログインします。
    </p>
  )
}
