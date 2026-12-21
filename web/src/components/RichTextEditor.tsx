import { useEffect, useRef, useState, type ReactNode } from 'react';
import { plainTextToRichHtml, sanitizeRichHtml } from '../lib/richText';
import { notifyCode, notifyError } from '../lib/errors';
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconBold,
  IconCode,
  IconImage,
  IconImageFull,
  IconImageLeft,
  IconImageRight,
  IconImages,
  IconItalic,
  IconLink,
  IconList,
  IconListOrdered,
  IconQuote,
  IconRedo,
  IconStrike,
  IconTrash,
  IconUnderline,
  IconUndo,
} from './icons';

type ImageLayout = 'learn-img-full' | 'learn-img-left' | 'learn-img-right';

type Props = {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  /** Keep <img src="https://…"> (legal guide page only). Default: images are stripped. */
  allowImages?: boolean;
  /** When set (with allowImages), the image button picks a local file and uploads it; returns a public https URL. */
  uploadImage?: (file: File) => Promise<string>;
  /** Article tools: headings, lists, quote, and image layouts. */
  articleTools?: boolean;
};

function ToolbarBtn({
  label,
  onClick,
  active,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`rte-btn${active ? ' on' : ''}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function escapeAttr(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = 'เขียนรายละเอียด…',
  ariaLabel = 'รายละเอียด',
  className = '',
  allowImages = false,
  uploadImage,
  articleTools = false,
}: Props) {
  const sanitizeOpts = { allowImages, learnLayout: articleTools };
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const savedRange = useRef<Range | null>(null);
  const imageCount = useRef(1);
  const selectedImg = useRef<HTMLImageElement | null>(null);
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const [codeMode, setCodeMode] = useState(false);
  const [code, setCode] = useState('');
  const [hasImage, setHasImage] = useState(false);
  const lastHtml = useRef('');

  useEffect(() => {
    const html = plainTextToRichHtml(value || '', { allowImages, learnLayout: articleTools });
    if (codeMode) {
      if (html !== lastHtml.current) {
        lastHtml.current = html;
        setCode(html);
      }
      return;
    }
    const el = ref.current;
    if (!el) return;
    if (el.innerHTML !== html) el.innerHTML = html || '';
    lastHtml.current = html;
  }, [value, codeMode, allowImages, articleTools]);

  function clearPick() {
    ref.current?.querySelectorAll('.learn-img-pick').forEach((node) => node.classList.remove('learn-img-pick'));
    selectedImg.current = null;
    setHasImage(false);
  }

  function emitFromEditor() {
    const el = ref.current;
    if (!el) return;
    const picked = el.querySelectorAll('.learn-img-pick');
    picked.forEach((node) => node.classList.remove('learn-img-pick'));
    const html = sanitizeRichHtml(el.innerHTML, sanitizeOpts);
    lastHtml.current = html;
    onChange(html);
    picked.forEach((node) => node.classList.add('learn-img-pick'));
  }

  function run(cmd: string, arg?: string) {
    ref.current?.focus();
    document.execCommand(cmd, false, arg);
    emitFromEditor();
  }

  function insertLink() {
    const url = window.prompt('ลิงก์ URL', 'https://');
    if (!url?.trim()) return;
    run('createLink', url.trim());
  }

  function captureSelection() {
    const sel = window.getSelection();
    const el = ref.current;
    savedRange.current = null;
    if (!sel || !el || sel.rangeCount === 0) return;
    const r = sel.getRangeAt(0);
    if (el.contains(r.commonAncestorContainer)) savedRange.current = r.cloneRange();
  }

  function restoreSelection() {
    const el = ref.current;
    el?.focus();
    const sel = window.getSelection();
    if (sel && savedRange.current) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    }
  }

  function insertHtml(html: string) {
    restoreSelection();
    run('insertHTML', html);
  }

  function insertImageHtml(src: string, alt: string) {
    const layout = articleTools ? ' class="learn-img learn-img-full"' : '';
    insertHtml(`<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}"${layout}>`);
  }

  function insertFigure(urls: string[]) {
    const kind = urls.length >= 3 ? 'learn-img-trio' : 'learn-img-pair';
    const imgs = urls
      .map((src) => `<img src="${escapeAttr(src)}" alt="" class="learn-img">`)
      .join('');
    insertHtml(`<figure class="learn-img ${kind}">${imgs}</figure><p><br></p>`);
  }

  function pickImage(count: number) {
    imageCount.current = count;
    captureSelection();
    if (uploadImage) {
      fileRef.current?.click();
      return;
    }
    const src = window.prompt('ลิงก์รูปภาพ (ต้องขึ้นต้นด้วย https://)', 'https://')?.trim();
    if (!src) return;
    if (!/^https:\/\/\S+$/i.test(src)) {
      notifyCode('VAL-204');
      return;
    }
    const alt = window.prompt('คำอธิบายรูป (alt) — เว้นว่างได้', '')?.trim() ?? '';
    insertImageHtml(src, alt);
  }

  async function onImageFiles(list: FileList | null) {
    if (!list?.length || !uploadImage) return;
    const files = Array.from(list).slice(0, imageCount.current);
    try {
      const urls: string[] = [];
      for (const file of files) urls.push(await uploadImage(file));
      if (urls.length >= 2 && articleTools) insertFigure(urls);
      else if (urls[0]) {
        const alt = window.prompt('คำอธิบายรูป (alt) — เว้นว่างได้', '')?.trim() ?? '';
        insertImageHtml(urls[0], alt);
      }
    } catch (err) {
      notifyError(err, { scope: 'legalImage' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function toggleCode() {
    if (codeMode) {
      const html = sanitizeRichHtml(codeRef.current?.value ?? code, sanitizeOpts);
      lastHtml.current = html;
      onChange(html);
      setCodeMode(false);
      return;
    }
    setCode(ref.current?.innerHTML || value || '');
    setCodeMode(true);
  }

  function setFontSize(px: string) {
    run('fontSize', '3');
    const el = ref.current;
    if (!el) return;
    el.querySelectorAll('font[size="3"]').forEach((node) => {
      const span = document.createElement('span');
      span.style.fontSize = px;
      span.innerHTML = (node as HTMLElement).innerHTML;
      node.parentNode?.replaceChild(span, node);
    });
    emitFromEditor();
  }

  function onEditorClick(target: EventTarget | null) {
    if (!articleTools) return;
    clearPick();
    const img = target instanceof HTMLImageElement ? target : null;
    if (!img || !ref.current?.contains(img) || img.closest('figure')) return;
    selectedImg.current = img;
    img.classList.add('learn-img-pick');
    setHasImage(true);
  }

  function applyLayout(layout: ImageLayout) {
    const img = selectedImg.current;
    if (!img) return;
    img.className = `learn-img ${layout} learn-img-pick`;
    emitFromEditor();
  }

  function removeSelectedImage() {
    const img = selectedImg.current;
    if (!img) return;
    img.remove();
    clearPick();
    emitFromEditor();
  }

  return (
    <div className={`rte${className ? ` ${className}` : ''}${articleTools ? ' rte-article' : ''}`}>
      <div className="rte-toolbar" role="toolbar" aria-label="จัดรูปแบบข้อความ">
        <ToolbarBtn label="ตัวหนา" onClick={() => run('bold')}><IconBold size={15} /></ToolbarBtn>
        <ToolbarBtn label="ตัวเอียง" onClick={() => run('italic')}><IconItalic size={15} /></ToolbarBtn>
        <ToolbarBtn label="ขีดเส้นใต้" onClick={() => run('underline')}><IconUnderline size={15} /></ToolbarBtn>
        <ToolbarBtn label="ขีดทับ" onClick={() => run('strikeThrough')}><IconStrike size={15} /></ToolbarBtn>
        {articleTools ? (
          <>
            <span className="rte-sep" aria-hidden />
            <ToolbarBtn label="หัวข้อใหญ่" onClick={() => run('formatBlock', 'h2')}>H2</ToolbarBtn>
            <ToolbarBtn label="หัวข้อย่อย" onClick={() => run('formatBlock', 'h3')}>H3</ToolbarBtn>
            <ToolbarBtn label="รายการ" onClick={() => run('insertUnorderedList')}><IconList size={15} /></ToolbarBtn>
            <ToolbarBtn label="รายการลำดับ" onClick={() => run('insertOrderedList')}><IconListOrdered size={15} /></ToolbarBtn>
            <ToolbarBtn label="คำพูด" onClick={() => run('formatBlock', 'blockquote')}><IconQuote size={15} /></ToolbarBtn>
          </>
        ) : null}
        <span className="rte-sep" aria-hidden />
        <ToolbarBtn label="เส้นคั่น" onClick={() => run('insertHorizontalRule')}>―</ToolbarBtn>
        <ToolbarBtn label="ชิดซ้าย" onClick={() => run('justifyLeft')}><IconAlignLeft size={15} /></ToolbarBtn>
        <ToolbarBtn label="กึ่งกลาง" onClick={() => run('justifyCenter')}><IconAlignCenter size={15} /></ToolbarBtn>
        <ToolbarBtn label="ชิดขวา" onClick={() => run('justifyRight')}><IconAlignRight size={15} /></ToolbarBtn>
        <span className="rte-sep" aria-hidden />
        <label className="rte-size">
          <span className="sr-only">ขนาดตัวอักษร</span>
          <select
            defaultValue="16px"
            aria-label="ขนาดตัวอักษร"
            onMouseDown={(e) => e.stopPropagation()}
            onChange={(e) => setFontSize(e.target.value)}
          >
            <option value="14px">14px</option>
            <option value="16px">16px</option>
            <option value="18px">18px</option>
            <option value="20px">20px</option>
          </select>
        </label>
        <ToolbarBtn label="ลิงก์" onClick={insertLink}><IconLink size={15} /></ToolbarBtn>
        {allowImages ? (
          <ToolbarBtn label={uploadImage ? 'อัปโหลดรูปภาพ' : 'แทรกรูปภาพ (ลิงก์)'} onClick={() => pickImage(1)}><IconImage size={15} /></ToolbarBtn>
        ) : null}
        {allowImages && articleTools && uploadImage ? (
          <>
            <ToolbarBtn label="รูปคู่" onClick={() => pickImage(2)}><IconImages size={15} /></ToolbarBtn>
            <ToolbarBtn label="รูปเต็มความกว้าง" disabled={!hasImage} onClick={() => applyLayout('learn-img-full')}><IconImageFull size={15} /></ToolbarBtn>
            <ToolbarBtn label="รูปชิดซ้าย ให้ข้อความไหลทางขวา" disabled={!hasImage} onClick={() => applyLayout('learn-img-left')}><IconImageLeft size={15} /></ToolbarBtn>
            <ToolbarBtn label="รูปชิดขวา ให้ข้อความไหลทางซ้าย" disabled={!hasImage} onClick={() => applyLayout('learn-img-right')}><IconImageRight size={15} /></ToolbarBtn>
            <ToolbarBtn label="ลบรูปที่เลือก" disabled={!hasImage} onClick={removeSelectedImage}><IconTrash size={15} /></ToolbarBtn>
          </>
        ) : null}
        {allowImages && uploadImage ? (
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple={articleTools}
            hidden
            onChange={(e) => void onImageFiles(e.target.files)}
          />
        ) : null}
        <span className="rte-sep" aria-hidden />
        <ToolbarBtn label="เลิกทำ" onClick={() => run('undo')}><IconUndo size={15} /></ToolbarBtn>
        <ToolbarBtn label="ทำซ้ำ" onClick={() => run('redo')}><IconRedo size={15} /></ToolbarBtn>
        <ToolbarBtn label="ดูโค้ด" onClick={toggleCode} active={codeMode}><IconCode size={15} /></ToolbarBtn>
      </div>

      {codeMode ? (
        <textarea
          ref={codeRef}
          className="rte-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onBlur={() => {
            const html = sanitizeRichHtml(codeRef.current?.value ?? code, sanitizeOpts);
            lastHtml.current = html;
            onChange(html);
          }}
          aria-label={`${ariaLabel} (HTML)`}
          spellCheck={false}
        />
      ) : (
        <div
          ref={ref}
          className={`rte-editor${articleTools ? ' learn-body' : ''}`}
          contentEditable
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          data-placeholder={placeholder}
          suppressContentEditableWarning
          onInput={emitFromEditor}
          onBlur={emitFromEditor}
          onClick={(e) => onEditorClick(e.target)}
        />
      )}
    </div>
  );
}
