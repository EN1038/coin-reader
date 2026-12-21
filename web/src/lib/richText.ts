const ALLOWED_TAGS = new Set([
  'P', 'BR', 'DIV', 'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE',
  'UL', 'OL', 'LI', 'A', 'H1', 'H2', 'H3', 'HR', 'BLOCKQUOTE',
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  A: new Set(['href', 'title', 'target', 'rel']),
  SPAN: new Set(['style']),
  DIV: new Set(['style', 'class']),
  P: new Set(['style']),
  IMG: new Set(['src', 'alt', 'title']),
  FIGURE: new Set(['class']),
  FIGCAPTION: new Set([]),
};

const LEARN_CLASSES = new Set([
  'learn-img',
  'learn-img-full',
  'learn-img-left',
  'learn-img-right',
  'learn-img-pair',
  'learn-img-trio',
]);

export type SanitizeOptions = {
  /** Allow <img> with https:// or site-relative src (admin-authored pages only). */
  allowImages?: boolean;
  /** Keep learning-article image layout classes and figures. */
  learnLayout?: boolean;
};

function sanitizeStyle(style: string): string {
  return style
    .split(';')
    .map((part) => part.trim())
    .filter((part) => {
      const key = part.split(':')[0]?.trim().toLowerCase() ?? '';
      return key === 'text-align' || key === 'font-size' || key === 'color' || key === 'background-color';
    })
    .join('; ');
}

function safeImageSrc(src: string): boolean {
  const value = src.trim();
  return /^https:\/\//i.test(value)
    || (value.startsWith('/') && !value.startsWith('//'))
    || /^data:image\/(png|jpeg|webp);base64,/i.test(value);
}

function learnClass(value: string): string {
  return value
    .split(/\s+/)
    .filter((name) => LEARN_CLASSES.has(name))
    .join(' ');
}

function walk(node: Node, out: DocumentFragment | HTMLElement, opts: SanitizeOptions) {
  if (node.nodeType === Node.TEXT_NODE) {
    out.appendChild(document.createTextNode(node.textContent ?? ''));
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName;
  const isAllowedImg = tag === 'IMG' && opts.allowImages === true;
  const isLearnFigure = opts.learnLayout === true && (tag === 'FIGURE' || tag === 'FIGCAPTION');
  if (!ALLOWED_TAGS.has(tag) && !isAllowedImg && !isLearnFigure) {
    el.childNodes.forEach((child) => walk(child, out, opts));
    return;
  }
  const next = document.createElement(tag.toLowerCase());
  const allowed = new Set(ALLOWED_ATTRS[tag] ?? []);
  if (opts.learnLayout && (tag === 'IMG' || tag === 'FIGURE')) allowed.add('class');
  if (allowed.size) {
    for (const attr of Array.from(el.attributes)) {
      if (!allowed.has(attr.name.toLowerCase())) continue;
      if (attr.name === 'href') {
        const href = attr.value.trim();
        if (/^https?:\/\//i.test(href) || href.startsWith('/') || href.startsWith('#')) {
          next.setAttribute('href', href);
        }
        continue;
      }
      if (attr.name === 'src') {
        const src = attr.value.trim();
        if (safeImageSrc(src)) next.setAttribute('src', src);
        continue;
      }
      if (attr.name === 'style') {
        const cleaned = sanitizeStyle(attr.value);
        if (cleaned) next.setAttribute('style', cleaned);
        continue;
      }
      if (attr.name === 'class') {
        if (opts.learnLayout && (tag === 'IMG' || tag === 'FIGURE')) {
          const cleaned = learnClass(attr.value);
          if (cleaned) next.setAttribute('class', cleaned);
          continue;
        }
        // Legal CMS callout only — do not allow arbitrary classes
        if (/\bcallout\b/.test(attr.value)) next.setAttribute('class', 'callout');
        continue;
      }
      if (attr.name === 'target') {
        next.setAttribute('target', '_blank');
        next.setAttribute('rel', 'noopener noreferrer');
        continue;
      }
      next.setAttribute(attr.name, attr.value);
    }
  }
  if (isAllowedImg) {
    if (!next.getAttribute('src')) return;
    next.setAttribute('loading', 'lazy');
    out.appendChild(next);
    return;
  }
  el.childNodes.forEach((child) => walk(child, next, opts));
  if (tag === 'FIGURE' && !next.querySelector('img')) return;
  out.appendChild(next);
}

/** Strip unsafe tags/attrs for synopsis HTML stored from the writer editor. */
export function sanitizeRichHtml(html: string, opts: SanitizeOptions = {}): string {
  if (!html?.trim()) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const frag = document.createDocumentFragment();
  doc.body.childNodes.forEach((child) => walk(child, frag, opts));
  const wrap = document.createElement('div');
  wrap.appendChild(frag);
  return wrap.innerHTML;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Convert legacy plain-text synopsis into simple HTML for the editor. */
export function plainTextToRichHtml(raw: string, opts: SanitizeOptions = {}): string {
  if (!raw.trim()) return '';
  if (/<[a-z][\s\S]*>/i.test(raw)) return sanitizeRichHtml(raw, opts);
  return raw
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function richHtmlToPlainPreview(html: string): string {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

/** First image URL inside sanitized article HTML, used as a fallback cover. */
export function firstRichImageSrc(html: string): string {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  return doc.body.querySelector('img')?.getAttribute('src')?.trim() ?? '';
}
