# stockcomic-media (Cloudflare Worker + R2)

Serves manga covers/pages from R2. On first miss, copies the object from Supabase Storage once, then subsequent reads are R2-only (zero egress fees).

## Buckets (account `765de64a…`)

| Bucket | Access |
|--------|--------|
| `stockcomic-covers` | public via Worker `/covers/*` (+ r2.dev) |
| `stockcomic-manga` | private via Worker `/pages/*?exp=&sig=` |

## Live Worker

`https://stockcomic-media.stockcomic-media.workers.dev`

## Deploy / secrets

```bash
cd workers/media
npx wrangler deploy
npx wrangler secret put MEDIA_SIGNING_SECRET
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY   # required for copy-on-miss
```

`MEDIA_SIGNING_SECRET` is already set on the Worker for the first deploy.
You must still add `SUPABASE_SERVICE_ROLE_KEY` (Dashboard → Workers → stockcomic-media → Settings → Variables).

## App / Vercel env

| Name | Where | Purpose |
|------|--------|---------|
| `VITE_MEDIA_BASE_URL` | Vercel (build) | `https://stockcomic-media.stockcomic-media.workers.dev` |
| `MEDIA_BASE_URL` | Vercel | same URL for Edge `/api/cover` + `/api/media-sign-pages` |
| `MEDIA_SIGNING_SECRET` | Vercel | must match Worker secret |
