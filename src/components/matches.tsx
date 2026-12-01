'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { finalizeMatchSession, linkRatingPlayer, setMatchWinner } from '@/app/actions/matches'

type Opt = { id: number; name: string; rating: number }

/** お子さんと pconnect.jp の選手をつなぐ */
export function PlayerLinker({ childId, childName, current, options, suggested }: { childId: string; childName: string; current: number | null; options: Opt[]; suggested: number | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const save = (v: number | null) =>
    start(async () => {
      setError(null)
      const r = await linkRatingPlayer(childId, v)
      if (r.error) setError(r.error)
      else router.refresh()
    })
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <select
          className="input flex-1"
          aria-label={`${childName} のレーティングの選手`}
          value={current ?? ''}
          disabled={pending}
          onChange={(e) => save(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">（pconnect.jp の選手を選ぶ）</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}（{Math.round(o.rating)}）
            </option>
          ))}
        </select>
        {current == null && suggested != null && (
          <button type="button" className="btn-secondary btn-sm shrink-0" disabled={pending} onClick={() => save(suggested)}>
            {options.find((o) => o.id === suggested)?.name}につなぐ
          </button>
        )}
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  )
}

type Game = { id: number; player1_id: number; player2_id: number; player1_name: string; player2_name: string; player1_rating: number; player2_rating: number; winner_id: number | null; status: string }

/** 1試合。勝った人の名前を押す。もう一度押すと取り消し */
export function GameCard({ sid, game, order, locked }: { sid: number; game: Game; order: number; locked: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const done = game.status === 'completed' && game.winner_id != null
  const press = (pid: number) =>
    start(async () => {
      setError(null)
      const r = await setMatchWinner(sid, game.id, done && game.winner_id === pid ? null : pid)
      if (r.error) setError(r.error)
      else router.refresh()
    })
  const side = (pid: number, name: string, rating: number) => {
    const won = done && game.winner_id === pid
    const lost = done && game.winner_id !== pid
    return (
      <button
        type="button"
        disabled={pending || locked}
        onClick={() => press(pid)}
        aria-pressed={won}
        aria-label={won ? `${name}の勝ちを取り消す` : `${name}の勝ち`}
        className={`flex min-h-14 flex-1 flex-col items-center justify-center rounded-xl border-2 px-2 py-1 text-center transition ${
          won ? 'border-brand bg-brand text-white' : lost ? 'border-line bg-bg text-muted' : 'border-line bg-white'
        }`}
      >
        <span className="font-bold leading-tight">
          {won && '🏆 '}
          {name}
        </span>
        <span className={`num text-xs ${won ? 'text-white/80' : 'text-muted'}`}>{Math.round(rating)}</span>
      </button>
    )
  }
  return (
    <li className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="num w-6 shrink-0 text-center text-xs text-muted">{order}</span>
        {side(game.player1_id, game.player1_name, game.player1_rating)}
        <span className="text-xs text-muted">vs</span>
        {side(game.player2_id, game.player2_name, game.player2_rating)}
      </div>
      {error && <p className="pl-8 text-xs text-danger">{error}</p>}
    </li>
  )
}

export function FinalizeButton({ sid }: { sid: number }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="space-y-1">
      <button
        type="button"
        className="btn-primary w-full"
        disabled={pending}
        onClick={() => {
          if (!window.confirm('今日のランダムマッチを終わりにして、レーティングに反映しますか？（反映したあとは結果を直せません）')) return
          start(async () => {
            setError(null)
            const r = await finalizeMatchSession(sid)
            if (r.error) setError(r.error)
            else router.refresh()
          })
        }}
      >
        {pending ? '反映しています…' : '終わりにして、レーティングに反映する'}
      </button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  )
}
