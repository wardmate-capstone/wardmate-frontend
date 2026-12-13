import { useEffect, useId, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowCounterClockwise, Info, PencilSimple, Warning } from '@phosphor-icons/react';
import { getAccount } from '@/lib/api';
import { Badge, Button, Input, Modal, RefreshButton, textareaClass, toast } from '@/components/ui';
import { useSystemAdministration } from '@/hooks/useSystemAdministration';
import { useAuthStore } from '@/stores/authStore';
import { reasonSchema, systemAdministrationApi as api, systemError, systemErrorCode, type SystemSetting } from '@/lib/api/systemAdministration';
import { auditTime, SystemRequestStatus } from './SystemAuditShared';
import {
  DEADLINE_NOTE, FILE_SIZE_NOTE, GROUP_TABS, WEEKDAYS, fieldKind, formatSettingValue, initialDraft, parseDraft, rangeText,
  settingGroup, settingNotes, settingSection, type GroupTab, type SettingDraft,
} from './systemSettingFields';

const SAVED_MESSAGE = 'Đã lưu. Các dịch vụ áp dụng trong khoảng 30 giây.';
const settingsKey = (userId?: string) => ['system-administration', userId, 'settings', null];

/** Người cập nhật: tra tên đăng nhập từ IAM, không hiện GUID; tra không được thì ghi chung (L26). */
function UpdatedBy({ id }: { id?: string | null }) {
  const account = useQuery({ queryKey: ['account', id], queryFn: () => getAccount(id!), enabled: Boolean(id), staleTime: 300_000, retry: false });
  if (!id) return <>quản trị viên</>;
  return <span title={id}>{account.data?.username ?? (account.isPending ? '…' : 'quản trị viên')}</span>;
}

