/** UI-only feature gates. Do not mirror these into DB / collection_settings. */
export const TWILIGHT_COLLECTION_HIDDEN = true;

/* HIDDEN FOR NOW — Twilight Collection (frames/backgrounds/collectibles, achievements, fan rewards,
   identity/share card, wrapped, creator yearly, events, supporter bridge)
   To restore: search the repo for "TWILIGHT_COLLECTION_HIDDEN" and undo every marked spot:
   - App.tsx reader routes (me/collection, me/collection/discover, me/settings/collection, me/stats,
     me/achievements, me/identity, me/wrapped, share/identity/:token, events, events/:slug, writer/yearly)
   - App.tsx admin/writer redirects from commit 9520060 (admin collection/achievements/creator-rewards/events/identity,
     writer stats/rewards/identity) + AdminLayout.tsx / WriterLayout.tsx nav comments
   - SettingsPage "Twilight Collection" group
   - ProfilePage look-picker button/modal + collection background
   - SeriesPage / AuthorPage CreatorFanRewardsPanel
   - WriterLayout /writer/yearly menu (desktop + mobile)
   - notifications.ts hidden kinds (achievement, collection, creator_reward)
   - api/sitemap.ts /events + web/public/robots.txt Allow: /events
   NOTE: backend flags in collection_settings are still ON — this is UI-only hiding. */
