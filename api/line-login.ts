/**
 * LINE Login
 *   POST /api/line-login   เริ่มล็อกอิน/ผูกบัญชี → คืน { url } ของหน้าอนุญาตของ LINE
 *   GET  /api/line-login   Callback URL (ตั้งใน LINE Developers) → แลก code → ล็อกอิน/สร้างบัญชี/ผูกบัญชี
 *                          แล้ว redirect กลับ /auth/line/callback#... (โทเค็นอยู่ใน fragment ไม่เข้า log ของเซิร์ฟเวอร์)
 *
 * Env (Vercel):
 *   LINE_LOGIN_CHANNEL_ID, LINE_LOGIN_CHANNEL_SECRET   จาก LINE Login channel
 *   LINE_STATE_SECRET   (ไม่บังคับ) กุญแจลงนาม state — ไม่ตั้งจะใช้ LINE_LOGIN_CHANNEL_SECRET
 *   APP_URL             (ไม่บังคับ) default https://stockcomic.com
 *
 * ไม่ผูกบัญชีอัตโนมัติด้วยอีเมล: คนที่มีบัญชีอีเมลอยู่แล้วต้องล็อกอินก่อนแล้วกด "เชื่อมต่อ LINE" ในหน้าตั้งค่า
 */
export const config = { runtime: 'edge' };

import { env } from './_lib/env';
import { supabaseAuthUserStrict, supabaseRpc } from './_lib/supabaseAdmin';
import {
  adminCreateUser,
  adminMagicLinkTokenHash,
  setProfileDisplayName,
} from './_lib/supabaseAuthAdmin';
import {
  buildAuthorizeUrl,
  placeholderEmailFor,
  randomToken,
  safeNextPath,
  signLineState,
  verifyLineState,
} from './_lib/line';

const STATE_TTL_MS = 10 * 60 * 1000;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

interface Cfg {
  channelId: string;
  channelSecret: string;
  stateSecret: string;
  appUrl: string;
}

function readCfg(): Cfg | null {
  const channelId = env('LINE_LOGIN_CHANNEL_ID');
  const channelSecret = env('LINE_LOGIN_CHANNEL_SECRET');
  if (!channelId || !channelSecret) return null;
  return {
    channelId,
    channelSecret,
    stateSecret: env('LINE_STATE_SECRET') || channelSecret,
    appUrl: (env('APP_URL') || 'https://stockcomic.com').replace(/\/+$/, ''),
  };
}

function redirectBack(cfg: Cfg, params: Record<string, string>): Response {
  const frag = new URLSearchParams(params).toString();
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${cfg.appUrl}/auth/line/callback#${frag}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

async function loginEnabled(): Promise<boolean> {
  const r = await supabaseRpc('line_public_config', {}, { service: true });
  if (r.error) return false;
  return Boolean((r.data as { login_enabled?: boolean } | null)?.login_enabled);
}

// ── POST: เริ่ม ───────────────────────────────────────────────────────────────
async function start(req: Request): Promise<Response> {
  const cfg = readCfg();
  if (!cfg) return json(503, { error: 'LINE_NOT_CONFIGURED' });
  if (!(await loginEnabled())) return json(403, { error: 'LINE_LOGIN_DISABLED' });

  let body: { mode?: string; client_nonce?: string; next?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json(400, { error: 'BAD_REQUEST' });
  }
  const mode = body.mode === 'link' ? 'link' : 'login';
  const clientNonce = typeof body.client_nonce === 'string' ? body.client_nonce : '';
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(clientNonce)) return json(400, { error: 'BAD_REQUEST' });

  let uid: string | undefined;
  if (mode === 'link') {
    const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const user = bearer ? await supabaseAuthUserStrict(bearer) : null;
    if (!user) return json(401, { error: 'LOGIN_REQUIRED' });
    uid = user.id;
  }

  const nonce = randomToken(16);
  const state = await signLineState(
    {
      m: mode,
      n: nonce,
      c: clientNonce,
      x: safeNextPath(body.next, mode === 'link' ? '/me/settings/line' : '/'),
      u: uid,
      e: Date.now() + STATE_TTL_MS,
    },
    cfg.stateSecret,
  );

  return json(200, {
    url: buildAuthorizeUrl({
      channelId: cfg.channelId,
      redirectUri: `${cfg.appUrl}/api/line-login`,
      state,
      nonce,
    }),
  });
}

// ── GET: callback ───────────────────────────────────────────────────────────
interface LineProfile {
  sub: string;
  name: string;
}

