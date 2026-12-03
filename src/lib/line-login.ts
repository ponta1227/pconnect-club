import 'server-only'
import { sql } from './db'
import { randomToken, sha256 } from './crypto'

// LINEログインは iPhone だと「始めた画面」と「LINEアプリから戻ってくる画面」がちがうことがある
// （ホーム画面のアプリ・LINEの中のブラウザ → Safari など）。Cookie だけに頼ると
// 「ログインの有効期限が切れました」になるので、途中経過をDBに置く。
export const LINE_CLAIM_COOKIE = 'pc_line_claim'
const TTL_MIN = 15

export async function beginLineLogin(opts: { invite?: string | null; setup?: string | null }) {
  const state = randomToken(24)
  const nonce = randomToken(16)
  const claim = randomToken(24)
  await sql`delete from line_logins where expires_at < now() - interval '1 day'`
  await sql`
    insert into line_logins (state, nonce, invite_token, setup_secret, claim_hash, expires_at)
    values (${state}, ${nonce}, ${opts.invite ?? null}, ${opts.setup ?? null}, ${sha256(claim)},
            now() + ${`${TTL_MIN} minutes`}::interval)`
  return { state, nonce, claim }
}

// callback で1回だけ取り出す
export async function takeLineLogin(state: string) {
  const [row] = await sql<{ nonce: string; invite_token: string | null; setup_secret: string | null; claim_hash: string }[]>`
    update line_logins set used_at = now()
    where state = ${state} and used_at is null and expires_at > now()
    returning nonce, invite_token, setup_secret, claim_hash`
  return row ?? null
}

export async function finishLineLogin(state: string, profileId: string, claimedHere: boolean) {
  await sql`
    update line_logins set profile_id = ${profileId}, claimed_at = ${claimedHere ? sql`now()` : null}
    where state = ${state}`
}

// 始めた画面が、別の画面で済んだログインを受け取る
export async function claimLineLogin(claim: string): Promise<'pending' | 'none' | { profileId: string }> {
  const hash = sha256(claim)
  const [done] = await sql<{ profile_id: string }[]>`
    update line_logins set claimed_at = now()
    where claim_hash = ${hash} and profile_id is not null and claimed_at is null
      and expires_at > now() - interval '15 minutes'
    returning profile_id`
  if (done) return { profileId: done.profile_id }
  const [waiting] = await sql<{ x: number }[]>`
    select 1 as x from line_logins where claim_hash = ${hash} and claimed_at is null and expires_at > now()`
  return waiting ? 'pending' : 'none'
}
