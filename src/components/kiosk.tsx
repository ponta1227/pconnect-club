'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { autoLockKiosk, kioskArrive, kioskGuestArrive, lockKiosk, unlockKiosk } from '@/app/actions/kiosk'

const IDLE_MS = 60 * 60 * 1000
const KANA_ROWS = ['あ', 'か', 'さ', 'た', 'な', 'は', 'ま', 'や', 'ら', 'わ']
const ROW_RANGES: [string, string][] = [
  ['ぁ', 'お'], ['か', 'ご'], ['さ', 'ぞ'], ['た', 'ど'], ['な', 'の'], ['は', 'ぽ'], ['ま', 'も'], ['ゃ', 'よ'], ['ら', 'ろ'], ['ゎ', 'ん'],
]
function kanaRow(kana: string): number {
  const ch = (kana || '').trim().charAt(0)
  const i = ROW_RANGES.findIndex(([a, b]) => ch >= a && ch <= b)
  return i < 0 ? -1 : i
}

function PinPad({ title, onSubmit, onCancel }: { title: string; onSubmit: (pin: string) => Promise<string | null>; onCancel?: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const press = (d: string) => setPin((p) => (p.length < 6 ? p + d : p))
  return (
    <div className="mx-auto w-full max-w-xs space-y-4 text-center">
      <p className="text-xl font-bold">{title}</p>
      <p className="h-10 text-3xl tracking-[0.5em]">{'●'.repeat(pin.length) || ' '}</p>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" onClick={() => press(d)} className="h-16 rounded-2xl bg-white text-2xl font-bold shadow-sm active:bg-bg">{d}</button>
        ))}
        <button type="button" onClick={() => setPin('')} className="h-16 rounded-2xl text-sm text-muted">クリア</button>
        <button type="button" onClick={() => press('0')} className="h-16 rounded-2xl bg-white text-2xl font-bold shadow-sm active:bg-bg">0</button>
        <button
          type="button"
          disabled={pin.length < 4 || pending}
          onClick={() =>
            start(async () => {
              const err = await onSubmit(pin)
              if (err) {
                setError(err)
                setPin('')
              }
            })
          }
          className="h-16 rounded-2xl bg-brand text-lg font-bold text-white disabled:opacity-40"
        >
          OK
        </button>
      </div>
      {onCancel && <button type="button" onClick={onCancel} className="btn-ghost">やめる</button>}
    </div>
  )
}

export function KioskUnlock() {
  const router = useRouter()
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-bg p-6">
      <p className="text-sm text-muted">P-CONNECT Jr. 到着登録</p>
      <PinPad
        title="コーチがPINを入力して開始"
        onSubmit={async (pin) => {
          const r = await unlockKiosk(pin)
          if ('error' in r && r.error) return r.error
          router.refresh()
          return null
        }}
      />
    </main>
  )
}

type Kid = { id: string; full_name: string; kana: string; class_ids: string[]; arrived: string | null; expected: boolean }
type Guest = { id: string; kind: 'trial' | 'ob'; name: string; arrived: string }

