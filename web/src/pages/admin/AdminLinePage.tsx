import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { ColorInput } from '../../components/ColorInput';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  IconBack,
  IconCheck,
  IconChevronRight,
  IconCopy,
  IconExternalLink,
  IconPlus,
  IconRefresh,
  IconSave,
  IconTrash,
  IconUpload,
  IconWarning,
} from '../../components/icons';
import { PageLoading } from '../../components/PageLoading';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { SearchInput, TextArea, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { UserAvatar } from '../../components/UserAvatar';
import { FileDropZone } from '../../components/FileDropZone';
import { prepareSlipImage } from '../../lib/slipImage';
import { LineFlowEditor } from './LineFlowEditor';
import type {
  LineAdminStatus,
  LineFlowNode,
  LineMenuButton,
  LineMessageRow,
  LineSettings,
  LineSettingsPatch,
  LineSummary,
} from '../../lib/api';
import { notifyCode, notifyError } from '../../lib/errors';
import {
  MENU_ICON_OPTIONS,
  canvasToMenuBase64,
  defaultIconFor,
  drawRichMenu,
  ensureMenuFonts,
  iconKeyFor,
  menuShowsLabel,
} from '../../lib/richMenuImage';
import { api } from '../../lib/supabase';

type Tab = 'inbox' | 'settings' | 'menu';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'inbox', label: 'กล่องข้อความ' },
  { id: 'settings', label: 'ตั้งค่า & ตอบอัตโนมัติ' },
  { id: 'menu', label: 'เมนู LINE OA' },
];

const PAGE_SIZE = 30;
const OA_MANAGER_URL = 'https://chat.line.biz/';

const n = (v: number) => v.toLocaleString('th-TH');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('th-TH') : '—');

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.ok('คัดลอกแล้ว');
  } catch {
    notifyCode('SYS-016');
  }
}

function OkBadge({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return ok ? <Badge kind="ok">{yes}</Badge> : <Badge kind="danger">{no}</Badge>;
}

// ── กล่องข้อความ ────────────────────────────────────────────────────────────
function InboxTab({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<LineMessageRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState<'new' | 'handled' | 'all'>('new');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!api.adminLineListMessages) {
      notifyCode('SYS-015');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const r = await api.adminLineListMessages({
        status: status === 'all' ? '' : status,
        search: query,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setRows(r.rows);
      setTotal(r.total);
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }, [status, query, page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function mark(ids: string[], next: 'new' | 'handled') {
    if (!api.adminLineSetMessagesStatus || !ids.length) return;
    setBusy(true);
    try {
      await api.adminLineSetMessagesStatus(ids, next);
      toast.ok(next === 'handled' ? 'ทำเครื่องหมายว่าจัดการแล้ว' : 'ย้ายกลับเป็นรอจัดการ');
      await load();
      onChanged();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pending = rows.filter((r) => r.status === 'new').map((r) => r.id);

  return (
    <>
      <div className="card" style={{ padding: 16, marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ minWidth: 180 }}>
            <Select
              value={status}
              onChange={(v) => { setStatus(v); setPage(0); }}
              options={[
                { value: 'new', label: 'รอจัดการ' },
                { value: 'handled', label: 'จัดการแล้ว' },
                { value: 'all', label: 'ทั้งหมด' },
              ]}
              aria-label="กรองสถานะข้อความ"
            />
          </div>
          <form
            style={{ flex: 1, minWidth: 220, maxWidth: 420 }}
            onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); setPage(0); }}
          >
            <SearchInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => { setSearch(''); setQuery(''); setPage(0); }}
              placeholder="ค้นหาข้อความหรือชื่อ แล้วกด Enter"
              aria-label="ค้นหาข้อความ LINE"
            />
          </form>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void load(); onChanged(); }}>
            <IconRefresh size={16} />
            <span>รีเฟรช</span>
          </button>
          <a className="btn btn-ghost btn-sm" href={OA_MANAGER_URL} target="_blank" rel="noopener noreferrer">
            <span>ตอบลูกค้าใน LINE OA Manager</span>
            <IconExternalLink size={14} />
          </a>
        </div>
        <p className="muted" style={{ margin: '10px 0 0', fontSize: 12, lineHeight: 1.7 }}>
          ระบบเก็บเฉพาะข้อความตัวอักษร (รูป/ไฟล์ให้ดูใน LINE OA Manager) · แอดมินตอบกลับใน LINE OA Manager
          แล้วกด “จัดการแล้ว” ที่นี่เพื่อล้างคิว
        </p>
      </div>

      {loading && !rows.length ? (
        <PageLoading label="กำลังโหลดข้อความ…" />
      ) : (
        <div className="card" style={{ padding: '4px 16px' }}>
          {rows.map((r) => (
            <div key={r.id} className="line-msg">
              <div className="row-between" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
                  <UserAvatar name={r.line_name || 'LINE'} src={r.picture_url || null} size={32} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{r.line_name || 'ผู้ใช้ LINE'}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{when(r.created_at)}</div>
                  </div>
                  {r.site_name && <Badge kind="ok">บัญชีเว็บ: {r.site_name}</Badge>}
                  {!r.site_name && <Badge kind="note">ยังไม่ผูกบัญชีเว็บ</Badge>}
                  {r.auto_replied && <Badge kind="note">ตอบอัตโนมัติแล้ว</Badge>}
                  {!r.followed && <Badge kind="danger">เลิกติดตาม OA</Badge>}
                </div>
                {r.status === 'new' ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => void mark([r.id], 'handled')}
                  >
                    <IconCheck size={14} />
                    <span>จัดการแล้ว</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => void mark([r.id], 'new')}
                  >
                    ย้ายกลับรอจัดการ
                  </button>
                )}
              </div>
              <div className="line-msg-body">{r.body || '—'}</div>
            </div>
          ))}
          {!rows.length && (
            <p className="muted" style={{ padding: 20, margin: 0 }}>
              {status === 'new' ? 'ไม่มีข้อความรอจัดการ' : 'ไม่พบข้อความ'}
            </p>
          )}
        </div>
      )}

      <div className="row-between" style={{ marginTop: 12, gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="muted" style={{ fontSize: 13 }}>
          ทั้งหมด {n(total)} ข้อความ · หน้า {n(page + 1)} / {n(pages)}
        </span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {pending.length > 1 && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void mark(pending, 'handled')}>
              <IconCheck size={14} />
              <span>จัดการแล้วทั้งหน้า ({n(pending.length)})</span>
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 0 || loading} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            <IconBack size={16} />
            <span>ก่อนหน้า</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={page + 1 >= pages || loading} onClick={() => setPage((p) => p + 1)}>
            <span>ถัดไป</span>
            <IconChevronRight size={16} />
          </button>
        </div>
      </div>
    </>
  );
}

