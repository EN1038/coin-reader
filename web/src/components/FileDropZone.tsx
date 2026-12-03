import { useCallback, useId, useState, type DragEvent } from 'react';
import { IconUpload, IconX } from './icons';

export type FileDropRejectReason = 'type' | 'count';

type Props = {
  files: File[];
  onChange: (files: File[]) => void;
  /** เรียกเมื่อมีไฟล์ถูกปฏิเสธ (ผิดชนิด / เกินจำนวน) ให้ผู้เรียกแสดง toast เอง */
  onReject?: (reason: FileDropRejectReason) => void;
  /** MIME ที่รับ เช่น ['image/jpeg','image/png'] */
  accept: readonly string[];
  maxFiles: number;
  label: string;
  hint?: string;
  disabled?: boolean;
  className?: string;
};

function fileKey(f: File): string {
  return `${f.name}:${f.size}:${f.lastModified}`;
}

/** รูปตัวอย่างหนึ่งใบ — สร้าง/คืน object URL ผ่าน ref callback (ปลอดภัยกับ StrictMode) */
function FileThumb({ file, onRemove, disabled }: { file: File; onRemove: () => void; disabled?: boolean }) {
  const attach = useCallback((el: HTMLImageElement | null) => {
    if (!el) return;
    const url = URL.createObjectURL(file);
    el.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <li className="file-drop-thumb">
      <img ref={attach} alt={file.name} draggable={false} />
      <span className="file-drop-thumb-name" title={file.name}>{file.name}</span>
      <button
        type="button"
        className="file-drop-thumb-remove"
        aria-label={`ลบ ${file.name}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <IconX size={14} />
      </button>
    </li>
  );
}

/** กล่องลากวางไฟล์ (เลือกได้หลายไฟล์) พร้อมตัวอย่างรูป — controlled โดยผู้เรียก */
export function FileDropZone({
  files,
  onChange,
  onReject,
  accept,
  maxFiles,
  label,
  hint,
  disabled,
  className,
}: Props) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);

  function addFiles(incoming: FileList | File[] | null) {
    if (!incoming || disabled) return;
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const okType = list.filter((f) => accept.includes(f.type));
    if (okType.length < list.length) onReject?.('type');

    const seen = new Set(files.map(fileKey));
    const fresh: File[] = [];
    for (const f of okType) {
      const k = fileKey(f);
      if (seen.has(k)) continue;
      seen.add(k);
      fresh.push(f);
    }
    if (fresh.length === 0) return;

    const room = maxFiles - files.length;
    if (fresh.length > room) onReject?.('count');
    const next = fresh.slice(0, Math.max(room, 0));
    if (next.length > 0) onChange([...files, ...next]);
  }

  function onDragOver(e: DragEvent<HTMLLabelElement>) {
    if (disabled) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  }

  function onDragLeave(e: DragEvent<HTMLLabelElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragging(false);
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  }

  const full = files.length >= maxFiles;

  return (
    <div className={['file-drop', className].filter(Boolean).join(' ')}>
      <label
        htmlFor={inputId}
        className={['file-drop-zone', dragging ? 'is-dragging' : '', disabled || full ? 'is-disabled' : '']
          .filter(Boolean)
          .join(' ')}
        onDragEnter={onDragOver}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <IconUpload size={22} />
        <span className="file-drop-title">{label}</span>
        <span className="file-drop-hint">
          {hint ?? 'ลากไฟล์มาวางที่นี่ หรือกดเพื่อเลือกไฟล์'}
          {` · ${files.length}/${maxFiles} ไฟล์`}
        </span>
        <input
          id={inputId}
          className="file-drop-input"
          type="file"
          multiple
          accept={accept.join(',')}
          disabled={disabled || full}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </label>

      {files.length > 0 && (
        <ul className="file-drop-list">
          {files.map((f) => (
            <FileThumb
              key={fileKey(f)}
              file={f}
              disabled={disabled}
              onRemove={() => onChange(files.filter((x) => x !== f))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
