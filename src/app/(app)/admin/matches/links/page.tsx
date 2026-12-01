import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { sql } from '@/lib/db'
import { BridgeError, bridgeConfigured, ratingBridge, type RatingPlayer } from '@/lib/rating-bridge'
import { guessPlayer, withLinkedPlayers } from '@/lib/matches'
import { Notice, Page, PageHeader } from '@/components/ui'
import { PlayerLinker } from '@/components/matches'

export const metadata = { title: 'pconnect.jp の選手とつなぐ' }

export default async function LinksPage({ searchParams }: PageProps<'/admin/matches/links'>) {
  await requireAdmin()
  const sp = await searchParams
  const only = sp.show !== 'all'
  let players: RatingPlayer[] = []
  let error: string | null = bridgeConfigured() ? null : 'pconnect.jp との連携がまだ設定されていません'
  const kids = await sql<{ id: string; full_name: string; kana: string; rating_player_id: number | null }[]>`
    select id, full_name, kana, rating_player_id from children where status = 'active' order by kana, full_name`
  let byId = new Map<number, RatingPlayer>()
  if (!error) {
    try {
      players = await ratingBridge.players()
      byId = await withLinkedPlayers(players, kids.map((k) => k.rating_player_id))
    } catch (e) {
      error = e instanceof BridgeError ? e.message : 'pconnect.jp から読み込めませんでした'
    }
  }
  const taken = new Set(kids.map((k) => k.rating_player_id).filter((x): x is number => x != null))
  const options = players.map((p) => ({ id: p.id, name: p.name, rating: p.rating }))
  const unlinked = kids.filter((k) => k.rating_player_id == null)
  const list = only ? unlinked : kids
  return (
    <>
      <PageHeader title="pconnect.jp の選手とつなぐ" back="/admin/matches" />
      <Page className="space-y-3">
        {error && <Notice tone="danger">{error}</Notice>}
        <p className="text-sm text-muted">
          一覧には P-CONNECT 所属の選手が出ます。所属がちがう・空の選手は「名前で探す」から全選手を検索してつなげます。
        </p>
        <nav className="grid grid-cols-2 gap-1 rounded-xl bg-bg p-1 text-sm font-semibold">
          <Link href="/admin/matches/links" aria-current={only ? 'page' : undefined} className={`rounded-lg py-2 text-center ${only ? 'bg-white shadow-sm' : 'text-muted'}`}>
            まだの子（{unlinked.length}）
          </Link>
          <Link href="/admin/matches/links?show=all" aria-current={!only ? 'page' : undefined} className={`rounded-lg py-2 text-center ${!only ? 'bg-white shadow-sm' : 'text-muted'}`}>
            全員（{kids.length}）
          </Link>
        </nav>
        {list.length === 0 ? (
          <Notice tone="ok">全員つながっています。</Notice>
        ) : (
          <ul className="space-y-3">
            {list.map((k) => (
              <li key={k.id} className="card space-y-2 p-4">
                <p className="font-semibold">
                  {k.full_name}
                  {k.rating_player_id != null && byId.has(k.rating_player_id) && (
                    <span className="ml-2 text-sm font-normal text-muted">
                      → {byId.get(k.rating_player_id)!.name}（{Math.round(byId.get(k.rating_player_id)!.rating)}）
                    </span>
                  )}
                </p>
                <PlayerLinker
                  childId={k.id}
                  childName={k.full_name}
                  current={k.rating_player_id}
                  currentName={k.rating_player_id != null ? (byId.get(k.rating_player_id)?.name ?? null) : null}
                  options={options}
                  suggested={k.rating_player_id == null ? (guessPlayer(k.full_name, players, taken)?.id ?? null) : null}
                />
              </li>
            ))}
          </ul>
        )}
      </Page>
    </>
  )
}