export function KioskBoard({
  title,
  sub,
  kids,
  classes,
  guests,
  obs,
  ranking,
}: {
  title: string
  sub: string
  kids: Kid[]
  classes: { id: string; name: string }[]
  guests: Guest[]
  obs: { id: number; name: string }[]
  ranking: { name: string; rating: number }[]
}) {
  const [showRanking, setShowRanking] = useState(false)
  const [others, setOthers] = useState(false)
  const [guestForm, setGuestForm] = useState<'trial' | 'ob' | null>(null)
  const [guestName, setGuestName] = useState('')
  const router = useRouter()
  const [classId, setClassId] = useState<string | null>(null)
  const [row, setRow] = useState<number | null>(null)
  const [confirming, setConfirming] = useState<Kid | null>(null)
  const [done, setDone] = useState<{ name: string; already: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [locking, setLocking] = useState(false)
  const [pending, start] = useTransition()
  const lastActivity = useRef(0)
  const press = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 30秒ごとに最新の到着状況へ更新、60分操作がなければ自動ロック
  useEffect(() => {
    const touch = () => (lastActivity.current = Date.now())
    touch()
    window.addEventListener('pointerdown', touch)
    const t = setInterval(() => {
      if (Date.now() - lastActivity.current > IDLE_MS) autoLockKiosk().then(() => router.refresh())
      else router.refresh()
    }, 30_000)
    return () => {
      clearInterval(t)
      window.removeEventListener('pointerdown', touch)
    }
  }, [router])

  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(null), 3000)
    return () => clearTimeout(t)
  }, [done])

  const list = useMemo(
    () =>
      kids.filter(
        (k) => (others ? !k.expected && !k.arrived : k.expected || !!k.arrived) && (!classId || k.class_ids.includes(classId)) && (row == null || kanaRow(k.kana) === row),
      ),
    [kids, classId, row, others],
  )
  const arrivedCount = kids.filter((k) => k.arrived).length + guests.length
  const expectedCount = kids.filter((k) => k.expected || k.arrived).length
  const otherCount = kids.filter((k) => !k.expected && !k.arrived).length
  const arriveGuest = (kind: 'trial' | 'ob', input: { name?: string; playerId?: number }) =>
    start(async () => {
      setError(null)
      const r = await kioskGuestArrive(kind, input)
      if ('error' in r && r.error) {
        setError(r.error)
        return
      }
      setDone({ name: r.name ?? '', already: !!r.already })
      setGuestForm(null)
      setGuestName('')
      router.refresh()
    })

  if (locking) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-bg p-6">
        <PinPad
          title="終了するにはPINを入力"
          onCancel={() => setLocking(false)}
          onSubmit={async (pin) => {
            const r = await lockKiosk(pin)
            if ('error' in r && r.error) return r.error
            router.refresh()
            return null
          }}
        />
      </main>
    )
  }

  return (
    <main className="min-h-dvh select-none bg-bg">
      <header className="sticky top-0 z-10 flex items-center gap-3 bg-brand px-5 py-4 text-white">
        <div className="flex-1">
          <p className="text-xl font-bold">{title}</p>
          <p className="text-sm opacity-90">{sub}</p>
        </div>
        {ranking.length > 0 && (
          <button type="button" onClick={() => setShowRanking(true)} className="h-12 rounded-full bg-white/15 px-4 font-bold">
            ランキング
          </button>
        )}
        <p className="text-lg font-bold">
          到着 {arrivedCount} / {expectedCount}
        </p>
        {/* 右上を長押しで終了 */}
        <button
          type="button"
          aria-label="終了（長押し）"
          className="h-12 w-12 rounded-full bg-white/10"
          onPointerDown={() => (press.current = setTimeout(() => setLocking(true), 1200))}
          onPointerUp={() => press.current && clearTimeout(press.current)}
          onPointerLeave={() => press.current && clearTimeout(press.current)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span className="text-xs">終了</span>
        </button>
      </header>

      {kids.length > 0 && (
        <div className="space-y-2 px-4 pt-3">
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white p-1 sm:max-w-md">
            <button type="button" onClick={() => setOthers(false)} className={`h-12 rounded-xl text-lg font-bold ${!others ? 'bg-brand text-white' : ''}`}>
              今日の予定（{expectedCount}）
            </button>
            <button type="button" onClick={() => setOthers(true)} className={`h-12 rounded-xl text-lg font-bold ${others ? 'bg-brand text-white' : ''}`}>
              予定にない子（{otherCount}）
            </button>
          </div>
          {classes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setClassId(null)} className={`h-11 rounded-full px-4 font-bold ${!classId ? 'bg-brand text-white' : 'bg-white'}`}>全員</button>
              {classes.map((c) => (
                <button key={c.id} type="button" onClick={() => setClassId(c.id)} className={`h-11 rounded-full px-4 font-bold ${classId === c.id ? 'bg-brand text-white' : 'bg-white'}`}>{c.name}</button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setRow(null)} className={`h-11 min-w-11 rounded-xl px-2 font-bold ${row == null ? 'bg-text text-white' : 'bg-white'}`}>すべて</button>
            {KANA_ROWS.map((k, i) => (
              <button key={k} type="button" onClick={() => setRow(i)} className={`h-11 w-11 rounded-xl text-lg font-bold ${row === i ? 'bg-text text-white' : 'bg-white'}`}>{k}</button>
            ))}
          </div>
        </div>
      )}

      <ul className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
        {list.map((k) => (
          <li key={k.id}>
            <button
              type="button"
              disabled={!!k.arrived}
              onClick={() => {
                setError(null)
                setConfirming(k)
              }}
              className={`flex min-h-24 w-full flex-col items-center justify-center rounded-2xl p-3 text-center shadow-sm ${
                k.arrived ? 'bg-ok-soft text-muted' : 'bg-white active:scale-[0.98]'
              }`}
            >
              <span className="text-xl font-bold leading-snug">{k.full_name}</span>
              <span className="text-xs text-muted">{k.kana}</span>
              {k.arrived && <span className="mt-1 text-sm font-bold text-ok">✓ {k.arrived}</span>}
            </button>
          </li>
        ))}
      </ul>
      {kids.length === 0 && <p className="p-10 text-center text-lg text-muted">{sub}</p>}
      {kids.length > 0 && list.length === 0 && (
        <p className="px-6 pb-4 text-center text-muted">{others ? '予定にない子はいません' : 'この中にいない場合は「予定にない子」を見てください'}</p>
      )}

      {kids.length > 0 && (
        <section className="space-y-3 px-4 pb-8">
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <button
              type="button"
              onClick={() => {
                setError(null)
                setGuestName('')
                setGuestForm('trial')
              }}
              className="h-16 rounded-2xl bg-white text-lg font-bold shadow-sm active:scale-[0.98]"
            >
              体験参加
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null)
                setGuestName('')
                setGuestForm('ob')
              }}
              className="h-16 rounded-2xl bg-white text-lg font-bold shadow-sm active:scale-[0.98]"
            >
              OB
            </button>
          </div>
          {guests.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {guests.map((g) => (
                <li key={g.id} className="rounded-full bg-ok-soft px-3 py-1.5 text-sm">
                  <span className="mr-1 text-xs text-muted">{g.kind === 'trial' ? '体験' : 'OB'}</span>
                  <b>{g.name}</b> <span className="text-ok">✓ {g.arrived}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {showRanking && (
        <div className="fixed inset-0 z-20 flex flex-col bg-bg" role="dialog" aria-label="ランキング">
          <div className="flex items-center gap-3 bg-brand px-5 py-4 text-white">
            <p className="flex-1 text-xl font-bold">ランキング <span className="text-sm font-normal opacity-90">子ども</span></p>
            <button type="button" onClick={() => setShowRanking(false)} className="h-12 rounded-full bg-white px-5 font-bold text-brand">
              到着登録にもどる
            </button>
          </div>
          <ol className="grid flex-1 auto-rows-min grid-cols-1 gap-2 overflow-y-auto p-4 sm:grid-cols-2">
            {ranking.map((r, i) => (
              <li key={r.name + i} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-sm">
                <span className={`num w-10 text-center text-2xl font-bold ${i < 3 ? 'text-ball' : 'text-muted'}`}>{i + 1}</span>
                <span className="flex-1 text-xl font-bold">{r.name}</span>
                <span className="num text-xl font-bold text-brand">{r.rating}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {guestForm && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-6">
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col gap-4 rounded-3xl bg-white p-6">
            <p className="text-center text-2xl font-bold">{guestForm === 'trial' ? '体験参加の方' : 'OBの方'}</p>
            {guestForm === 'ob' && obs.length > 0 && (
              <>
                <p className="text-center">自分の名前を押してください</p>
                <ul className="grid min-h-0 grid-cols-2 gap-2 overflow-y-auto">
                  {obs.map((o) => (
                    <li key={o.id}>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => arriveGuest('ob', { playerId: o.id })}
                        className="min-h-14 w-full rounded-2xl border-2 border-line px-2 text-lg font-bold active:scale-[0.98]"
                      >
                        {o.name}
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="text-center text-sm text-muted">見つからないときは、下に名前を入れてください</p>
              </>
            )}
            <label className="block">
              <span className="mb-1 block font-bold">{guestForm === 'trial' ? 'お名前' : 'お名前（一覧にないとき）'}</span>
              <input
                className="input h-14 text-lg"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="例：山田 太郎"
                maxLength={40}
                autoComplete="off"
                aria-label={guestForm === 'trial' ? '体験参加の方のお名前' : 'OBの方のお名前'}
              />
            </label>
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex gap-3">
              <button type="button" className="btn-secondary h-16 flex-1 text-lg" onClick={() => setGuestForm(null)}>
                もどる
              </button>
              <button type="button" disabled={pending || !guestName.trim()} className="btn-primary h-16 flex-1 text-lg" onClick={() => arriveGuest(guestForm, { name: guestName })}>
                到着！
              </button>
            </div>
          </div>
        </div>
      )}

      {confirming && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-6">
          <div className="w-full max-w-sm space-y-5 rounded-3xl bg-white p-6 text-center">
            <p className="text-2xl font-bold">{confirming.full_name}さん</p>
            <p className="text-lg">で到着しますか？</p>
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex gap-3">
              <button type="button" className="btn-secondary h-16 flex-1 text-lg" onClick={() => setConfirming(null)}>ちがう</button>
              <button
                type="button"
                disabled={pending}
                className="btn-primary h-16 flex-1 text-lg"
                onClick={() =>
                  start(async () => {
                    const r = await kioskArrive(confirming.id)
                    if ('error' in r && r.error) {
                      setError(r.error)
                      return
                    }
                    setDone({ name: confirming.full_name, already: !!('already' in r && r.already) })
                    setConfirming(null)
                    setRow(null)
                    router.refresh()
                  })
                }
              >
                到着！
              </button>
            </div>
          </div>
        </div>
      )}

      {done && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-ok text-white" onClick={() => setDone(null)}>
          <span className="text-7xl">✓</span>
          <p className="text-3xl font-bold">{done.name}さん</p>
          <p className="text-xl">{done.already ? 'もう到着しています' : 'おつかれさま！到着を記録しました'}</p>
        </div>
      )}
    </main>
  )
}