function Notes({ items }: { items: string[] }) {
  if (!items.length) return null;
  return <ul className="space-y-1">{items.map(item => <li key={item} className="flex items-start gap-1.5 text-sm text-amber-900"><Warning size={16} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0 text-amber-600" />{item}</li>)}</ul>;
}

function SettingRow({ setting, onEdit, onReset }: { setting: SystemSetting; onEdit: () => void; onReset: () => void }) {
  const label = setting.label || setting.key;
  const range = rangeText(setting);
  // Ghi chú dung lượng đã nằm ở đầu nhóm "Dung lượng tệp tải lên"; dòng PDF kiến thức (tab AI) vẫn hiện riêng.
  const notes = settingNotes(setting.key).filter(note => !(note === FILE_SIZE_NOTE && setting.key.startsWith('file.')));
  return <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
    <div className="min-w-0 flex-1 space-y-1.5">
      <h4 className="font-semibold text-slate-900">{label}</h4>
      {setting.description && <p className="text-sm text-slate-600">{setting.description}</p>}
      <p className="text-sm text-slate-600">
        {range && <>Cho phép: {range}</>}{range && setting.defaultValue != null && ' · '}
        {setting.defaultValue != null && <>Mặc định: {formatSettingValue(setting, setting.defaultValue)}</>}
      </p>
      <Notes items={notes} />
    </div>
    <div className="flex shrink-0 flex-col gap-2 sm:items-end sm:text-right">
      <p className="text-lg font-bold text-slate-950">{formatSettingValue(setting, setting.value)}</p>
      {setting.isDefault
        ? <Badge variant="neutral" className="self-start text-xs sm:self-end">Mặc định</Badge>
        : <p className="text-xs text-slate-600">Đã sửa bởi <UpdatedBy id={setting.updatedBy} /> lúc {auditTime(setting.updatedAtUtc)}</p>}
      <div className="flex flex-wrap gap-2 sm:justify-end">
        <Button variant="outline" size="small" onClick={onEdit} aria-label={`Sửa ${label}`}><PencilSimple size={16} aria-hidden="true" />Sửa</Button>
        {!setting.isDefault && <Button variant="ghost" size="small" onClick={onReset} aria-label={`Về mặc định: ${label}`}><ArrowCounterClockwise size={16} aria-hidden="true" />Về mặc định</Button>}
      </div>
    </div>
  </li>;
}

const dialogSchema = z.object({ text: z.string(), mask: z.number(), flag: z.boolean(), reason: reasonSchema });
type DialogForm = z.infer<typeof dialogSchema>;

/** Ô nhập theo loại khóa: giờ làm, HH:mm, 7 ô ngày, Có/Không, nhiệt độ AI, số nguyên. */
function ValueField({ setting, form }: { setting: SystemSetting; form: UseFormReturn<DialogForm> }) {
  const id = useId();
  const { errors } = form.formState;
  const kind = fieldKind(setting.key);
  const range = rangeText(setting) ?? undefined;
  const flag = form.watch('flag');
  const mask = form.watch('mask');
  if (kind === 'weekdays') {
    return <fieldset className="space-y-2" aria-describedby={errors.mask ? `${id}-mask-error` : undefined}>
      <legend className="text-sm font-semibold text-slate-800">Các ngày làm việc <span aria-hidden="true">*</span></legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{WEEKDAYS.map(day => <label key={day.bit} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm has-[:checked]:border-red-600 has-[:checked]:bg-red-50">
        <input type="checkbox" className="size-4 accent-red-700" checked={Boolean(mask & day.bit)}
          onChange={event => { form.setValue('mask', event.target.checked ? mask | day.bit : mask & ~day.bit); form.clearErrors('mask'); }} />{day.name}</label>)}</div>
      {errors.mask && <p id={`${id}-mask-error`} role="alert" className="text-sm text-red-800">{errors.mask.message}</p>}
    </fieldset>;
  }
  if (kind === 'toggle') {
    return <fieldset className="space-y-2"><legend className="text-sm font-semibold text-slate-800">{setting.label}</legend>
      <div className="flex gap-2">{[{ value: true, text: 'Có' }, { value: false, text: 'Không' }].map(option => <label key={option.text} className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold has-[:checked]:border-red-600 has-[:checked]:bg-red-50 has-[:checked]:text-red-800">
        <input type="radio" name={`${id}-flag`} className="size-4 accent-red-700" checked={flag === option.value} onChange={() => form.setValue('flag', option.value)} />{option.text}</label>)}</div>
    </fieldset>;
  }
  if (kind === 'temperature') {
    return <div className="space-y-3">
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-red-700" {...form.register('flag', { onChange: () => form.clearErrors('text') })} />Dùng mặc định Gemini</label>
      {!flag && <Input label="Độ ngẫu nhiên mới" inputMode="decimal" required {...form.register('text')} error={errors.text?.message} hint="Từ 0 đến 2, ví dụ 0,2. Càng thấp thì AI trả lời càng ổn định." />}
    </div>;
  }
  if (kind === 'time') return <Input label="Giờ mới" type="time" required {...form.register('text')} error={errors.text?.message} hint={range} />;
  if (kind === 'hours') return <Input label="Số giờ làm việc" inputMode="decimal" required {...form.register('text')} error={errors.text?.message} hint={`${range ?? ''}${range ? '. ' : ''}Cho phép lẻ 0,5 giờ, ví dụ 45 hoặc 45,5.`} />;
  return <Input label={`Giá trị mới${setting.unit ? ` (${kind === 'percent' ? '%' : setting.unit})` : ''}`} type="number" inputMode="numeric" step={1} min={setting.min ?? undefined} max={setting.max ?? undefined} required {...form.register('text')} error={errors.text?.message} hint={range} />;
}

type Mode = 'edit' | 'reset';
function SettingDialog({ initial, mode, all, onClose }: { initial: SystemSetting; mode: Mode; all: SystemSetting[]; onClose: () => void }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [needsRead, setNeedsRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const userId = useAuthStore(state => state.user?.id);
  const cache = useQueryClient();
  const latest = useRef({ snapshot: initial, all });
  latest.current = { snapshot, all };
  // Kiểm giá trị (theo khoảng của khóa, giờ bắt đầu < kết thúc…) cùng lúc với lý do để báo mọi lỗi một lần.
  const form = useForm<DialogForm>({
    defaultValues: { ...initialDraft(initial), reason: '' },
    resolver: async (values, context, options) => {
      const result = await zodResolver(dialogSchema)(values, context, options);
      const parsed = mode === 'edit' ? parseDraft(latest.current.snapshot, values, latest.current.all) : null;
      if (parsed?.error === undefined) return result;
      return { values: {}, errors: { ...result.errors, [parsed.field]: { type: 'validate', message: parsed.error } } };
    },
  });
  const reason = form.watch('reason');
  const draft = form.watch();
  const label = snapshot.label || snapshot.key;
  const kind = fieldKind(snapshot.key);
  // Xem trước số sẽ lưu cho các ô đã quy đổi (giờ → phút, HH:mm → phút, ngày → tổng mặt nạ).
  const preview = mode === 'edit' && kind !== 'number' && kind !== 'percent' && kind !== 'toggle' ? parseDraft(snapshot, draft as SettingDraft, all) : null;
  useEffect(() => { form.setFocus(mode === 'edit' && kind !== 'weekdays' && kind !== 'toggle' ? 'text' : 'reason'); }, [form, mode, kind]);

  const sameUser = () => useAuthStore.getState().user?.id === userId && !!useAuthStore.getState().user?.roles.includes('IT_ADMIN');
  function replaceRow(next: SystemSetting) {
    cache.setQueryData<SystemSetting[]>(settingsKey(userId), rows => rows?.map(row => row.key === next.key ? next : row));
  }
  async function invalidateAudits() {
    await cache.invalidateQueries({ predicate: query => query.queryKey[0] === 'system-administration' && query.queryKey[1] === userId && query.queryKey[2] !== 'settings' });
  }
  async function readLatest(prefix: string) {
    try {
      const latest = await api.setting(snapshot.key);
      if (!sameUser()) return;
      setSnapshot(latest); replaceRow(latest); setNeedsRead(false);
      if (mode === 'reset' && latest.isDefault) { toast.info(`${prefix} Cấu hình này đã ở giá trị mặc định.`); onClose(); return; }
      setNotice(`${prefix} Đã tải giá trị mới nhất: ${formatSettingValue(latest, latest.value)}. Nội dung bạn nhập vẫn được giữ; kiểm tra lại rồi bấm lưu.`);
    } catch (readError) {
      setNeedsRead(true); setNotice(prefix); setError(systemError(readError));
    }
  }
  async function submit(values: DialogForm) {
    if (lock.current || needsRead || !sameUser()) return;
    let value: number | undefined;
    if (mode === 'edit') {
      const parsed = parseDraft(snapshot, values, all);
      if (parsed.error !== undefined) { form.setError(parsed.field, { message: parsed.error }); return; }
      value = parsed.value;
      if (!snapshot.isDefault && value === snapshot.value) { form.setError('text', { message: 'Giá trị mới đang giống giá trị hiện tại.' }); return; }
    }
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const result = mode === 'edit'
        ? await api.update(snapshot.key, { value: value!, expectedVersion: snapshot.version, reason: values.reason })
        : await api.reset(snapshot.key, { expectedVersion: snapshot.version, reason: values.reason });
      if (!sameUser()) return;
      replaceRow(result);
      toast.success(SAVED_MESSAGE);
      onClose();
      void invalidateAudits();
    } catch (saveError) {
      if (!sameUser()) return;
      const code = systemErrorCode(saveError);
      const status = axios.isAxiosError(saveError) ? saveError.response?.status : undefined;
      if (code === 'system.setting_not_found' || (status === 404 && !code)) {
        toast.error('Khóa cấu hình không còn được hỗ trợ.');
        await cache.invalidateQueries({ queryKey: settingsKey(userId) });
        onClose(); return;
      }
      if (axios.isAxiosError(saveError) && saveError.response?.data?.errors) {
        for (const [key, messages] of Object.entries(saveError.response.data.errors)) {
          const field = key.replace(/^\$\./, '').toLowerCase();
          if ((field === 'value' || field === 'reason') && Array.isArray(messages)) {
            form.setError(field === 'value' ? 'text' : 'reason', { message: messages.filter(item => typeof item === 'string').join(' ') || 'Vui lòng kiểm tra thông tin.' });
          }
        }
      }
      // 409: người khác vừa sửa. Mất kết nối/5xx: chưa chắc đã lưu. Cả hai đều tải lại dòng này, giữ hộp sửa mở, không tự gửi lại.
      const conflict = code === 'system.setting_conflict' || status === 409;
      const uncertain = !axios.isAxiosError(saveError) || !saveError.response || (status! >= 500 && code !== 'system.administration_disabled');
      if (conflict) await readLatest('Cấu hình vừa được người khác sửa.');
      else if (uncertain) await readLatest('Chưa chắc thay đổi đã được lưu do kết nối gián đoạn.');
      else setError(systemError(saveError));
    } finally { lock.current = false; setBusy(false); }
  }
  async function retryRead() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await readLatest(notice || 'Đã tải lại.'); } finally { lock.current = false; setBusy(false); }
  }

  const notes = settingNotes(snapshot.key);
  if (snapshot.group === 'DEADLINE') notes.unshift(DEADLINE_NOTE);
  return <Modal open onOpenChange={open => { if (!open && !busy) onClose(); }}
    title={mode === 'edit' ? `Sửa: ${label}` : `Về mặc định: ${label}`}
    description={mode === 'edit' ? snapshot.description ?? undefined : 'Bỏ giá trị đã sửa để dịch vụ quay về cấu hình mặc định.'}>
    <form noValidate onSubmit={form.handleSubmit(submit)} className="space-y-4">
      <dl className="grid gap-2 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2">
        <div><dt className="text-slate-600">Đang dùng</dt><dd className="font-semibold text-slate-950">{formatSettingValue(snapshot, snapshot.value)}</dd></div>
        {snapshot.defaultValue != null && <div><dt className="text-slate-600">Mặc định</dt><dd className="font-semibold text-slate-950">{formatSettingValue(snapshot, snapshot.defaultValue)}</dd></div>}
      </dl>
      <Notes items={notes} />
      <fieldset disabled={busy} className="space-y-4">
        {mode === 'edit' && <ValueField setting={snapshot} form={form} />}
        {preview?.value !== undefined && <p className="flex items-start gap-1.5 text-sm text-slate-600"><Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          Sẽ lưu: <strong className="text-slate-900">{formatSettingValue(snapshot, preview.value)}</strong>{kind !== 'weekdays' && kind !== 'temperature' && <> ({preview.value} {snapshot.unit})</>}</p>}
        <div className="grid gap-2">
          <label htmlFor="system-setting-reason" className="text-sm font-semibold text-slate-800">Lý do <span aria-hidden="true">*</span></label>
          <textarea id="system-setting-reason" rows={3} required {...form.register('reason')} placeholder="Ví dụ: Tăng hạn tiền kiểm cho đợt cao điểm"
            aria-invalid={!!form.formState.errors.reason} aria-describedby="system-setting-reason-help system-setting-reason-error" className={textareaClass} />
          <p id="system-setting-reason-help" className="text-sm text-slate-600">{reason.trim().length}/500 ký tự · Lý do được ghi vào nhật ký thay đổi.</p>
          {form.formState.errors.reason && <p role="alert" id="system-setting-reason-error" className="text-sm text-red-800">{form.formState.errors.reason.message}</p>}
        </div>
      </fieldset>
      {notice && <div role="status" className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><p>{notice}</p>
        {needsRead && <Button variant="outline" size="small" loading={busy} onClick={() => void retryRead()}>Tải lại cấu hình này</Button>}</div>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="outline" disabled={busy} onClick={onClose}>Hủy</Button>
        <Button type="submit" loading={busy} disabled={needsRead}>{mode === 'edit' ? 'Lưu thay đổi' : 'Về mặc định'}</Button>
      </div>
    </form>
  </Modal>;
}

export function SystemSettingsView({ onHistory }: { onHistory: () => void }) {
  const settings = useSystemAdministration('settings', null, signal => api.settings(signal));
  const [tab, setTab] = useState<GroupTab>('AI');
  const [editing, setEditing] = useState<{ key: string; mode: Mode } | null>(null);
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const rows = settings.data ?? [];
  const current = editing ? rows.find(row => row.key === editing.key) : undefined;
  const sections = useMemo(() => {
    const map = new Map<string | null, SystemSetting[]>();
    for (const row of rows.filter(item => settingGroup(item) === tab)) {
      const name = settingSection(row.key);
      map.set(name, [...(map.get(name) ?? []), row]);
    }
    return [...map.entries()];
  }, [rows, tab]);
  const changed = (group: GroupTab) => rows.filter(row => settingGroup(row) === group && !row.isDefault).length;

  return <section className="admin-card min-w-0 space-y-5 p-4 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="max-w-2xl space-y-2">
        <h2 className="text-lg font-bold">Tham số vận hành</h2>
        <p className="text-sm text-slate-600">Điều chỉnh các con số của hệ thống ngay tại đây, không cần sửa mã hay khởi động lại. Mỗi lần lưu cần ghi lý do và được lưu vào nhật ký; các dịch vụ áp dụng giá trị mới trong khoảng 30 giây.</p>
      </div>
      <RefreshButton loading={settings.isFetching} onClick={() => void settings.refetch()} />
    </div>
    <SystemRequestStatus pending={settings.isPending} fetching={settings.isFetching} error={settings.error} retry={() => void settings.refetch()} />
    {!settings.isError && settings.data && <>
      <div role="tablist" aria-label="Nhóm cấu hình" className="workspace-tabs">{GROUP_TABS.map((item, index) => <button key={item.id} ref={element => { refs.current[index] = element; }} type="button" role="tab"
        id={`${id}-${item.id}`} aria-controls={`${id}-panel`} aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} className="workspace-tab"
        onClick={() => setTab(item.id)} onKeyDown={event => {
          let next = index;
          if (event.key === 'ArrowRight') next = (index + 1) % GROUP_TABS.length;
          else if (event.key === 'ArrowLeft') next = (index - 1 + GROUP_TABS.length) % GROUP_TABS.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = GROUP_TABS.length - 1;
          else return;
          event.preventDefault(); refs.current[next]?.focus(); setTab(GROUP_TABS[next].id);
        }}>{item.label}{changed(item.id) > 0 && <span className="ml-1.5 text-xs font-normal">({changed(item.id)} đã sửa)</span>}</button>)}</div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`} className="min-w-0 space-y-5">
        {tab === 'DEADLINE' && <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><Info size={18} aria-hidden="true" className="mt-0.5 shrink-0" />{DEADLINE_NOTE}</p>}
        {sections.map(([name, items]) => <div key={name ?? 'main'} className="space-y-1">
          {name && <div className="flex flex-wrap items-baseline gap-x-3"><h3 className="text-base font-bold text-slate-900">{name}</h3>{name === 'Dung lượng tệp tải lên' && <span className="text-sm text-amber-900">{FILE_SIZE_NOTE}</span>}</div>}
          <ul className="divide-y divide-slate-200">{items.map(row => <SettingRow key={row.key} setting={row}
            onEdit={() => setEditing({ key: row.key, mode: 'edit' })} onReset={() => setEditing({ key: row.key, mode: 'reset' })} />)}</ul>
        </div>)}
        {sections.length === 0 && <p className="py-5 text-center text-sm text-slate-600">Nhóm này chưa có tham số cấu hình.</p>}
      </div>
    </>}
    <Button variant="outline" onClick={onHistory}>Xem lịch sử thay đổi</Button>
    {editing && current && <SettingDialog key={`${editing.key}-${editing.mode}`} initial={current} mode={editing.mode} all={rows} onClose={() => setEditing(null)} />}
  </section>;
}
