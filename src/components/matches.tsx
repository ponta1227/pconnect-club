'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { deleteMatchSession, finalizeMatchSession, linkRatingPlayer, searchRatingPlayers, setGameInProgress, setMatchWinner } from '@/app/actions/matches'

type Opt = { id: number; name: string; rating: number }

/** お子さんと pconnect.jp の選手をつなぐ。一覧（P-CONNECT 所属）にいなければ、名前で全選手から探せる */
export function PlayerLinker({
  childId,
  childName,
  current,
  currentName,
  options,
  suggested,
}: {
  childId: string
  childName: string
  current: number | null
  currentName?: string | null
  options: Opt[]
  suggested: number | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<(Opt & { affiliation: string | null })[] | null>(null)
  const save = (v: number | null) =>
    start(async () => {
      setError(null)
      const r = await linkRatingPlayer(childId, v)
      if (r.error) setError(r.error)
      else {
        setFound(null)
        setQ('')
        router.refresh()
      }
    })
  const search = () =>
    start(async () => {
      setError(null)
      const r = await searchRatingPlayers(q || childName.split(/[\s　]/)[0])
      if (r.error) setError(r.error)
      setFound(r.players)
    })
  const inList = current == null || options.some((o) => o.id === current)
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <select
          className="input flex-1"
          aria-label={`${childName} のレーティングの選手`}
          value={current ?? ''}
          disabled={pending}
          onChange={(e) => save(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">（pconnect.jp の選手を選ぶ）</option>
          {!inList && <option value={current!}>{currentName ?? `選手番号 ${current}`}（P-CONNECT 以外）</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}（{Math.round(o.rating)}）
            </option>
          ))}
        </select>
        {current != null && (
          <button
            type="button"
            className="btn-ghost btn-sm shrink-0 text-danger"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`${childName}さんと選手のつながりを外しますか？（pconnect.jp の記録は消えません）`)) save(null)
            }}
          >
            外す
          </button>
        )}
        {current == null && suggested != null && (
          <button type="button" className="btn-secondary btn-sm shrink-0" disabled={pending} onClick={() => save(suggested)}>
            {options.find((o) => o.id === suggested)?.name}につなぐ
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          className="input flex-1"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              search()
            }
          }}
          placeholder="一覧にいないときは名前で探す"
          aria-label={`${childName} の選手を名前で探す`}
        />
        <button type="button" className="btn-secondary btn-sm shrink-0" disabled={pending} onClick={search}>
          探す
        </button>
      </div>
      {found && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {found.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted">見つかりませんでした。名前の一部（苗字だけなど）で探してみてください。</li>
          ) : (
            found.map((p) => (
              <li key={p.id}>
                <button type="button" disabled={pending} onClick={() => save(p.id)} className="flex min-h-11 w-full items-center gap-2 px-3 text-left">
                  <span className="flex-1">
                    {p.name}
                    <span className="ml-1 text-xs text-muted">{p.affiliation || '所属なし'}</span>
                  </span>
                  <span className="num text-sm text-muted">{Math.round(p.rating)}</span>
                  <span className="text-sm font-semibold text-brand">つなぐ</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  )
}

type Game = { id: number; player1_id: number; player2_id: number; player1_name: string; player2_name: string; player1_rating: number; player2_rating: number; winner_id: number | null; status: string }

/** 1試合。「試合開始」で進行中に。勝った人の名前を押すと完了。完了した試合は「修正」で直せる */
export function GameCard({ sid, game, order, locked }: { sid: number; game: Game; order: number; locked: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const done = game.status === 'completed' && game.winner_id != null
  const playing = game.status === 'in_progress'
  const run = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      setError(null)
      const r = await fn()
      if (r.error) setError(r.error)
      else {
        setEditing(false)
        router.refresh()
      }
    })
  const canPick = !locked && (!done || editing)
  const side = (pid: number, name: string, rating: number) => {
    const won = done && game.winner_id === pid
    const lost = done && game.winner_id !== pid
    return (
      <button
        type="button"
        disabled={pending || !canPick || (editing && won)}
        onClick={() => run(() => setMatchWinner(sid, game.id, pid))}
        aria-pressed={won}
        aria-label={`${name}の勝ち`}
        className={`flex min-h-14 flex-1 flex-col items-center justify-center rounded-xl border-2 px-2 py-1 text-center transition ${
          won ? 'border-brand bg-brand text-white' : lost && !editing ? 'border-line bg-bg text-muted' : canPick ? 'border-line bg-white active:scale-[0.98]' : 'border-line bg-white'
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
    <li className={`space-y-2 rounded-xl p-2 ${playing ? 'bg-ball-soft' : editing ? 'bg-brand-soft' : ''}`}>
      <div className="flex items-center gap-2 text-xs">
        <span className="num font-semibold text-muted">第{order}試合</span>
        {playing && <span className="rounded-full bg-ball px-2 py-0.5 font-bold text-white">進行中</span>}
        {done && !editing && <span className="font-semibold text-ok">✓ 完了</span>}
        {editing && <span className="font-bold text-brand">修正中</span>}
        <span className="flex-1" />
        {!locked && !done && !playing && (
          <button type="button" className="btn-secondary btn-sm" disabled={pending} onClick={() => run(() => setGameInProgress(sid, game.id, true))}>
            試合開始
          </button>
        )}
        {!locked && playing && (
          <button type="button" className="btn-ghost btn-sm" disabled={pending} onClick={() => run(() => setGameInProgress(sid, game.id, false))}>
            開始を取り消す
          </button>
        )}
        {!locked && done && !editing && (
          <button type="button" className="btn-secondary btn-sm" disabled={pending} onClick={() => setEditing(true)}>
            修正
          </button>
        )}
        {editing && (
          <>
            <button
              type="button"
              className="btn-ghost btn-sm whitespace-nowrap text-danger"
              disabled={pending}
              onClick={() => {
                if (window.confirm('この試合の結果を消して、まだの状態に戻しますか？')) run(() => setMatchWinner(sid, game.id, null))
              }}
            >
              結果を消す
            </button>
            <button type="button" className="btn-ghost btn-sm whitespace-nowrap" disabled={pending} onClick={() => setEditing(false)}>
              やめる
            </button>
          </>
        )}
      </div>
      {editing && <p className="text-xs font-semibold text-brand">勝った人を押し直してください</p>}
      <div className="flex items-center gap-2">
        {side(game.player1_id, game.player1_name, game.player1_rating)}
        <span className="text-xs text-muted">vs</span>
        {side(game.player2_id, game.player2_name, game.player2_rating)}
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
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

export function DeleteSessionButton({ sid }: { sid: number }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="space-y-1 text-center">
      <button
        type="button"
        className="btn-ghost btn-sm text-danger"
        disabled={pending}
        onClick={() => {
          if (!window.confirm('このランダムマッチを削除しますか？（対戦と結果がすべて消えます。元に戻せません）')) return
          start(async () => {
            setError(null)
            const r = await deleteMatchSession(sid)
            if (r?.error) setError(r.error)
          })
        }}
      >
        {pending ? '削除しています…' : 'このランダムマッチを削除'}
      </button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  )
}
