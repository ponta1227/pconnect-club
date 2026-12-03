import { NextResponse, type NextRequest } from 'next/server'
import { env } from '@/lib/env'
import { lineAuthorizeUrl } from '@/lib/line'
import { beginLineLogin, LINE_CLAIM_COOKIE } from '@/lib/line-login'

export async function GET(req: NextRequest) {
  if (!env.lineChannelId()) {
    return NextResponse.redirect(new URL('/login?error=config', req.url))
  }
  const q = req.nextUrl.searchParams
  const { state, nonce, claim } = await beginLineLogin({ invite: q.get('invite'), setup: q.get('setup') })
  const res = NextResponse.redirect(lineAuthorizeUrl(state, nonce))
  // 始めた画面の目印。LINEから別のブラウザに戻っても、この画面で後からログインを受け取れる
  res.cookies.set(LINE_CLAIM_COOKIE, claim, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 30 * 60, secure: env.isProd() })
  return res
}
