import type { Chapter, CountryAccessMode, SessionUser, Work } from './types';

export type EpisodeState = 'free' | 'unlocked' | 'follow' | 'locked';

export function isCountryAllowed(
  mode: CountryAccessMode | undefined,
  codes: string[] | undefined,
  userCountry: string | null,
): boolean {
  const m = mode ?? 'none';
  if (m === 'none') return true;
  const list = (codes ?? []).map((c) => c.toUpperCase());
  if (!userCountry) return false;
  const cc = userCountry.toUpperCase();
  if (m === 'block') return !list.includes(cc);
  if (m === 'allow') return list.includes(cc);
  return true;
}

export function needsPhoneVerify(
  work: Pick<Work, 'require_phone_verify'>,
  user: SessionUser | null | undefined,
): boolean {
  if (!work.require_phone_verify) return false;
  return !user?.phone_verified_at;
}

export function isFreeEpisode(_work: Work, chapter: Chapter): boolean {
  // Soft-launch: ราคา/ฟรีตั้งรายตอนเท่านั้น — ไม่ใช้ free_episode_count ทับตอนที่ตั้ง coin แล้ว
  return chapter.pricing === 'free' || !(Number(chapter.coin_price) > 0);
}

export function episodeState(
  work: Work,
  chapter: Chapter,
  opts: { unlocked: boolean; following: boolean },
): EpisodeState {
  if (isFreeEpisode(work, chapter)) return 'free';
  if (opts.unlocked) return 'unlocked';
  if (chapter.follow_free && opts.following) return 'unlocked';
  if (chapter.follow_free) return 'follow';
  return 'locked';
}

export function canReadEpisode(
  work: Work,
  chapter: Chapter,
  opts: { unlocked: boolean; following: boolean },
): boolean {
  const state = episodeState(work, chapter, opts);
  return state === 'free' || state === 'unlocked';
}

/** Path ไปหน้าอ่าน — ใช้จากประวัติ / continue / reader nav */
export function readPathFor(work: Pick<Work, 'id' | 'kind'>, chapterId: string): string {
  return work.kind === 'manga'
    ? `/read/manga/${work.id}/${chapterId}`
    : `/read/novel/${work.id}/${chapterId}`;
}

export function seriesPathFor(work: Pick<Work, 'slug'>): string {
  return `/works/${work.slug}`;
}
