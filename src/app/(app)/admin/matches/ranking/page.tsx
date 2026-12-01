import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { BridgeError, bridgeConfigured, ratingBridge, type MatchRecord, type RatingPlayer } from '@/lib/rating-bridge'
import { arrivedToday } from '@/lib/matches'
import { Notice, Page, PageHeader } from '@/components/ui'

export const metadata = { title: 'ランキング' }

const isStaff = (label: string | null) => /コーチ|OB|現役/.test(label ?? '')

export default async function RankingPage({ searchParams }: PageProps<'/admin/matches/ranking'>) {
  await requireAdmin()
  const sp = await searchParams
  const view = sp.view === 'today' ? 'today' : sp.view === 'all' ? 'all' : 'players'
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
  const list = players.filter((p) => (view === 'today' ? today.has(p.id) : view === 'players' ? !isStaff(p.label) : true))
  const tabs: [string, string][] = [
    ['players', '選手'],
    ['today', `今日いる人（${today.size}）`],
    ['all', 'コーチ・OBも'],
  ]
  return (
    <>
      <PageHeader title="ランキング" sub="pconnect.jp のレーティング（P-CONNECT）" back="/admin/matches" />
      <Page className="space-y-3">
        {error && <Notice tone="danger">{error}</Notice>}
        <nav className="grid grid-cols-3 gap-1 rounded-xl bg-bg p-1 text-sm font-semibold" aria-label="絞り込み">
          {tabs.map(([v, label]) => (
            <Link key={v} href={`/admin/matches/ranking${v === 'players' ? '' : `?view=${v}`}`} aria-current={view === v ? 'page' : undefined} className={`rounded-lg py-2 text-center ${view === v ? 'bg-white shadow-sm' : 'text-muted'}`}>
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
                      <span className="font-semibold">{p.name}</span>
                      {p.label && <span className="ml-1 text-xs text-muted">{p.label}</span>}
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
      </Page>
    </>
  )
}
