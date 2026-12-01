import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAdmin } from '@/lib/auth'
import { BridgeError, ratingBridge, standings, type MatchSession } from '@/lib/rating-bridge'
import { Notice, Page, PageHeader } from '@/components/ui'
import { DeleteSessionButton, FinalizeButton, GameCard } from '@/components/matches'

export const metadata = { title: 'ランダムマッチ' }

export default async function MatchSessionPage({ params, searchParams }: PageProps<'/admin/matches/[id]'>) {
  await requireAdmin()
  const { id } = await params
  const sp = await searchParams
  const tab = sp.tab === 'rank' ? 'rank' : 'board'
  const sid = Number(id)
  if (!Number.isInteger(sid) || sid <= 0) notFound()
  let s: MatchSession
  try {
    s = await ratingBridge.session(sid)
  } catch (e) {
    return (
      <>
        <PageHeader title="ランダムマッチ" back="/admin/matches" />
        <Page>
          <Notice tone="danger">{e instanceof BridgeError ? e.message : '読み込めませんでした'}</Notice>
        </Page>
      </>
    )
  }
  const locked = s.status === 'completed'
  const rounds = [...new Set(s.games.map((g) => g.round_number))].sort((a, b) => a - b)
  const done = s.games.filter((g) => g.status === 'completed').length
  const table = standings(s)
  // いま進めるラウンド = 試合が残っている最初のラウンド
  const current = rounds.find((r) => s.games.some((g) => g.round_number === r && g.status !== 'completed')) ?? null

  return (
    <>
      <PageHeader title={s.name} sub={`${s.participants.length}人・${done}試合${locked ? '・反映済み' : ''}`} back="/admin/matches" />
      <Page className="space-y-4">
        <nav className="grid grid-cols-2 gap-1 rounded-xl bg-bg p-1 text-sm font-semibold" aria-label="表示の切り替え">
          <Link href={`/admin/matches/${sid}`} aria-current={tab === 'board' ? 'page' : undefined} className={`rounded-lg py-2 text-center ${tab === 'board' ? 'bg-white shadow-sm' : 'text-muted'}`}>
            対戦ボード
          </Link>
          <Link href={`/admin/matches/${sid}?tab=rank`} aria-current={tab === 'rank' ? 'page' : undefined} className={`rounded-lg py-2 text-center ${tab === 'rank' ? 'bg-white shadow-sm' : 'text-muted'}`}>
            今日の順位
          </Link>
        </nav>

        {locked && <Notice tone="ok">レーティングに反映済みです。結果は直せません。</Notice>}

        {tab === 'board' ? (
          <>
            {!locked && <p className="text-sm text-muted">台に入ったら「試合開始」で進行中に、終わったら勝った人の名前を押します。まちがえたときは「修正」から直せます。ラウンドの順番どおりでなくてもかまいません。</p>}
            {!locked && s.games.some((g) => g.status === 'in_progress') && (
              <section className="card border-ball p-4">
                <h2 className="mb-2 font-bold">いま進行中の試合</h2>
                <ol className="space-y-1">
                  {s.games
                    .filter((g) => g.status === 'in_progress')
                    .map((g) => (
                      <GameCard key={`p${g.id}`} sid={sid} game={g} order={g.match_order + 1} locked={locked} />
                    ))}
                </ol>
              </section>
            )}
            {rounds.map((r) => {
              const games = s.games.filter((g) => g.round_number === r).sort((a, b) => a.match_order - b.match_order)
              const left = games.filter((g) => g.status !== 'completed').length
              const playing = games.filter((g) => g.status === 'in_progress').length
              const kind = r % 2 === 1 ? 'ランダム' : 'レーティングの近い人'
              // 進めているラウンドと、その1つ前（押しまちがいを直せるように）を開いておく
              const last = current ?? rounds[rounds.length - 1]
              const open = !locked && (r === last || r === last - 1)
              return (
                <details key={r} open={open} className={`card p-4 ${r === current ? 'border-ball' : ''}`}>
                  <summary className="flex cursor-pointer items-center justify-between gap-2">
                    <span className="font-bold">
                      第<span className="num">{r}</span>ラウンド <span className="text-xs font-normal text-muted">{kind}</span>
                    </span>
                    <span className="num text-sm text-muted">{left === 0 ? '完了' : `${playing ? `進行中${playing}・` : ''}のこり${left}試合`}</span>
                  </summary>
                  <ol className="mt-3 space-y-1">
                    {games.map((g, i) => (
                      <GameCard key={g.id} sid={sid} game={g} order={i + 1} locked={locked} />
                    ))}
                  </ol>
                </details>
              )
            })}
          </>
        ) : (
          <section className="card p-0">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-3 py-2">順位</th>
                  <th className="py-2">名前</th>
                  <th className="py-2 text-right">勝</th>
                  <th className="py-2 text-right">敗</th>
                  <th className="px-3 py-2 text-right">レート</th>
                </tr>
              </thead>
              <tbody>
                {table.map((p, i) => (
                  <tr key={p.player_id} className="border-b border-line last:border-0">
                    <td className="num px-3 py-2">{i + 1}</td>
                    <td className="py-2 font-semibold">{p.name}</td>
                    <td className="num py-2 text-right">{p.wins}</td>
                    <td className="num py-2 text-right">{p.losses}</td>
                    <td className="num px-3 py-2 text-right text-muted">{Math.round(p.rating)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {!locked && <FinalizeButton sid={sid} />}
        {!locked && <DeleteSessionButton sid={sid} />}
        {!locked && <p className="text-xs text-muted">レーティングは「終わりにして反映」を押したときにまとめて計算します（pconnect.jp の部内戦と同じ）。それまでは表示のレートは変わりません。</p>}
      </Page>
    </>
  )
}