// ── ตั้งค่า & ตอบอัตโนมัติ ───────────────────────────────────────────────────
interface RuleDraft {
  kw: string;
  reply: string;
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <span className="muted" style={{ fontSize: 12 }}>{label}</span>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <TextInput value={value} readOnly size="sm" aria-label={label} onFocus={(e) => e.currentTarget.select()} />
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyText(value)} aria-label={`คัดลอก ${label}`}>
          <IconCopy size={16} />
        </button>
      </div>
    </div>
  );
}

function SettingsTab({ settings, onSaved }: { settings: LineSettings; onSaved: (s: LineSettings) => void }) {
  const can = settings.can_manage;
  const [loginEnabled, setLoginEnabled] = useState(settings.login_enabled);
  const [webhookEnabled, setWebhookEnabled] = useState(settings.webhook_enabled);
  const [addFriend, setAddFriend] = useState(settings.oa_add_friend_url);
  const [welcome, setWelcome] = useState(settings.welcome_message);
  const [ackOn, setAckOn] = useState(settings.auto_ack_enabled);
  const [ack, setAck] = useState(settings.ack_message);
  const [inquiry, setInquiry] = useState(settings.inquiry_prompt);
  const [rules, setRules] = useState<RuleDraft[]>(
    settings.auto_replies.map((r) => ({ kw: r.keywords.join(', '), reply: r.reply })),
  );
  const [guided, setGuided] = useState(settings.guided_enabled);
  const [nodes, setNodes] = useState<LineFlowNode[]>(settings.flow_nodes);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<LineAdminStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!api.adminLineStatus) return;
    setStatusLoading(true);
    try {
      setStatus(await api.adminLineStatus());
    } catch (e) {
      // Soft probe only — keep settings editable; avoid scary SYS-003 toast on LINE upstream blips.
      console.warn('[AdminLinePage] status probe failed', e);
      setStatus(null);
      toast.info('ตรวจสถานะ LINE ไม่สำเร็จ — ตั้งค่าด้านล่างยังใช้ได้ ลองกดตรวจใหม่');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function save() {
    if (!api.adminLineSaveSettings) {
      notifyCode('SYS-015');
      return;
    }
    if (nodes.some((n) => n.options.some((o) => !o.label.trim()))) {
      notifyCode('ADM-029');
      return;
    }
    const patch: LineSettingsPatch = {
      login_enabled: loginEnabled,
      guided_enabled: guided,
      flow_nodes: nodes.map((n) => ({
        ...n,
        title: n.title.trim(),
        reply: n.reply.trim(),
        options: n.options.map((o) => ({ label: o.label.trim(), next: o.next })),
      })),
      webhook_enabled: webhookEnabled,
      oa_add_friend_url: addFriend.trim(),
      welcome_message: welcome.trim(),
      auto_ack_enabled: ackOn,
      ack_message: ack.trim(),
      inquiry_prompt: inquiry.trim(),
      auto_replies: rules
        .map((r) => ({
          keywords: r.kw.split(',').map((k) => k.trim()).filter(Boolean),
          reply: r.reply.trim(),
        }))
        .filter((r) => r.keywords.length > 0 || r.reply),
    };
    setSaving(true);
    try {
      const next = await api.adminLineSaveSettings(patch);
      onSaved(next);
      toast.ok('บันทึกการตั้งค่า LINE แล้ว');
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  }

  const hookMismatch = Boolean(
    status?.webhook && status.webhook.endpoint && status.webhook.endpoint !== status.webhook_url,
  );

  return (
    <>
      {!can && (
        <div className="card" style={{ padding: 14, marginBottom: 14, display: 'flex', gap: 8 }}>
          <IconWarning size={18} />
          <span className="muted" style={{ fontSize: 13 }}>ดูได้อย่างเดียว — แก้ไขตั้งค่า LINE ได้เฉพาะผู้ดูแลระดับสูงสุด (superadmin)</span>
        </div>
      )}

      <div className="card" style={{ padding: 16, marginBottom: 14, display: 'grid', gap: 12 }}>
        <div className="row-between" style={{ alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>สถานะการเชื่อมต่อ</h3>
          <button type="button" className="btn btn-ghost btn-sm" disabled={statusLoading} onClick={() => void loadStatus()}>
            <IconRefresh size={16} />
            <span>{statusLoading ? 'กำลังตรวจ…' : 'ตรวจใหม่'}</span>
          </button>
        </div>
        {status ? (
          <div style={{ display: 'grid', gap: 8, fontSize: 14 }}>
            <div className="row-between"><span>LINE Login (LINE_LOGIN_CHANNEL_ID / _SECRET)</span><OkBadge ok={status.env.login_channel} yes="ตั้งแล้ว" no="ยังไม่ตั้ง" /></div>
            <div className="row-between"><span>Messaging API secret (LINE_CHANNEL_SECRET)</span><OkBadge ok={status.env.messaging_secret} yes="ตั้งแล้ว" no="ยังไม่ตั้ง" /></div>
            <div className="row-between"><span>Messaging API token (LINE_CHANNEL_ACCESS_TOKEN)</span><OkBadge ok={status.env.messaging_token} yes="ตั้งแล้ว" no="ยังไม่ตั้ง" /></div>
            <div className="row-between"><span>ส่งอีเมลผูกบัญชี (RESEND_API_KEY)</span><OkBadge ok={status.env.email_sender} yes="ตั้งแล้ว" no="ยังไม่ตั้ง" /></div>
            <div className="row-between">
              <span>บัญชี OA ที่เชื่อมอยู่</span>
              {status.bot ? (
                <Badge kind="ok">{status.bot.name} {status.bot.basic_id}</Badge>
              ) : status.bot_error ? (
                <Badge kind="danger">
                  {status.bot_error === 'TOKEN_INVALID'
                    ? 'token ไม่ถูกต้อง'
                    : status.bot_error === 'UPSTREAM_UNREACHABLE'
                      ? 'ติดต่อ LINE ไม่ได้ชั่วคราว'
                      : `LINE ตอบ ${status.bot_error}`}
                </Badge>
              ) : (
                <Badge kind="note">ยังไม่ทราบ</Badge>
              )}
            </div>
            <div className="row-between">
              <span>Webhook ที่ตั้งไว้ใน LINE</span>
              {status.webhook?.endpoint ? (
                <Badge kind={hookMismatch ? 'danger' : status.webhook.active ? 'ok' : 'note'}>
                  {hookMismatch ? 'URL ไม่ตรงกับของเว็บนี้' : status.webhook.active ? 'เปิดใช้งาน' : 'ปิดอยู่ใน LINE'}
                </Badge>
              ) : (
                <Badge kind="note">ยังไม่ตั้ง</Badge>
              )}
            </div>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>{statusLoading ? 'กำลังตรวจสอบ…' : 'ไม่สามารถตรวจสถานะได้'}</p>
        )}
        <CopyRow label="Webhook URL (ใส่ที่ LINE Developers > Messaging API)" value={status?.webhook_url ?? `${window.location.origin}/api/line-webhook`} />
        <CopyRow label="Callback URL (ใส่ที่ LINE Developers > LINE Login)" value={status?.callback_url ?? `${window.location.origin}/api/line-login`} />
        <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.7 }}>
          ความลับของ LINE เก็บในตัวแปรสภาพแวดล้อมของ Vercel เท่านั้น (ไม่เก็บในฐานข้อมูล และหน้านี้แสดงแค่ว่าตั้งแล้วหรือยัง)
          เปลี่ยนค่าแล้วต้อง Redeploy
        </p>
      </div>

      <div className="card" style={{ padding: 16, marginBottom: 14, display: 'grid', gap: 14 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>เปิด/ปิดระบบ</h3>
        <div className="row-between" style={{ gap: 12, alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 600 }}>เข้าสู่ระบบ / สมัครด้วย LINE</div>
            <div className="muted" style={{ fontSize: 12 }}>
              แสดงปุ่ม LINE ในหน้าเข้าสู่ระบบ/สมัคร และหน้าตั้งค่าบัญชี
              {status && !status.env.login_channel && ' · ยังไม่ได้ตั้งค่า LINE Login ใน Vercel — เปิดแล้วผู้ใช้จะกดไม่ผ่าน'}
            </div>
          </div>
          <Switch checked={loginEnabled} onChange={setLoginEnabled} disabled={!can} aria-label="เปิดการเข้าสู่ระบบด้วย LINE" />
        </div>
        <div className="row-between" style={{ gap: 12, alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 600 }}>รับข้อความจาก LINE OA (Webhook)</div>
            <div className="muted" style={{ fontSize: 12 }}>
              ปิดอยู่ = ระบบรับสายแต่ไม่บันทึกและไม่ตอบกลับ
              {status && !status.env.messaging_secret && ' · ยังไม่ได้ตั้ง LINE_CHANNEL_SECRET — คำขอจาก LINE จะถูกปฏิเสธ'}
            </div>
          </div>
          <Switch checked={webhookEnabled} onChange={setWebhookEnabled} disabled={!can} aria-label="เปิดรับข้อความ LINE OA" />
        </div>
        <div style={{ display: 'grid', gap: 4 }}>
          <label htmlFor="line-add-friend" style={{ fontWeight: 600 }}>ลิงก์เพิ่มเพื่อน LINE OA</label>
          <TextInput
            id="line-add-friend"
            value={addFriend}
            onChange={(e) => setAddFriend(e.target.value)}
            placeholder="https://lin.ee/xxxxxxx"
            disabled={!can}
            maxLength={300}
          />
          <span className="muted" style={{ fontSize: 12 }}>แสดงเป็นปุ่ม “ติดต่อทีมงานทาง LINE” ในหน้าตั้งค่า LINE และอีเมล (เว้นว่าง = ไม่แสดง)</span>
        </div>
      </div>

      <div className="card" style={{ padding: 16, marginBottom: 14, display: 'grid', gap: 14 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>ข้อความตอบอัตโนมัติ</h3>
        <div style={{ display: 'grid', gap: 4 }}>
          <label htmlFor="line-welcome" style={{ fontWeight: 600 }}>ข้อความต้อนรับ (ตอนเพิ่มเพื่อน)</label>
          <TextArea id="line-welcome" rows={3} maxLength={1000} value={welcome} onChange={(e) => setWelcome(e.target.value)} disabled={!can} />
        </div>
        <div style={{ display: 'grid', gap: 4 }}>
          <label htmlFor="line-inquiry" style={{ fontWeight: 600 }}>ข้อความเมื่อกดปุ่ม “สอบถาม” ในเมนู</label>
          <TextArea id="line-inquiry" rows={3} maxLength={1000} value={inquiry} onChange={(e) => setInquiry(e.target.value)} disabled={!can} />
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          <div className="row-between" style={{ alignItems: 'center', gap: 12 }}>
            <label htmlFor="line-ack" style={{ fontWeight: 600 }}>ตอบรับเมื่อมีข้อความเข้ากล่อง (ไม่เกิน 1 ครั้ง / 30 นาที / คน)</label>
            <Switch checked={ackOn} onChange={setAckOn} disabled={!can} aria-label="เปิดการตอบรับอัตโนมัติ" />
          </div>
          <TextArea id="line-ack" rows={2} maxLength={1000} value={ack} onChange={(e) => setAck(e.target.value)} disabled={!can || !ackOn} />
        </div>
      </div>

      <div className="card" style={{ padding: 16, marginBottom: 14, display: 'grid', gap: 12 }}>
        <div className="row-between" style={{ alignItems: 'center', gap: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15 }}>ตอบตามคีย์เวิร์ด (FAQ)</h3>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.7 }}>
              ถ้าข้อความมีคำใดคำหนึ่ง ระบบตอบทันที (คั่นคำด้วยจุลภาค) และข้อความนั้นถูกจัดเป็น “จัดการแล้ว” ไม่เข้าคิวแอดมิน · สูงสุด 20 ข้อ
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!can || rules.length >= 20}
            onClick={() => setRules((r) => [...r, { kw: '', reply: '' }])}
          >
            <IconPlus size={14} />
            <span>เพิ่มข้อ</span>
          </button>
        </div>
        {rules.map((r, i) => (
          <div key={i} className="line-btn-row">
            <div className="row-between" style={{ gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <TextInput
                  value={r.kw}
                  onChange={(e) => setRules((all) => all.map((x, j) => (j === i ? { ...x, kw: e.target.value } : x)))}
                  placeholder="คีย์เวิร์ด เช่น ราคา, เติมเงินไม่เข้า"
                  disabled={!can}
                  aria-label={`คีย์เวิร์ดข้อที่ ${i + 1}`}
                />
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!can}
                onClick={() => setRules((all) => all.filter((_, j) => j !== i))}
                aria-label={`ลบข้อที่ ${i + 1}`}
              >
                <IconTrash size={16} />
              </button>
            </div>
            <TextArea
              rows={3}
              maxLength={1000}
              value={r.reply}
              onChange={(e) => setRules((all) => all.map((x, j) => (j === i ? { ...x, reply: e.target.value } : x)))}
              placeholder="ข้อความที่จะตอบกลับ"
              disabled={!can}
              aria-label={`คำตอบข้อที่ ${i + 1}`}
            />
          </div>
        ))}
        {!rules.length && <p className="muted" style={{ margin: 0, fontSize: 13 }}>ยังไม่มีคีย์เวิร์ด — ทุกข้อความเข้ากล่องข้อความ</p>}
      </div>

      <LineFlowEditor
        enabled={guided}
        nodes={nodes}
        disabled={!can}
        onEnabledChange={setGuided}
        onNodesChange={setNodes}
      />

      <button type="button" className="btn btn-primary" disabled={!can || saving} onClick={() => void save()}>
        <IconSave size={16} />
        <span>{saving ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}</span>
      </button>
    </>
  );
}

// ── เมนู LINE OA ─────────────────────────────────────────────────────────────
const DEFAULT_COLORS = ['#2f6fed', '#f59e0b', '#10b981', '#ec4899'];

/** ปุ่มในฟอร์ม: รูปที่เลือกใหม่ (ยังไม่อัปโหลด) อยู่ใน pendingImage */
type DraftButton = LineMenuButton & { pendingImage?: File | null };

const MENU_IMAGE_ACCEPT = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** โหลดรูปพื้นหลังของแต่ละปุ่มเป็น ImageBitmap สำหรับวาดตัวอย่าง (โหลดใหม่เมื่อรูปเปลี่ยนเท่านั้น) */
function useMenuImages(buttons: DraftButton[]): Array<ImageBitmap | null> {
  const [images, setImages] = useState<Array<ImageBitmap | null>>([]);
  const sig = buttons
    .map((b) => (b.pendingImage
      ? `f:${b.pendingImage.name}:${b.pendingImage.size}:${b.pendingImage.lastModified}`
      : (b.bg_image ? `p:${b.bg_image}` : '-')))
    .join('|');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next = await Promise.all(buttons.map(async (b) => {
        try {
          const blob = b.pendingImage
            ?? (b.bg_image && api.adminLineMenuImageBlob ? await api.adminLineMenuImageBlob(b.bg_image) : null);
          return blob ? await createImageBitmap(blob) : null;
        } catch {
          return null;
        }
      }));
      if (!cancelled) setImages(next);
    })();
    return () => { cancelled = true; };
    // ดึงใหม่เฉพาะเมื่อชุดรูปเปลี่ยน (sig) ไม่ใช่ทุกครั้งที่พิมพ์ชื่อปุ่ม
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return images;
}

function MenuTab({ settings, onSaved }: { settings: LineSettings; onSaved: (s: LineSettings) => void }) {
  const can = settings.can_manage;
  const [buttons, setButtons] = useState<DraftButton[]>(settings.menu);
  const [chatBar, setChatBar] = useState(settings.menu_chat_bar_text);
  const [bg, setBg] = useState(settings.menu_bg);
  const [busy, setBusy] = useState<'save' | 'sync' | 'delete' | ''>('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const images = useMenuImages(buttons);

  // วาดตัวอย่างทุกครั้งที่แก้ (รอฟอนต์ไทยโหลดก่อนครั้งแรก)
  useEffect(() => {
    let cancelled = false;
    void ensureMenuFonts().then(() => {
      if (!cancelled && canvasRef.current) drawRichMenu(canvasRef.current, buttons, bg, images);
    });
    return () => { cancelled = true; };
  }, [buttons, bg, images]);

  function buildPatch(list: DraftButton[]): LineSettingsPatch {
    return {
      menu: list.map((b) => ({
        label: b.label.trim(),
        type: b.type,
        value: b.value.trim(),
        color: b.color,
        icon: iconKeyFor(b),
        bg_image: b.bg_image ?? null,
        show_label: menuShowsLabel(b),
      })),
      menu_chat_bar_text: chatBar.trim(),
      menu_bg: bg,
    };
  }

  function update(i: number, next: Partial<DraftButton>) {
    setButtons((all) => all.map((b, j) => (j === i ? { ...b, ...next } : b)));
  }

  /** อัปโหลดรูปที่เลือกใหม่ของทุกปุ่มก่อนบันทึก คืนรายการปุ่มที่มีพาธรูปครบ */
  async function uploadPendingImages(list: DraftButton[]): Promise<DraftButton[]> {
    const out: DraftButton[] = [];
    for (const b of list) {
      if (!b.pendingImage) {
        out.push(b);
        continue;
      }
      const blob = await prepareSlipImage(b.pendingImage);
      if (!api.adminLineUploadMenuImage) throw new Error('SYS-015');
      const path = await api.adminLineUploadMenuImage(blob);
      out.push({ ...b, bg_image: path, pendingImage: null });
    }
    return out;
  }

  async function saveOnly(): Promise<boolean> {
    if (!api.adminLineSaveSettings) {
      notifyCode('SYS-015');
      return false;
    }
    try {
      const list = await uploadPendingImages(buttons);
      onSaved(await api.adminLineSaveSettings(buildPatch(list)));
      setButtons(list);
      // รูปเดิมที่ไม่ได้ใช้แล้ว (ถูกแทนหรือถูกลบปุ่ม) ลบทิ้ง ไม่ให้สะสมใน Storage
      const kept = new Set(list.map((b) => b.bg_image).filter(Boolean));
      const stale = settings.menu.map((b) => b.bg_image).filter((p): p is string => Boolean(p) && !kept.has(p));
      if (stale.length > 0 && api.adminLineRemoveMenuImages) {
        void api.adminLineRemoveMenuImages(stale).catch(() => undefined);
      }
      return true;
    } catch (e) {
      if (e instanceof Error && e.message === 'SYS-015') notifyCode('SYS-015');
      else notifyError(e);
      return false;
    }
  }

  async function onSave() {
    setBusy('save');
    if (await saveOnly()) toast.ok('บันทึกร่างเมนูแล้ว (ยังไม่ส่งขึ้น LINE)');
    setBusy('');
  }

  async function onSync() {
    if (!api.adminLineSyncMenu || !canvasRef.current) {
      notifyCode('SYS-015');
      return;
    }
    setBusy('sync');
    try {
      if (!(await saveOnly())) return;
      await ensureMenuFonts();
      drawRichMenu(canvasRef.current, buttons, bg, images);
      const image = await canvasToMenuBase64(canvasRef.current);
      await api.adminLineSyncMenu(image);
      if (api.adminLineSettings) onSaved(await api.adminLineSettings());
      toast.ok('อัปเดตเมนูใน LINE OA แล้ว — ผู้ใช้อาจเห็นเมนูใหม่หลังเปิดแชทใหม่');
    } catch (e) {
      if (e instanceof Error && e.message === 'IMAGE_TOO_LARGE') notifyCode('ADM-030');
      else notifyError(e);
    } finally {
      setBusy('');
    }
  }

  async function onDelete() {
    if (!api.adminLineDeleteMenu) return;
    setBusy('delete');
    try {
      await api.adminLineDeleteMenu();
      if (api.adminLineSettings) onSaved(await api.adminLineSettings());
      toast.ok('ลบเมนูออกจาก LINE OA แล้ว');
      setConfirmDelete(false);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      {!can && (
        <div className="card" style={{ padding: 14, marginBottom: 14, display: 'flex', gap: 8 }}>
          <IconWarning size={18} />
          <span className="muted" style={{ fontSize: 13 }}>ดูได้อย่างเดียว — แก้เมนูได้เฉพาะผู้ดูแลระดับสูงสุด (superadmin)</span>
        </div>
      )}

      <div className="card" style={{ padding: 16, marginBottom: 14, display: 'grid', gap: 12 }}>
        <div className="row-between" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>ตัวอย่างรูปเมนู (2500 × 843)</h3>
          {settings.rich_menu_id ? (
            <Badge kind="ok">ใช้งานใน LINE · อัปเดต {when(settings.menu_synced_at)}</Badge>
          ) : (
            <Badge kind="note">ยังไม่ได้ส่งเมนูขึ้น LINE</Badge>
          )}
        </div>
        <canvas ref={canvasRef} className="line-menu-preview" aria-label="ตัวอย่างรูปเมนู LINE OA" />
        <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.7 }}>
          ระบบวาดรูปจากชื่อปุ่ม/สีด้านล่างในเบราว์เซอร์ แล้วอัปโหลดเป็นเมนูหลักของ OA ให้ (แทนเมนูเดิม)
        </p>
      </div>

      <div className="card" style={{ padding: 16, marginBottom: 14, display: 'grid', gap: 12 }}>
        <div className="row-between" style={{ alignItems: 'center', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>ปุ่มในเมนู ({buttons.length}/4)</h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!can || buttons.length >= 4}
            onClick={() => setButtons((all) => [
              ...all,
              { label: 'ปุ่มใหม่', type: 'uri', value: '/', color: DEFAULT_COLORS[all.length % DEFAULT_COLORS.length]! },
            ])}
          >
            <IconPlus size={14} />
            <span>เพิ่มปุ่ม</span>
          </button>
        </div>

        {buttons.map((b, i) => (
          <div key={i} className="line-btn-row">
            <div className="row-between" style={{ gap: 8, alignItems: 'center' }}>
              <strong style={{ fontSize: 13 }}>ปุ่มที่ {i + 1}</strong>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!can || buttons.length <= 2}
                onClick={() => setButtons((all) => all.filter((_, j) => j !== i))}
                aria-label={`ลบปุ่มที่ ${i + 1}`}
              >
                <IconTrash size={16} />
              </button>
            </div>
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              <TextInput
                value={b.label}
                maxLength={14}
                onChange={(e) => update(i, { label: e.target.value })}
                placeholder="ชื่อปุ่ม (ไม่เกิน 14 ตัว)"
                disabled={!can}
                aria-label={`ชื่อปุ่มที่ ${i + 1}`}
              />
              <Select
                value={b.type}
                onChange={(v) => update(i, { type: v, value: v === 'uri' ? '/' : 'สอบถามแอดมิน', icon: undefined })}
                options={[
                  { value: 'uri', label: 'เปิดลิงก์ / หน้าเว็บ' },
                  { value: 'message', label: 'ส่งข้อความเข้าแชท' },
                ]}
                disabled={!can}
                aria-label={`ชนิดปุ่มที่ ${i + 1}`}
              />
              <Select
                value={iconKeyFor(b)}
                onChange={(v) => update(i, { icon: v })}
                options={MENU_ICON_OPTIONS}
                disabled={!can}
                aria-label={`ไอคอนปุ่มที่ ${i + 1}`}
              />
              <ColorInput value={b.color} onChange={(c) => update(i, { color: c })} disabled={!can} aria-label={`สีปุ่มที่ ${i + 1}`} />
            </div>
            <TextInput
              value={b.value}
              maxLength={300}
              onChange={(e) => update(i, { value: e.target.value, icon: b.icon ?? defaultIconFor({ type: b.type, value: e.target.value }) })}
              placeholder={b.type === 'uri' ? '/wallet/topup หรือ https://…' : 'ข้อความที่ผู้ใช้จะส่งเมื่อกดปุ่ม'}
              disabled={!can}
              aria-label={b.type === 'uri' ? `ลิงก์ปุ่มที่ ${i + 1}` : `ข้อความปุ่มที่ ${i + 1}`}
            />
            <span className="muted" style={{ fontSize: 12 }}>
              {b.type === 'uri'
                ? 'ขึ้นต้นด้วย / จะต่อท้ายโดเมนเว็บให้ (เช่น /wallet/topup) หรือใส่ https://… เต็ม ๆ'
                : 'ข้อความนี้จะเข้าระบบเหมือนผู้ใช้พิมพ์เอง — ถ้าตรงกับปุ่มนี้ ระบบตอบ “ข้อความเมื่อกดปุ่มสอบถาม” และไม่เข้ากล่อง'}
            </span>
            <div style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontWeight: 600, fontSize: 13 }}>รูปพื้นหลังปุ่ม (ไม่บังคับ)</span>
              <FileDropZone
                files={b.pendingImage ? [b.pendingImage] : []}
                onChange={(next) => update(i, { pendingImage: next[0] ?? null })}
                onReject={(reason) => {
                  if (reason === 'type') notifyCode('UPL-002');
                  else notifyCode('VAL-207', { max: 1 });
                }}
                accept={MENU_IMAGE_ACCEPT}
                maxFiles={1}
                label={b.bg_image || b.pendingImage ? 'เปลี่ยนรูปพื้นหลังปุ่ม' : 'ลากรูปมาวาง หรือกดเลือกรูป'}
                hint="ใช้รูปแทนสีปุ่ม (JPEG, PNG, WebP) · ถ้าไม่ใส่รูป ระบบจะใช้สีปุ่ม"
                disabled={!can}
              />
              {b.bg_image && !b.pendingImage && (
                <div className="row-between" style={{ gap: 8, alignItems: 'center' }}>
                  <span className="muted" style={{ fontSize: 12 }}>ใช้รูปที่บันทึกไว้แล้ว</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!can}
                    onClick={() => update(i, { bg_image: null })}
                  >
                    <IconTrash size={14} />
                    <span>ลบรูป ใช้สีปุ่มแทน</span>
                  </button>
                </div>
              )}
            </div>
            <div className="row-between" style={{ gap: 12, alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>แสดงไอคอนและชื่อปุ่มบนรูป</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  ปิดอยู่ = รูปเมนูไม่มีตัวอักษรและไอคอน (ชื่อปุ่มด้านบนยังใช้เป็นข้อความของ LINE)
                </div>
              </div>
              <Switch
                checked={menuShowsLabel(b)}
                onChange={(v) => update(i, { show_label: v })}
                disabled={!can}
                aria-label={`แสดงไอคอนและชื่อปุ่มที่ ${i + 1} บนรูป`}
              />
            </div>
          </div>
        ))}

        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', alignItems: 'end' }}>
          <div style={{ display: 'grid', gap: 4 }}>
            <label htmlFor="line-chatbar" style={{ fontWeight: 600, fontSize: 13 }}>ข้อความแถบเมนูในแชท</label>
            <TextInput id="line-chatbar" value={chatBar} maxLength={14} onChange={(e) => setChatBar(e.target.value)} disabled={!can} />
          </div>
          <div style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>สีพื้นหลังเมนู</span>
            <ColorInput value={bg} onChange={setBg} disabled={!can} aria-label="สีพื้นหลังเมนู" />
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" disabled={!can || busy !== ''} onClick={() => void onSync()}>
          <IconUpload size={16} />
          <span>{busy === 'sync' ? 'กำลังอัปเดตใน LINE…' : 'บันทึกและอัปเดตเมนูใน LINE'}</span>
        </button>
        <button type="button" className="btn btn-ghost" disabled={!can || busy !== ''} onClick={() => void onSave()}>
          <IconSave size={16} />
          <span>{busy === 'save' ? 'กำลังบันทึก…' : 'บันทึกร่างอย่างเดียว'}</span>
        </button>
        {settings.rich_menu_id && (
          <button type="button" className="btn btn-ghost" disabled={!can || busy !== ''} onClick={() => setConfirmDelete(true)}>
            <IconTrash size={16} />
            <span>ลบเมนูออกจาก LINE</span>
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="ลบเมนูออกจาก LINE OA?"
        description="ผู้ใช้จะไม่เห็นเมนูด้านล่างแชทอีกจนกว่าจะอัปเดตเมนูใหม่"
        confirmLabel="ลบเมนู"
        danger
        busy={busy === 'delete'}
        onConfirm={() => void onDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

// ── หน้าหลัก ────────────────────────────────────────────────────────────────
export function AdminLinePage() {
  const [tab, setTab] = useState<Tab>('inbox');
  const [settings, setSettings] = useState<LineSettings | null>(null);
  const [summary, setSummary] = useState<LineSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    if (!api.adminLineSummary) return;
    try {
      setSummary(await api.adminLineSummary());
    } catch (e) {
      notifyError(e);
    }
  }, []);

  const loadAll = useCallback(async () => {
    if (!api.adminLineSettings || !api.adminLineSummary) {
      notifyCode('SYS-015');
      setLoading(false);
      return;
    }
    try {
      const [s, sum] = await Promise.all([api.adminLineSettings(), api.adminLineSummary()]);
      setSettings(s);
      setSummary(sum);
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="LINE OA"
        desc="ล็อกอินด้วย LINE · กล่องข้อความจากผู้ใช้ · ตอบอัตโนมัติ · เมนูเปิดเว็บ/เติมเงิน/สอบถาม"
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadAll()}>
            <IconRefresh size={16} />
            <span>รีเฟรช</span>
          </button>
        )}
      />

      {summary && (
        <div className="stat-grid admin-stat-4" style={{ marginBottom: 14 }}>
          <div className="card stat">
            <div className="lbl">รอจัดการ</div>
            <div className="val">{n(summary.new_messages)}</div>
            <div className="sub">ข้อความจาก LINE OA</div>
          </div>
          <div className="card stat">
            <div className="lbl">ข้อความทั้งหมด</div>
            <div className="val">{n(summary.total_messages)}</div>
          </div>
          <div className="card stat">
            <div className="lbl">เพื่อน OA</div>
            <div className="val">{n(summary.contacts)}</div>
            <div className="sub">ยังติดตามอยู่</div>
          </div>
          <div className="card stat">
            <div className="lbl">บัญชีเว็บที่ผูก LINE</div>
            <div className="val">{n(summary.linked_accounts)}</div>
          </div>
        </div>
      )}

      <div
        className="admin-topup-tabs"
        role="tablist"
        aria-label="หัวข้อ LINE OA"
        style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 14 }}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'on' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <PageLoading label="กำลังโหลดการตั้งค่า LINE…" />
      ) : (
        <>
          {tab === 'inbox' && <InboxTab onChanged={() => void loadSummary()} />}
          {tab === 'settings' && settings && <SettingsTab settings={settings} onSaved={setSettings} />}
          {tab === 'menu' && settings && <MenuTab settings={settings} onSaved={setSettings} />}
        </>
      )}
    </div>
  );
}
