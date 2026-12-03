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
  IconItalic,
  IconLink,
  IconRedo,
  IconStrike,
  IconUnderline,
  IconUndo,
} from './icons';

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
};

function ToolbarBtn({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`rte-btn${active ? ' on' : ''}`}
      aria-label={label}
      title={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = 'เขียนรายละเอียด…',
  ariaLabel = 'รายละเอียด',
  className = '',
  allowImages = false,
  uploadImage,
}: Props) {
  const sanitizeOpts = { allowImages };
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const savedRange = useRef<Range | null>(null);
  const [codeMode, setCodeMode] = useState(false);
  const [code, setCode] = useState('');
  const lastHtml = useRef('');

  useEffect(() => {
    const html = plainTextToRichHtml(value || '', { allowImages });
    if (html === lastHtml.current) return;
    lastHtml.current = html;
    if (codeMode) {
      setCode(html);
      return;
    }
    const el = ref.current;
    if (!el) return;
    if (el.innerHTML !== html) el.innerHTML = html || '';
  }, [value, codeMode, allowImages]);

  function emitFromEditor() {
    const el = ref.current;
    if (!el) return;
    const html = sanitizeRichHtml(el.innerHTML, sanitizeOpts);
    lastHtml.current = html;
    onChange(html);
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

  function insertImageHtml(src: string, alt: string) {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const el = ref.current;
    el?.focus();
    const sel = window.getSelection();
    if (sel && savedRange.current) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    }
    run('insertHTML', `<img src="${esc(src)}" alt="${esc(alt)}">`);
  }

  function pickImage() {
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

  async function onImageFile(file: File | undefined) {
    if (!file || !uploadImage) return;
    try {
      const src = await uploadImage(file);
      const alt = window.prompt('คำอธิบายรูป (alt) — เว้นว่างได้', '')?.trim() ?? '';
      insertImageHtml(src, alt);
    } catch (err) {
      notifyError(err, { scope: 'legalImage' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function toggleCode() {
    if (codeMode) {
      const html = sanitizeRichHtml(code, sanitizeOpts);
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

  return (
    <div className={`rte${className ? ` ${className}` : ''}`}>
      <div className="rte-toolbar" role="toolbar" aria-label="จัดรูปแบบข้อความ">
        <ToolbarBtn label="ตัวหนา" onClick={() => run('bold')}><IconBold size={15} /></ToolbarBtn>
        <ToolbarBtn label="ตัวเอียง" onClick={() => run('italic')}><IconItalic size={15} /></ToolbarBtn>
        <ToolbarBtn label="ขีดเส้นใต้" onClick={() => run('underline')}><IconUnderline size={15} /></ToolbarBtn>
        <ToolbarBtn label="ขีดทับ" onClick={() => run('strikeThrough')}><IconStrike size={15} /></ToolbarBtn>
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
          <ToolbarBtn label={uploadImage ? 'อัปโหลดรูปภาพ' : 'แทรกรูปภาพ (ลิงก์)'} onClick={pickImage}><IconImage size={15} /></ToolbarBtn>
        ) : null}
        {allowImages && uploadImage ? (
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={(e) => void onImageFile(e.target.files?.[0])}
          />
        ) : null}
        <span className="rte-sep" aria-hidden />
        <ToolbarBtn label="เลิกทำ" onClick={() => run('undo')}><IconUndo size={15} /></ToolbarBtn>
        <ToolbarBtn label="ทำซ้ำ" onClick={() => run('redo')}><IconRedo size={15} /></ToolbarBtn>
        <ToolbarBtn label="ดูโค้ด" onClick={toggleCode} active={codeMode}><IconCode size={15} /></ToolbarBtn>
      </div>

      {codeMode ? (
        <textarea
          className="rte-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onBlur={() => {
            const html = sanitizeRichHtml(code, sanitizeOpts);
            lastHtml.current = html;
            onChange(html);
          }}
          aria-label={`${ariaLabel} (HTML)`}
          spellCheck={false}
        />
      ) : (
        <div
          ref={ref}
          className="rte-editor"
          contentEditable
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          data-placeholder={placeholder}
          suppressContentEditableWarning
          onInput={emitFromEditor}
          onBlur={emitFromEditor}
        />
      )}
    </div>
  );
}
