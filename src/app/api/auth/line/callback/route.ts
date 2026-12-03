import { NextResponse, type NextRequest } from 'next/server'
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth'
import { sha256 } from '@/lib/crypto'
import { resolveLogin } from '@/lib/invites'
import { lineExchangeAndVerify } from '@/lib/line'
import { finishLineLogin, LINE_CLAIM_COOKIE, takeLineLogin } from '@/lib/line-login'

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams
  const code = params.get('code')
  const state = params.get('state')
  const claim = req.cookies.get(LINE_CLAIM_COOKIE)?.value

  const fail = (error: string) => NextResponse.redirect(new URL(`/login?error=${error}`, req.url))

  if (params.get('error')) return fail('cancel')
  if (!code || !state) return fail('state')
  // state は Cookie ではなくDBで確かめる（LINEアプリから別のブラウザに戻ってきても続けられる）
  const pending = await takeLineLogin(state)
  if (!pending) return fail('state')

  let identity
  try {
    identity = await lineExchangeAndVerify(code, pending.nonce)
  } catch (e) {
    console.error(e)
    return fail('line')
  }

  const result = await resolveLogin(
    { lineUserId: identity.sub, name: identity.name, picture: identity.picture, email: identity.email },
    { inviteToken: pending.invite_token ?? undefined, setupSecret: pending.setup_secret ?? undefined },
  )
  if (!result.ok) return fail(result.error)

  const sameScreen = !!claim && sha256(claim) === pending.claim_hash
  await finishLineLogin(state, result.profileId, sameScreen)

  const session = await createSession(result.profileId, false)
  // 別の画面に戻ってきたときは「元の画面に戻ってください」の案内を出す（元の画面も自動でログインされる）
  const res = NextResponse.redirect(new URL(sameScreen ? '/' : '/login/line-done', req.url))
  res.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expires))
  if (sameScreen) res.cookies.delete(LINE_CLAIM_COOKIE)
  for (const c of ['pc_line_state', 'pc_line_nonce', 'pc_invite', 'pc_setup']) res.cookies.delete(c)
  return res
}
