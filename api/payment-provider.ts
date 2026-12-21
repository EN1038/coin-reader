/**
 * Public payment provider for the top-up page.
 * Returns no secrets. Beam is the only live gateway.
 */
export const config = { runtime: 'edge' };

import { beamEnabled } from './_lib/beam';

export default async function handler(): Promise<Response> {
  const provider = beamEnabled() ? 'beam' : 'none';
  return new Response(JSON.stringify({ ok: true, provider }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}
