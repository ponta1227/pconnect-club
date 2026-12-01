import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { BridgeError, bridgeConfigured, ratingBridge, type MatchRecord, type RatingPlayer } from '@/lib/rating-bridge'
import { arrivedToday, kidsRanking } from '@/lib/matches'
import { Notice, Page, PageHeader } from '@/components/ui'

export const metadata = { title: 'ランキング' }

export default async function RankingPage({ searchParams }: PageProps<'/admin/matches/ranking'>) {
  await requireAdmin()
  const sp = await searchParams
  const view = sp.view === 'today' ? 'today' : sp.view === 'all' ? 'all' : 'kids'
  let players: RatingPlayer[] = []
  let records: MatchRecord[] = []
  let error: string | null = bridgeConfigured() ? null : 'pconnect.jp との連携がまだ設定されていません'
  if (!error) {
    try {
      ;[players, records] = await Promise.all([ratingBridge.players(), ratingBridge.records()])
    } catch (e) {
      error = e instanceof BridgeError ? e.message : 'pconnect.jp から読み込めませんでした'
    }
  }
  const today = new Set((await arrivedToday()).map((k) => k.rating_player_id).filter((x): x is number => x != null))
  const rec = new Map(records.map((r) => [r.player_id, r]))
  // 子ども＝クラブのアプリのお子さんとつながっている選手。全員＝pconnect.jp の P-CONNECT 所属の全選手（コーチ・OBも）
  const kids = await kidsRanking(players)
  const kidName = new Map(kids.map((k) => [k.player.id, k.name]))
  const list = view === 'all' ? players : kids.map((k) => k.player).filter((p) => view !== 'today' || today.has(p.id))
  const tabs: [string, string][] = [
    ['kids', `子ども（${kids.length}）`],
    ['today', `今日いる子（${kids.filter((k) => today.has(k.player.id)).length}）`],
    ['all', `全員（${players.length}）`],
  ]
  return (
    <>
      <PageHeader title="ランキング" sub="pconnect.jp のレーティング（P-CONNECT）" back="/admin/matches" />
      <Page className="space-y-3">
        {error && <Notice tone="danger">{error}</Notice>}
        <nav className="grid grid-cols-3 gap-1 rounded-xl bg-bg p-1 text-sm font-semibold" aria-label="絞り込み">
          {tabs.map(([v, label]) => (
            <Link key={v} href={`/admin/matches/ranking${v === 'kids' ? '' : `?view=${v}`}`} aria-current={view === v ? 'page' : undefined} className={`rounded-lg py-2 text-center ${view === v ? 'bg-white shadow-sm' : 'text-muted'}`}>
              {label}
            </Link>
          ))}
        </nav>
        <section className="card p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line">
                <th className="px-3 py-2">順位</th>
                <th className="py-2">名前</th>
                <th className="py-2 text-right">部内戦</th>
                <th className="px-3 py-2 text-right">レート</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p, i) => {
                const r = rec.get(p.id)
                return (
                  <tr key={p.id} className={`border-b border-line last:border-0 ${today.has(p.id) && view !== 'today' ? 'bg-brand-soft/40' : ''}`}>
                    <td className="num px-3 py-2">{i + 1}</td>
                    <td className="py-2">
                      <span className="font-semibold">{view === 'all' ? p.name : (kidName.get(p.id) ?? p.name)}</span>
                      {view === 'all' && p.label && <span className="ml-1 text-xs text-muted">{p.label}</span>}
                      {view === 'all' && kidName.has(p.id) && <span className="ml-1 rounded bg-brand-soft px-1 text-xs text-brand">クラブ</span>}
                    </td>
                    <td className="num py-2 text-right text-muted">{r ? `${r.wins}勝${r.losses}敗` : '—'}</td>
                    <td className="num px-3 py-2 text-right font-bold">{Math.round(p.rating)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
        {view !== 'today' && today.size > 0 && <p className="text-xs text-muted">色のついた行は、今日到着している子です。</p>}
        {view !== 'all' && <p className="text-xs text-muted">「子ども」には、ランダムマッチの画面で pconnect.jp の選手とつないだ子が出ます。</p>}
      </Page>
    </>
  )
}