async function exchange(cfg: Cfg, code: string, nonce: string): Promise<LineProfile | null> {
  const tokenRes = await fetch('https://api.line.me/oauth2/v2.1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: `${cfg.appUrl}/api/line-login`,
      client_id: cfg.channelId,
      client_secret: cfg.channelSecret,
    }),
  });
  if (!tokenRes.ok) return null;
  const tok = (await tokenRes.json()) as { id_token?: string };
  if (!tok.id_token) return null;

  // ให้ LINE ตรวจลายเซ็น/อายุ/aud/nonce ของ id_token ให้ (ไม่ต้องจัดการ JWKS เอง)
  const verRes = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: tok.id_token, client_id: cfg.channelId, nonce }),
  });
  if (!verRes.ok) return null;
  const claims = (await verRes.json()) as { sub?: string; name?: string; aud?: string; nonce?: string };
  if (!claims.sub || claims.aud !== cfg.channelId || claims.nonce !== nonce) return null;
  return { sub: claims.sub, name: String(claims.name ?? '') };
}

async function callback(req: Request): Promise<Response> {
  const cfg = readCfg();
  if (!cfg) return json(503, { error: 'LINE_NOT_CONFIGURED' });

  const q = new URL(req.url).searchParams;
  const state = await verifyLineState(q.get('state') || '', cfg.stateSecret);
  if (!state) return redirectBack(cfg, { error: 'state', c: '', x: '/' });

  const back = { c: state.c, x: state.x };
  if (q.get('error')) return redirectBack(cfg, { error: 'cancelled', ...back });
  const code = q.get('code') || '';
  if (!code) return redirectBack(cfg, { error: 'cancelled', ...back });
  if (!(await loginEnabled())) return redirectBack(cfg, { error: 'disabled', ...back });

  try {
    const profile = await exchange(cfg, code, state.n);
    if (!profile) return redirectBack(cfg, { error: 'exchange', ...back });

    // ── ผูกกับบัญชีที่ล็อกอินอยู่ ──
    if (state.m === 'link' && state.u) {
      const r = await supabaseRpc(
        'line_link_identity',
        { p_line_user_id: profile.sub, p_user_id: state.u, p_display_name: profile.name },
        { service: true },
      );
      if (r.error) {
        if (r.error.includes('LINE_ALREADY_LINKED')) return redirectBack(cfg, { error: 'already_linked', ...back });
        if (r.error.includes('USER_ALREADY_HAS_LINE')) return redirectBack(cfg, { error: 'has_line', ...back });
        console.error('[line-login] link failed', r.error);
        return redirectBack(cfg, { error: 'server', ...back });
      }
      return redirectBack(cfg, { linked: '1', ...back });
    }

    // ── ล็อกอิน / สมัครใหม่ ──
    const findUser = async (): Promise<{ user_id: string; email: string } | null> => {
      const f = await supabaseRpc('line_find_user', { p_line_user_id: profile.sub }, { service: true });
      if (f.error) throw new Error(f.error);
      const d = f.data as { user_id?: string; email?: string } | null;
      return d?.user_id && d.email ? { user_id: d.user_id, email: d.email } : null;
    };

    let found = await findUser();
    let isNew = false;
    if (!found) {
      const email = placeholderEmailFor(profile.sub);
      let userId: string;
      try {
        userId = await adminCreateUser({
          email,
          displayName: profile.name || 'ผู้ใช้ LINE',
          lineUserId: profile.sub,
        });
      } catch (e) {
        // อาจมีคำขอซ้อนที่สร้างไปแล้ว → ลองหาอีกรอบก่อนยอมแพ้
        found = await findUser();
        if (!found) throw e;
        userId = found.user_id;
      }
      if (!found) {
        const l = await supabaseRpc(
          'line_link_identity',
          { p_line_user_id: profile.sub, p_user_id: userId, p_display_name: profile.name },
          { service: true },
        );
        if (l.error) throw new Error(l.error);
        await setProfileDisplayName(userId, profile.name);
        found = { user_id: userId, email };
        isNew = true;
      }
    }

    const tokenHash = await adminMagicLinkTokenHash(found.email);
    return redirectBack(cfg, { th: tokenHash, new: isNew ? '1' : '0', ...back });
  } catch (e) {
    // ไม่ log โทเค็น/โค้ด — ข้อความ error เท่านั้น
    console.error('[line-login] failed', e instanceof Error ? e.message : 'unknown');
    return redirectBack(cfg, { error: 'server', ...back });
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'POST') return start(req);
  if (req.method === 'GET') return callback(req);
  return json(405, { error: 'METHOD_NOT_ALLOWED' });
}
