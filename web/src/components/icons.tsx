import type { CategoryIconKey } from '../lib/types';

type IconProps = {
  size?: number;
  className?: string;
};

const base = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
};

export function IconSearch({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-3.6-3.6" />
    </svg>
  );
}

export function IconBack({ size = 20, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M15 6 9 12l6 6" />
    </svg>
  );
}

export function IconChevronRight({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function IconExternalLink({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M14 4h6v6" />
      <path d="M10 14 20 4" />
      <path d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

export function IconChevronLeft({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="m15 6-6 6 6 6" />
    </svg>
  );
}

export function IconChevronDown({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function IconChevronUp({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="m6 15 6-6 6 6" />
    </svg>
  );
}

/** Filled triangle caret — settings / FAQ list rows */
export function IconCaretRight({ size = 14, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden fill="currentColor">
      <path d="M9 5.5v13l10-6.5L9 5.5z" />
    </svg>
  );
}

export function IconArrowRight({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

export function IconArrowLeft({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </svg>
  );
}

export function IconTrophy({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M8 4h8v5.5a4 4 0 0 1-8 0V4z" />
      <path d="M8 5.5H5.5A2.5 2.5 0 0 0 5.5 10.5H8M16 5.5h2.5a2.5 2.5 0 0 1 0 5H16" />
      <path d="M12 13.5v2.5M9.5 20h5M10.5 16h3a1 1 0 0 1 1 1v1.5h-5V17a1 1 0 0 1 1-1z" />
    </svg>
  );
}

export function IconCrown({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 16.5 6.2 8.5 10 12l2-6.5L14 12l3.8-3.5L20 16.5H4z" />
      <path d="M5 19h14" />
    </svg>
  );
}

export function IconUser({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5.5 19.2c1.3-3.1 3.6-4.6 6.5-4.6s5.2 1.5 6.5 4.6" />
    </svg>
  );
}

export function IconUserPlus({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="9.5" cy="8" r="3" />
      <path d="M3.5 19c1.2-2.9 3.3-4.3 6-4.3s4.8 1.4 6 4.3" />
      <path d="M17 8v6M14 11h6" />
    </svg>
  );
}

export function IconBan({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M6.2 6.2 17.8 17.8" />
    </svg>
  );
}

export function IconDevices({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="4.5" width="17" height="12" rx="2" />
      <path d="M8 20.5h8M12 16.5v4" />
    </svg>
  );
}

export function IconPhone({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="7.5" y="3.5" width="9" height="17" rx="2" />
      <path d="M11 17.5h2" />
    </svg>
  );
}

export function IconChevronsUpDown({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M8 9l4-4 4 4" />
      <path d="M8 15l4 4 4-4" />
    </svg>
  );
}

export function IconSettings({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M4.9 7.1l1.6 1.5M17.5 15.4l1.6 1.5M3.5 12h2.2M18.3 12h2.2M4.9 16.9l1.6-1.5M17.5 8.6l1.6-1.5" />
    </svg>
  );
}

export function IconLogOut({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M10 4.5H6.5A2 2 0 0 0 4.5 6.5v11A2 2 0 0 0 6.5 19.5H10" />
      <path d="M13.5 12H20M17 8.5 20.5 12 17 15.5" />
    </svg>
  );
}

export function IconLogIn({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="M15 8l4 4-4 4" />
      <path d="M9 12h10" />
    </svg>
  );
}

export function IconGoogle({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="#4285F4" d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.98-4.33 2.98-7.33z" />
      <path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.63-2.44l-3.24-2.5c-.9.6-2.05.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H3.06v2.58A10 10 0 0 0 12 22z" />
      <path fill="#FBBC05" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.52H3.06a10 10 0 0 0 0 8.96L6.4 13.9z" />
      <path fill="#EA4335" d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.96 9.96 0 0 0 12 2a10 10 0 0 0-8.94 5.52L6.4 10.1C7.19 7.74 9.4 5.98 12 5.98z" />
    </svg>
  );
}

export function IconLine({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#06C755" />
      <path
        fill="#fff"
        d="M17.35 10.2c0-2.7-2.78-4.9-6.2-4.9s-6.2 2.2-6.2 4.9c0 2.42 2.15 4.45 5.06 4.82.2.04.47.13.53.3.06.16.04.4.02.56l-.09.54c-.03.16-.13.63.56.35.69-.3 3.7-2.18 5.05-3.72.95-.95 1.27-1.93 1.27-2.85z"
      />
    </svg>
  );
}

export function IconFacebook({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <circle cx="12" cy="12" r="10" fill="#1877F2" />
      <path
        fill="#fff"
        d="M13.2 17.5v-5.1h1.55l.23-2H13.2V9.2c0-.55.16-1 .98-1h1.12V6.15c-.2-.03-.86-.1-1.72-.1-1.78 0-2.92 1.05-2.92 2.92v1.43H9.2v2h1.46v5.1h2.54z"
      />
    </svg>
  );
}

/** โลโก้ X (Twitter เดิม) — ไม่ใช่ IconX ซึ่งเป็นปุ่มปิด */
export function IconSocialX({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#0F1419" stroke="rgba(255,255,255,0.22)" strokeWidth="0.8" />
      <path
        fill="#fff"
        transform="translate(5.4 5.4) scale(0.55)"
        d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
      />
    </svg>
  );
}

export function IconHome({ size = 22, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />
    </svg>
  );
}

export function IconRank({ size = 22, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M5 20V10M12 20V4M19 20v-7" />
    </svg>
  );
}

export function IconShelf({ size = 22, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M5 5h14v14H5zM5 12h14M12 5v14" />
    </svg>
  );
}

export function IconBookmark({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M7 4.5h10a1 1 0 0 1 1 1v14l-6-3.2-6 3.2v-14a1 1 0 0 1 1-1z" />
    </svg>
  );
}

export function IconBell({ size = 20, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 5 2 6.5 2 6.5H4.5S6.5 14.5 6.5 9.5" />
      <path d="M10 18.5a2 2 0 0 0 4 0" />
    </svg>
  );
}

export function IconMegaphone({ size = 20, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 10v4a1 1 0 0 0 1 1h2l8 4V5L7 9H5a1 1 0 0 0-1 1z" />
      <path d="M18.5 9a4 4 0 0 1 0 6" />
      <path d="M8 15l1.2 4.2a1 1 0 0 0 1 .8h1.1" />
    </svg>
  );
}

export function IconStar({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="m12 3.4 2.5 5.1 5.6.8-4 3.9.9 5.6L12 16.2 6.9 19l.9-5.6-4-3.9 5.6-.8z" />
    </svg>
  );
}

export function IconEye({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}

export function IconPencil({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M12.5 5.5 18.5 11.5" />
      <path d="M4 20v-4.2L15.2 4.6a1.6 1.6 0 0 1 2.3 0l1.9 1.9a1.6 1.6 0 0 1 0 2.3L8.2 20H4Z" />
    </svg>
  );
}

export function IconLogout({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M10 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3" />
      <path d="M15 8l4 4-4 4" />
      <path d="M10 12h9" />
    </svg>
  );
}

export function IconPlus({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

export function IconTrash({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 7h16" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
      <path d="M6.5 7l.8 12.2A1.5 1.5 0 0 0 8.8 20.5h6.4a1.5 1.5 0 0 0 1.5-1.3L17.5 7" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

export function IconEyeOff({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M3 3l18 18" />
      <path d="M10.6 10.6a2.8 2.8 0 0 0 3.9 3.9" />
      <path d="M7.1 7.3C4.6 8.7 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.9-.4 4.1-1" />
      <path d="M13.1 6.6c.7-.1 1.4-.1 2.1-.1 6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.7 3.2" />
    </svg>
  );
}

export function IconCoin({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.5v9M9.2 9.4c.7-1 1.9-1.5 2.8-1.5 1.6 0 2.8.9 2.8 2.2s-1.2 2.2-2.8 2.2H11c-1.6 0-2.8.9-2.8 2.2 0 1.3 1.3 2.2 3 2.2.9 0 2-.4 2.7-1.3" />
    </svg>
  );
}

export function IconDiamond({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M3.5 9.5 7.5 4.5h9l4 5-7.5 10.5L3.5 9.5z" />
      <path d="M3.5 9.5h17M8 4.5 10.5 9.5 12 4.5 13.5 9.5 16 4.5" />
    </svg>
  );
}

export function IconSun({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.2M12 19v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.8 12h2.2M19 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
    </svg>
  );
}

export function IconMoon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M19.5 13.2A7.5 7.5 0 0 1 10.8 4.5 7.6 7.6 0 1 0 19.5 13.2z" />
    </svg>
  );
}

export function IconCheck({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}

export function IconMail({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="m4 7.5 8 6 8-6" />
    </svg>
  );
}

export function IconLock({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </svg>
  );
}

export function IconFlag({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M6 21V4.5" />
      <path d="M6 4.5h10.5l-2.2 3.6 2.2 3.6H6" />
    </svg>
  );
}

export function IconScales({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M12 3v18" />
      <path d="M8 21h8" />
      <path d="M4.5 8h15" />
      <path d="M7 8l-3.5 6.5h7L7 8z" />
      <path d="M17 8l-3.5 6.5h7L17 8z" />
    </svg>
  );
}

export function IconCopy({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M6.5 15.5H5.5A2 2 0 0 1 3.5 13.5v-8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function IconBold({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M7 5h6.5a3.5 3.5 0 0 1 0 7H7z" />
      <path d="M7 12h7.5a3.5 3.5 0 0 1 0 7H7z" />
    </svg>
  );
}

export function IconItalic({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M10 5h9M5 19h9M14.5 5 9.5 19" />
    </svg>
  );
}

export function IconUnderline({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M7 5v6a5 5 0 0 0 10 0V5" />
      <path d="M5 19h14" />
    </svg>
  );
}

export function IconStrike({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M5 12h14" />
      <path d="M16.5 7.5C15.6 6.3 14 5.5 12 5.5c-2.8 0-4.5 1.4-4.5 3.3 0 1.2.6 2.1 2.2 2.7M7.5 16.2c.8 1.2 2.3 2.3 4.5 2.3 2.9 0 4.8-1.5 4.8-3.5" />
    </svg>
  );
}

export function IconAlignLeft({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 6h16M4 12h10M4 18h14" />
    </svg>
  );
}

export function IconAlignCenter({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 6h16M7 12h10M5 18h14" />
    </svg>
  );
}

export function IconAlignRight({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 6h16M10 12h10M6 18h14" />
    </svg>
  );
}

export function IconLink({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M10 13a5 5 0 0 0 7.1.1l1.8-1.8a5 5 0 0 0-7.1-7.1L10.5 5.5" />
      <path d="M14 11a5 5 0 0 0-7.1-.1L5.1 12.7a5 5 0 0 0 7.1 7.1l1.3-1.3" />
    </svg>
  );
}

export function IconUndo({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M9 8 5 12l4 4" />
      <path d="M5 12h9a5 5 0 0 1 0 10h-1" />
    </svg>
  );
}

export function IconRedo({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="m15 8 4 4-4 4" />
      <path d="M19 12H10a5 5 0 0 0 0 10h1" />
    </svg>
  );
}

export function IconRefresh({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M21 12a9 9 0 1 1-2.6-6.4" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

export function IconCode({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="m8 7-5 5 5 5M16 7l5 5-5 5" />
    </svg>
  );
}

export function IconInfo({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 10.5v5.5M12 7.5h.01" />
    </svg>
  );
}

/** แลกเปลี่ยน: ลูกศรสองทิศทาง */
export function IconExchange({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" />
    </svg>
  );
}

export function IconWarning({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M12 3.8 21.2 19.5H2.8L12 3.8Z" />
      <path d="M12 10v4.5M12 17.2h.01" />
    </svg>
  );
}

export function IconBolt({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M13 2.8 4.8 13.4h6.1L10 21.2l8.2-10.6h-6.1L13 2.8Z" />
    </svg>
  );
}

export function IconX({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M7 7l10 10M17 7 7 17" />
    </svg>
  );
}

export function IconCalendar({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M8 3.5V7M16 3.5V7M3.5 10h17" />
    </svg>
  );
}

export function IconGift({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 11h16v9.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20.5V11z" />
      <path d="M3.5 7.5h17v3.5h-17zM12 7.5v14.5M12 7.5c0-2.2-1.3-3.5-2.8-3.5S6.5 5.3 7.8 7.2C8.6 8.3 10 8.8 12 7.5zM12 7.5c0-2.2 1.3-3.5 2.8-3.5S17.5 5.3 16.2 7.2C15.4 8.3 14 8.8 12 7.5z" />
    </svg>
  );
}

export function IconBook({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15.5H7.5A2.5 2.5 0 0 0 5 21" />
      <path d="M5 5.5v15.5" />
    </svg>
  );
}

export function IconFolder({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M3.5 8.5V7a2 2 0 0 1 2-2h4.2l1.8 2H18.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-7.5z" />
    </svg>
  );
}

export function IconImage({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m7.5 16.5 3.2-3.2 2.3 2.3 2.4-3.1 3.1 4" />
    </svg>
  );
}

export function IconUpload({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M12 16.5V8" />
      <path d="m8.5 11 3.5-3.5L15.5 11" />
      <path d="M5 16.5v1.2A1.8 1.8 0 0 0 6.8 19.5h10.4a1.8 1.8 0 0 0 1.8-1.8v-1.2" />
    </svg>
  );
}

export function IconDownload({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M12 7.5V16" />
      <path d="m8.5 12.5 3.5 3.5 3.5-3.5" />
      <path d="M5 16.5v1.2A1.8 1.8 0 0 0 6.8 19.5h10.4a1.8 1.8 0 0 0 1.8-1.8v-1.2" />
    </svg>
  );
}

export function IconInstall({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="6.2" y="3.4" width="11.6" height="17.2" rx="2.2" />
      <path d="M12 8.2v6.2" />
      <path d="m9.4 12.2 2.6 2.6 2.6-2.6" />
      <path d="M10.2 18.2h3.6" />
    </svg>
  );
}

export function IconGlobe({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M3.75 12h16.5" />
      <path d="M12 3.75c2.4 2.6 2.4 13.9 0 16.5" />
      <path d="M12 3.75c-2.4 2.6-2.4 13.9 0 16.5" />
    </svg>
  );
}

export function IconArchive({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="4.5" width="17" height="4" rx="1.2" />
      <path d="M5.5 8.5v9.2A1.8 1.8 0 0 0 7.3 19.5h9.4a1.8 1.8 0 0 0 1.8-1.8V8.5" />
      <path d="M10 12.5h4" />
    </svg>
  );
}

export function IconSave({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M5.5 4.5h10.2L18.5 7.3V19.5H5.5z" />
      <path d="M8 4.5v4.8h7.2V4.5" />
      <path d="M8 19.5v-6.2h8V19.5" />
    </svg>
  );
}

export function IconThumbsUp({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M7.5 11v9.5H5.2A1.7 1.7 0 0 1 3.5 18.8v-6.1c0-.9.7-1.7 1.7-1.7H7.5z" />
      <path d="M7.5 11.5 10.2 4.8c.3-.8 1.2-1.2 2-1 .7.2 1.1.9 1 1.6l-.4 2.6h5.1c1.4 0 2.4 1.3 2.1 2.6l-1.2 6.2c-.3 1.3-1.4 2.2-2.7 2.2H7.5" />
    </svg>
  );
}

export function IconThumbsDown({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M7.5 13V3.5H5.2A1.7 1.7 0 0 0 3.5 5.2v6.1c0 .9.7 1.7 1.7 1.7H7.5z" />
      <path d="M7.5 12.5 10.2 19.2c.3.8 1.2 1.2 2 1 .7-.2 1.1-.9 1-1.6l-.4-2.6h5.1c1.4 0 2.4-1.3 2.1-2.6l-1.2-6.2c-.3-1.3-1.4-2.2-2.7-2.2H7.5" />
    </svg>
  );
}

export function IconTrend({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 16.5 9.5 11l3.2 3.2L19.5 7.5" />
      <path d="M14.5 7.5H19.5V12.5" />
    </svg>
  );
}

export function IconCart({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4 5.5h2.2l1.4 10.2h10.3l1.6-7.4H7.2" />
      <circle cx="9.2" cy="18.2" r="1.2" />
      <circle cx="16.2" cy="18.2" r="1.2" />
    </svg>
  );
}

export function IconCash({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="6.5" width="17" height="11" rx="2" />
      <circle cx="12" cy="12" r="2.4" />
      <path d="M7 9.2v5.6M17 9.2v5.6" />
    </svg>
  );
}

export function IconBank({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M3.5 10.5 12 4.5l8.5 6" />
      <path d="M5 10.5v7.5h14v-7.5" />
      <path d="M3.5 18.5h17" />
      <path d="M8 13.5v4.5M12 13.5v4.5M16 13.5v4.5" />
    </svg>
  );
}

export function IconCard({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="6.5" width="17" height="11" rx="2" />
      <path d="M3.5 10.5h17" />
      <path d="M7 14.5h4" />
    </svg>
  );
}

export function IconClock({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M12 8v4.5l3 2" />
    </svg>
  );
}

export function IconZap({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M13 2.5 5.5 13.5H12l-1 8 7.5-11H12l1-8z" />
    </svg>
  );
}

export function IconSparkles({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M12 5 13.15 8.85 17 10 13.15 11.15 12 15 10.85 11.15 7 10l3.85-1.15z" />
      <path d="M17.5 15.2 18.05 16.85 19.7 17.4 18.05 17.95 17.5 19.6 16.95 17.95 15.3 17.4l1.65-.55z" />
    </svg>
  );
}

export function IconHeart({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M12 20s-6.5-4.2-8.7-7.8C1.4 9.2 3.2 6 6.4 6c1.8 0 3.1 1 3.9 2.1C11 7 12.3 6 14.1 6c3.2 0 5 3.2 3.1 6.2C18.5 15.8 12 20 12 20z" />
    </svg>
  );
}

export function IconChat({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M5.5 5.5h13a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H11l-4 3.2V16.5h-1.5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z" />
      <path d="M8.5 10h7M8.5 13h4.5" />
    </svg>
  );
}

export function IconGhost({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M6 10a6 6 0 0 1 12 0v9l-2.2-1.6L13.5 19 12 17.6 10.5 19 8.2 17.4 6 19z" />
      <circle cx="9.5" cy="10.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="10.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconMasks({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M4.5 8.5c0-2.5 2.2-4 4.5-4 1.4 0 2.6.5 3.4 1.3.8-.8 2-1.3 3.4-1.3 2.3 0 4.5 1.5 4.5 4 0 4.2-3.2 7-7.9 9.2C8.7 15.5 4.5 12.7 4.5 8.5z" />
      <path d="M9 10.5c.4.7 1 1.1 1.6 1.1M15 10.5c-.4.7-1 1.1-1.6 1.1" />
    </svg>
  );
}

export function IconRocket({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M5.5 15.5 4 20l4.5-1.5" />
      <path d="M14.5 4.5c2.8 1 5.2 3.4 6 6.2-2.3 3.5-6.2 6.7-9.4 8.1l-4.9-4.9c1.4-3.2 4.6-7.1 8.3-9.4z" />
      <circle cx="14.2" cy="9.8" r="1.4" />
    </svg>
  );
}

export function IconMore({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconList({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M9 7h11M9 12h11M9 17h11" />
      <path d="M5 7h.01M5 12h.01M5 17h.01" />
    </svg>
  );
}

export function IconListOrdered({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M10 7h10M10 12h10M10 17h10" />
      <path d="M4.5 6.5h1.2v4M4 16.2c.3-.7 1.8-.8 1.8.2 0 .8-1.8 1.2-1.8 2.1h2.1" />
    </svg>
  );
}

export function IconQuote({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <path d="M8.5 10.5H6A2.5 2.5 0 0 1 6 5.5h1.2A3.2 3.2 0 0 1 10.5 9v6.5H6.2" />
      <path d="M18 10.5h-2.5A2.5 2.5 0 0 1 15.5 5.5h1.2A3.2 3.2 0 0 1 20 9v6.5h-4.3" />
    </svg>
  );
}

export function IconImageFull({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="6" width="17" height="12" rx="2" />
    </svg>
  );
}

export function IconImageLeft({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M14 7h6.5M14 11h6.5M3.5 17h17" />
    </svg>
  );
}

export function IconImageRight({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="12.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M3.5 7H10M3.5 11H10M3.5 17h17" />
    </svg>
  );
}

export function IconImages({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...base}>
      <rect x="3.5" y="7.5" width="8" height="9" rx="1.5" />
      <rect x="12.5" y="7.5" width="8" height="9" rx="1.5" />
    </svg>
  );
}

export function CategoryIcon({
  name,
  size = 16,
  className,
}: {
  name: CategoryIconKey | string;
  size?: number;
  className?: string;
}) {
  switch (name) {
    case 'zap':
      return <IconZap size={size} className={className} />;
    case 'sparkles':
      return <IconSparkles size={size} className={className} />;
    case 'heart':
      return <IconHeart size={size} className={className} />;
    case 'ghost':
      return <IconGhost size={size} className={className} />;
    case 'masks':
      return <IconMasks size={size} className={className} />;
    case 'rocket':
      return <IconRocket size={size} className={className} />;
    case 'search':
      return <IconSearch size={size} className={className} />;
    case 'book':
    default:
      return <IconBook size={size} className={className} />;
  }
}
