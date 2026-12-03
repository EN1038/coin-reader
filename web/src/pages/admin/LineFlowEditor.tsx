import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { IconPlus, IconTrash } from '../../components/icons';
import { TextArea, TextInput } from '../../components/TextInput';
import type { LineFlowNode } from '../../lib/api';
import { notifyCode } from '../../lib/errors';

export const FLOW_MAX_NODES = 30;
export const FLOW_MAX_OPTIONS = 10;
export const FLOW_HUMAN = 'human';

const HUMAN_LABEL = 'คุยกับแอดมิน (ส่งเข้ากล่องข้อความ)';

function newNodeId(): string {
  return `n${Math.random().toString(36).slice(2, 8)}`;
}

function nodeName(n: LineFlowNode): string {
  return n.title.trim() || n.id;
}

/** โหนดไหนถูกอ้างอิงจากตัวเลือกของโหนดอื่นบ้าง */
function referencedBy(nodes: LineFlowNode[], id: string): string[] {
  return nodes
    .filter((n) => n.id !== id && n.options.some((o) => o.next === id))
    .map((n) => nodeName(n));
}

interface LineFlowEditorProps {
  enabled: boolean;
  nodes: LineFlowNode[];
  disabled: boolean;
  onEnabledChange: (v: boolean) => void;
  onNodesChange: (next: LineFlowNode[]) => void;
}

/** ตัวแก้เมนูแบบมีขั้นตอน: โหนด = ข้อความ + ตัวเลือก (ปุ่ม Quick Reply) ที่พาไปโหนดถัดไป */
export function LineFlowEditor({ enabled, nodes, disabled, onEnabledChange, onNodesChange }: LineFlowEditorProps) {
  const nextOptions = [
    ...nodes.map((n) => ({ value: n.id, label: nodeName(n) })),
    { value: FLOW_HUMAN, label: HUMAN_LABEL },
  ];

  const patchNode = (i: number, next: Partial<LineFlowNode>) =>
    onNodesChange(nodes.map((n, j) => (j === i ? { ...n, ...next } : n)));

  const patchOption = (i: number, k: number, next: Partial<LineFlowNode['options'][number]>) =>
    patchNode(i, {
      options: nodes[i]!.options.map((o, m) => (m === k ? { ...o, ...next } : o)),
    });

  function removeNode(i: number) {
    const n = nodes[i]!;
    const refs = referencedBy(nodes, n.id);
    if (refs.length) {
      notifyCode('ADM-032');
      return;
    }
    onNodesChange(nodes.filter((_, j) => j !== i));
  }

  return (
    <div className="card" style={{ padding: 16, marginBottom: 14, display: 'grid', gap: 14 }}>
      <div className="row-between" style={{ gap: 12, alignItems: 'center' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15 }}>เมนูแบบมีขั้นตอน (ปุ่มเลือกต่อกันได้)</h3>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.7 }}>
            ผู้ใช้พิมพ์ “เมนู” หรือกดปุ่มสอบถามเพื่อเริ่ม แล้วแตะตัวเลือกไปเรื่อย ๆ ทุกหน้ามีปุ่ม “เมนูหลัก” และ “คุยกับแอดมิน” ให้อัตโนมัติ
            ข้อความที่ไม่ตรงกับตัวเลือกใด ๆ จะใช้คีย์เวิร์ดหรือเข้ากล่องแอดมินตามปกติ
          </p>
        </div>
        <Switch checked={enabled} onChange={onEnabledChange} disabled={disabled} aria-label="เปิดเมนูแบบมีขั้นตอน" />
      </div>

      {nodes.map((n, i) => (
        <div key={n.id} className="line-btn-row" style={{ gap: 10 }}>
          <div className="row-between" style={{ gap: 8, alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1, minWidth: 0 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <TextInput
                  value={n.title}
                  maxLength={40}
                  onChange={(e) => patchNode(i, { title: e.target.value })}
                  placeholder="ชื่อหัวข้อ (ไว้เลือกในหน้านี้)"
                  disabled={disabled}
                  aria-label={`ชื่อหัวข้อที่ ${i + 1}`}
                />
              </div>
              <span className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                {n.id === 'root' ? 'เมนูหลัก' : `id: ${n.id}`}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={disabled || n.id === 'root'}
              onClick={() => removeNode(i)}
              aria-label={`ลบหัวข้อ ${nodeName(n)}`}
            >
              <IconTrash size={16} />
            </button>
          </div>

          <TextArea
            rows={3}
            maxLength={1000}
            value={n.reply}
            onChange={(e) => patchNode(i, { reply: e.target.value })}
            placeholder="ข้อความที่ตอบเมื่อผู้ใช้มาถึงหัวข้อนี้"
            disabled={disabled}
            aria-label={`ข้อความของหัวข้อ ${nodeName(n)}`}
          />

          <div style={{ display: 'grid', gap: 8 }}>
            <span className="muted" style={{ fontSize: 12 }}>
              ตัวเลือก (ปุ่ม) {n.options.length}/{FLOW_MAX_OPTIONS}
            </span>
            {n.options.map((o, k) => (
              <div
                key={k}
                style={{ display: 'grid', gap: 8, gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) auto', alignItems: 'center' }}
              >
                <TextInput
                  value={o.label}
                  maxLength={20}
                  onChange={(e) => patchOption(i, k, { label: e.target.value })}
                  placeholder="ชื่อปุ่ม (ไม่เกิน 20 ตัว)"
                  disabled={disabled}
                  aria-label={`ชื่อปุ่มที่ ${k + 1} ของ ${nodeName(n)}`}
                />
                <Select
                  value={o.next}
                  options={nextOptions}
                  onChange={(v) => patchOption(i, k, { next: v })}
                  disabled={disabled}
                  aria-label={`ไปหัวข้อของปุ่มที่ ${k + 1}`}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={disabled}
                  onClick={() => patchNode(i, { options: n.options.filter((_, m) => m !== k) })}
                  aria-label={`ลบปุ่มที่ ${k + 1}`}
                >
                  <IconTrash size={16} />
                </button>
              </div>
            ))}
            <div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={disabled || n.options.length >= FLOW_MAX_OPTIONS}
                onClick={() => patchNode(i, { options: [...n.options, { label: '', next: nodes[0]?.id ?? FLOW_HUMAN }] })}
              >
                <IconPlus size={14} />
                <span>เพิ่มตัวเลือก</span>
              </button>
            </div>
          </div>
        </div>
      ))}

      <div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={disabled || nodes.length >= FLOW_MAX_NODES}
          onClick={() => onNodesChange([...nodes, { id: newNodeId(), title: 'หัวข้อใหม่', reply: '', options: [] }])}
        >
          <IconPlus size={14} />
          <span>เพิ่มหัวข้อ ({nodes.length}/{FLOW_MAX_NODES})</span>
        </button>
      </div>
    </div>
  );
}
