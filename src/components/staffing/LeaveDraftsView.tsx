import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import axios from 'axios';
import { ArrowClockwise, CalendarBlank, CalendarDots, Check, CheckCircle, Clock, FileDoc, FileText, PencilSimple, Trash } from '@phosphor-icons/react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Modal, toast, DateField, EmptyState, ErrorAlert } from '@/components/ui';
import { addCalendarDays } from '@/lib/calendarRules';
import { calendarDate } from '@/lib/scheduleCalendar';
import { describeLeavePeriod, leaveKindLabel, leavePeriodText } from '@/lib/leavePeriod';
import { staffingApi } from '@/lib/api/staffing';
import { workScheduleApi, type LeaveCapabilities, type LeaveDraft } from '@/lib/api/workSchedules';
import { leaveFormError, leaveQuotaWarning } from '@/lib/api/staffingError';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { leaveMetadataSchema, vietnamIso, vietnamLocal } from '@/lib/staffingValidation';
import { OperationError, Pager, QueryState, dateText, fieldClass, useStaffAccess, useStaffOperation, useStaffQuery, validatePeriod } from './shared';
import { PersonalLeaveListToolbar, PersonalLeaveTable } from './PersonalLeaveList';
import { useShiftLeaveRequest } from './ShiftChangesView';
import { LeaveQuotaPreview, useLeaveQuotaAssessment } from './LeaveQuotaPanels';
import { LeaveCalendarNotice, useLeaveCalendar } from './LeaveCalendarCheck';

const DocxEditor = lazy(() => import('@/components/documents/DocxOnlineEditor'));
const createLeaveDialogClass = 'inset-auto left-2 right-2 top-1/2 max-h-[calc(100dvh-1rem)] -translate-y-1/2 rounded-xl sm:max-w-xl';
const wordDialogClass = 'sm:inset-0 sm:left-0 sm:top-0 sm:max-w-none sm:w-full sm:max-h-dvh sm:translate-x-0 sm:translate-y-0';
export function WordViewer({ title, load, onClose }: { title: string; load: (signal: AbortSignal) => Promise<{ blob: Blob; fileName: string }>; onClose: () => void }) {
  const { user } = useStaffAccess();
  return <Modal open onOpenChange={v => !v && onClose()} title="Trình đọc Word" className={wordDialogClass}><Suspense fallback={<p role="status">Đang mở trình đọc Word…</p>}><DocxEditor sourceKey={title} title={title} readOnly author={user?.username || 'Cán bộ'} load={load} onClose={onClose} errorMessage={leaveFormError} /></Suspense></Modal>;
}
type Metadata = { startsAt: string; endsAt: string; reason: string };
const fullDayPeriod = (from: string, to: string) => ({
  startsAt: `${from}T00:00`,
  endsAt: new Date(Date.parse(`${to}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) + 'T00:00',
});
/** Khoảng giờ Việt Nam (yyyy-MM-ddTHH:mm) → ISO UTC cho khung hạn mức; không hợp lệ thì bỏ trống. */
const isoPeriod = (period: { startsAt: string; endsAt: string }) => {
  try { return { startsAt: vietnamIso(period.startsAt), endsAt: vietnamIso(period.endsAt) }; } catch { return {}; }
};
const createLeaveSchema = z.object({
  range: z.enum(['single', 'multiple']), from: z.iso.date('Chọn ngày bắt đầu nghỉ.'), to: z.string(),
  reason: leaveMetadataSchema.shape.reason,
}).superRefine((v, ctx) => {
  if (v.range === 'multiple' && !z.iso.date().safeParse(v.to).success) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'Chọn ngày kết thúc nghỉ.' }); return;
  }
  if (!z.iso.date().safeParse(v.from).success) return;
  const issue = validatePeriod(fullDayPeriod(v.from, v.range === 'single' ? v.from : v.to));
  if (issue) ctx.addIssue({ code: 'custom', path: [v.range === 'single' ? 'from' : 'to'], message: issue });
});
type LeaveKind = 'shift' | 'single' | 'multiple';
const leaveKinds: { value: LeaveKind; label: string; Icon: typeof Clock }[] = [
  { value: 'shift', label: 'Nghỉ theo ca', Icon: Clock },
  { value: 'single', label: 'Nghỉ 1 ngày', Icon: CalendarBlank },
  { value: 'multiple', label: 'Nghỉ nhiều ngày', Icon: CalendarDots },
];
function CreateLeave({ capabilities, onClose, onCreated, onSubmitted, onShiftLeaveSent }: { capabilities: LeaveCapabilities; onClose: () => void; onCreated: (id: string) => void; onSubmitted: (id: string) => void; onShiftLeaveSent: () => void }) {
  const [word, setWord] = useState(capabilities.wordRequired || capabilities.templateConfigured);
  const operation = useStaffOperation(undefined, leaveFormError, false);
  const template = useStaffQuery(['leave-template'], signal => workScheduleApi.template(signal), word && capabilities.templateConfigured);
  const request = useRef<{ body: Metadata & { templateVersionId?: string }; key: string; word: boolean } | null>(null);
  const [quotaWarning, setQuotaWarning] = useState('');
  const [templateChanged, setTemplateChanged] = useState(false);
  const form = useForm<z.infer<typeof createLeaveSchema>>({ resolver: zodResolver(createLeaveSchema), defaultValues: { range: 'single', from: '', to: '', reason: '' } });
  const range = form.watch('range'), from = form.watch('from'), to = range === 'single' ? from : form.watch('to');
  const days = z.iso.date().safeParse(from).success && z.iso.date().safeParse(to).success && to >= from ? Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1 : 0;
  const submitting = form.formState.isSubmitting;
  const locked = submitting || operation.busy || Boolean(request.current);
  // Nghỉ theo ca dùng luồng shift-change-requests (ShiftChangesView); nghỉ 1 ngày / nhiều ngày giữ nguyên luồng đơn nghỉ và Word.
  const [kind, setKind] = useState<LeaveKind>('single');
  const overdue = days > 0 && Date.parse(`${addCalendarDays(to, 1)}T00:00:00+07:00`) <= Date.now();
  const checkCalendar = kind !== 'shift' && days > 0 && days <= 93 && !overdue;
  const quota = useLeaveQuotaAssessment(checkCalendar ? isoPeriod(fullDayPeriod(from, to)) : {}, undefined, true);
  const calendar = useLeaveCalendar(from, to, checkCalendar);
  const holiday = calendar.ready ? calendar.closureThrough() : undefined;
  const calendarErrorId = useId();
  const shiftLeave = useShiftLeaveRequest({ enabled: kind === 'shift', onSent: onShiftLeaveSent, onClose });
  const kindLocked = locked || shiftLeave.busy;
  const duplicate = !word && quota.overlapsLeave;
  const blocked = Boolean(quota.warning || quotaWarning || duplicate || overdue);
  const clearQuotaWarning = () => {
    if (!quotaWarning) return;
    setQuotaWarning('');
    operation.reset();
  };
  const chooseKind = (value: LeaveKind) => { clearQuotaWarning(); setKind(value); if (value !== 'shift') form.setValue('range', value); };
  const submit = form.handleSubmit(async values => {
    if (!request.current && blocked) return;
    if (word && (!capabilities.templateConfigured || !template.data || template.isError)) return;
    const lastDay = values.range === 'single' ? values.from : values.to;
    if (values.from !== from || lastDay !== to || !await calendar.verify()) return;
    const period = fullDayPeriod(values.from, lastDay);
    request.current ??= { body: { startsAt: vietnamIso(period.startsAt), endsAt: vietnamIso(period.endsAt), reason: values.reason, ...(word ? { templateVersionId: template.data!.versionId } : {}) }, key: crypto.randomUUID(), word };
    const sent = request.current;
    setTemplateChanged(false);
    clearQuotaWarning();
    await operation.run(async () => {
      try {
        if (sent.word) {
          try {
            const draft = await workScheduleApi.createDraft(sent.body as Metadata & { templateVersionId: string }, sent.key);
            return { id: draft.id, draft: true };
          } catch (error) {
            if (axios.isAxiosError(error) && error.response?.status === 409 && (error.response.data?.code ?? error.response.data?.extensions?.code) === 'leave.version_conflict') {
              request.current = null;
              setTemplateChanged(true);
            }
            throw error;
          }
        }
        // Legacy policy explicitly permits a text-only request; never use it when Word is required.
        const policy = await workScheduleApi.capabilities();
        if (policy.wordRequired) throw new Error('Đơn nghỉ cần kèm tệp Word. Vui lòng đóng biểu mẫu và tạo đơn Word.');
        return { id: (await staffingApi.requestLeave(sent.body)).id, draft: false };
      } catch (error) {
        // 400 (vượt hạn mức, ngày chưa có lịch, dữ liệu không hợp lệ): BE chưa lưu gì. Mở khóa form, giữ nội dung đã nhập để sửa và gửi lại.
        if (axios.isAxiosError(error) && error.response?.status === 400) request.current = null;
        setQuotaWarning(leaveQuotaWarning(error));
        throw error;
      }
    }, result => {
      toast.success(result.draft ? 'Đã tạo nháp Word.' : 'Đã gửi yêu cầu nghỉ phép.');
      if (result.draft) onCreated(result.id);
      else onSubmitted(result.id);
    }, sent.word);
  });
  const kindPicker = <fieldset className="mb-3" disabled={kindLocked}>
    <legend className="mb-1.5 text-sm font-semibold text-slate-900">Hình thức nghỉ</legend>
    <div role="radiogroup" aria-label="Hình thức nghỉ" className="grid gap-2 sm:grid-cols-3">{leaveKinds.map(({ value, label, Icon }) =>
      <label key={value} className={`relative flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-red-700 has-[:disabled]:cursor-not-allowed ${kind === value ? 'border-red-700 bg-red-50/40 ring-1 ring-red-700' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
        <input type="radio" name="leave-kind" value={value} checked={kind === value} aria-label={label} onChange={() => chooseKind(value)} className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed" />
        <Icon size={20} className={`shrink-0 ${kind === value ? 'text-red-700' : 'text-slate-500'}`} aria-hidden="true" />
        <span className="font-semibold text-slate-900">{label}</span>
      </label>)}</div>
  </fieldset>;
  if (kind === 'shift') return <Modal open title="Tạo đơn xin nghỉ" className={createLeaveDialogClass} headerClassName="px-5 py-4 pr-16" bodyClassName="p-4 sm:p-5" footerClassName="px-5 py-3" onOpenChange={v => !v && !shiftLeave.busy && onClose()} footer={shiftLeave.footer}>
    {kindPicker}{shiftLeave.body}
  </Modal>;
  return <Modal open title="Tạo đơn xin nghỉ" className={createLeaveDialogClass} headerClassName="px-5 py-4 pr-16" bodyClassName="p-4 sm:p-5" footerClassName="px-5 py-3" onOpenChange={v => !v && !submitting && !operation.busy && onClose()} footer={<><Button variant="ghost" className="border border-slate-200 hover:text-slate-900" disabled={locked} onClick={() => { form.reset(); operation.reset(); clearQuotaWarning(); setTemplateChanged(false); setKind('single'); setWord(capabilities.wordRequired || capabilities.templateConfigured); }}>Đặt lại</Button><Button disabled={submitting || operation.busy || (!request.current && blocked) || (checkCalendar && !calendar.ready) || Boolean(holiday) || (word && (!template.data || template.isError || !capabilities.templateConfigured)) || (!word && operation.review)} onClick={() => void submit()}>{operation.busy ? 'Đang lưu…' : request.current && operation.review && word ? 'Gửi lại cùng yêu cầu' : word ? 'Tạo nháp Word' : 'Gửi đơn không kèm Word'}</Button></>}>
    {kindPicker}
    {word && !capabilities.templateConfigured && <p role="alert" className="mb-4 text-red-800">Chưa có mẫu đơn Word. Vui lòng liên hệ quản trị viên.</p>}
    {word && capabilities.templateConfigured && (template.isPending
      ? <p role="status" className="mb-2 text-sm text-slate-600">Đang tải mẫu Word…</p>
      : template.isError && <ErrorAlert onRetry={() => void template.refetch()}>Chưa tải được mẫu Word.</ErrorAlert>)}
    <form onSubmit={e => void submit(e)} noValidate className="space-y-3"><fieldset disabled={locked} className="space-y-3">
      <div className={`grid gap-4 ${range === 'multiple' ? 'sm:grid-cols-2' : ''}`}>
        <label className="staff-field">{range === 'single' ? 'Ngày nghỉ' : 'Từ ngày'}<DateField className={fieldClass} {...form.register('from', { onChange: clearQuotaWarning })} aria-invalid={Boolean(form.formState.errors.from || holiday)} aria-describedby={form.formState.errors.from ? 'create-leave-from-error' : holiday ? calendarErrorId : undefined} /></label>
        {range === 'multiple' && <label className="staff-field">Đến ngày<DateField className={fieldClass} {...form.register('to', { onChange: clearQuotaWarning })} aria-invalid={Boolean(form.formState.errors.to || holiday)} aria-describedby={form.formState.errors.to ? 'create-leave-to-error' : holiday ? calendarErrorId : undefined} /></label>}
      </div>
      <LeaveCalendarNotice calendar={calendar} closure={holiday} id={calendarErrorId} />
      {overdue ? <p role="alert" className="text-sm text-red-800">Đã quá hạn gửi đơn nghỉ phép.</p>
        : !!days && days <= 93 && !holiday && !calendar.unavailable && <LeaveQuotaPreview assessment={quota} serverWarning={quotaWarning} onQuotaReload={clearQuotaWarning} />}
      <label className="staff-field">Lý do nghỉ<textarea rows={2} maxLength={2000} placeholder="Ví dụ: Giải quyết công việc cá nhân…" className={fieldClass} {...form.register('reason')} aria-invalid={Boolean(form.formState.errors.reason)} aria-describedby={form.formState.errors.reason ? 'create-leave-reason-error' : undefined} /></label>
      <label className="flex min-h-9 items-start gap-2 text-sm"><input type="checkbox" checked={word} disabled={capabilities.wordRequired || locked} onChange={e => setWord(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-red-700" /><span>Soạn đơn Word trực tiếp{capabilities.wordRequired && <span className="block text-xs text-slate-500">Đơn nghỉ cần kèm mẫu Word.</span>}</span></label>
    </fieldset>{Object.entries(form.formState.errors).map(([name, error]) => <p id={`create-leave-${name}-error`} key={name} role="alert" className="text-sm text-red-800">{error.message}</p>)}</form>
    {duplicate && !quota.warning && !quotaWarning && <p role="alert" className="text-sm text-red-800">Khoảng nghỉ trùng với đơn đã gửi.</p>}
    {templateChanged ? <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Mẫu Word vừa thay đổi. Nội dung đã nhập vẫn còn. Chọn Tạo nháp Word để dùng mẫu hiện hành.</p> : !quotaWarning && <OperationError compact operation={operation} />}
    {request.current && operation.error && <p className="mt-3 text-sm text-slate-600">Kiểm tra danh sách nháp/đơn nếu đóng cửa sổ này. Khi gửi lại, hệ thống dùng đúng nội dung của lần gửi trước.</p>}
  </Modal>;
}

// ---- Nháp đơn xin nghỉ: wizard 3 bước (Thông tin nghỉ → Soạn đơn Word → Kiểm tra và nộp) ----
type DraftStep = 1 | 2 | 3;
type InfoValues = { mode: 'days' | 'hours'; from: string; to: string; startsAt: string; endsAt: string; reason: string };
type InfoIssues = { period?: string; reason?: string };
const draftSteps: [DraftStep, string][] = [[1, 'Thông tin nghỉ'], [2, 'Soạn đơn Word'], [3, 'Kiểm tra và nộp']];
const isIsoDay = (value: string) => z.iso.date().safeParse(value).success;
const atMidnight = (iso: string) => vietnamLocal(iso).endsWith('T00:00');
/**
 * Nghỉ trọn ngày được lưu [00:00 ngày đầu, 00:00 ngày sau ngày cuối) giờ Việt Nam (giống CreateLeave):
 * hiển thị "Đến ngày" = ngày kết thúc − 1, khi lưu đổi lại bằng fullDayPeriod. Khoảng khác giữ dạng ngày giờ.
 */
function infoDefaults(draft: LeaveDraft): InfoValues {
  const start = vietnamLocal(draft.startsAtUtc), end = vietnamLocal(draft.endsAtUtc);
  const days = atMidnight(draft.startsAtUtc) && atMidnight(draft.endsAtUtc);
  return { mode: days ? 'days' : 'hours', from: start.slice(0, 10), to: days ? addCalendarDays(end.slice(0, 10), -1) : end.slice(0, 10), startsAt: start, endsAt: end, reason: draft.reason };
}
const infoPeriod = (v: InfoValues) => v.mode === 'days' ? fullDayPeriod(v.from, v.to) : { startsAt: v.startsAt, endsAt: v.endsAt };
function infoIssues(v: InfoValues): InfoIssues {
  const issues: InfoIssues = {};
  if (v.mode === 'days' && (!isIsoDay(v.from) || !isIsoDay(v.to))) issues.period = 'Chọn ngày bắt đầu và ngày kết thúc nghỉ.';
  else { const period = validatePeriod(infoPeriod(v)); if (period) issues.period = period; }
  const reason = leaveMetadataSchema.shape.reason.safeParse(v.reason);
  if (!reason.success) issues.reason = reason.error.issues[0]?.message;
  return issues;
}
const calendarDays = (v: InfoValues) => v.mode === 'days' && isIsoDay(v.from) && isIsoDay(v.to) && v.to >= v.from ? Math.round((Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`)) / 86400000) + 1 : 0;
function leaveKindText(draft: LeaveDraft) {
  const period = describeLeavePeriod(draft.startsAtUtc, draft.endsAtUtc);
  return period ? leaveKindLabel(period) : '—';
}

function DraftStepper({ step, done, reachable, onSelect }: { step: DraftStep; done: (s: DraftStep) => boolean; reachable: (s: DraftStep) => boolean; onSelect: (s: DraftStep) => void }) {
  return <nav aria-label="Các bước soạn đơn"><ol className="grid grid-cols-3 gap-2">{draftSteps.map(([value, label]) => {
    const current = value === step, complete = !current && done(value);
    return <li key={value} className="min-w-0">
      <button type="button" aria-current={current ? 'step' : undefined} disabled={!current && !reachable(value)} onClick={() => onSelect(value)}
        className={`flex w-full min-w-0 items-center gap-2 rounded-lg border-b-2 px-1 pb-2 pt-1 text-left text-sm transition-colors disabled:cursor-not-allowed ${current ? 'border-red-700 font-semibold text-red-800' : complete ? 'border-emerald-600 text-emerald-800 hover:bg-emerald-50/60' : 'border-slate-200 text-slate-500 enabled:hover:bg-slate-50'}`}>
        <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${current ? 'bg-red-700 text-white' : complete ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{complete ? <Check size={14} weight="bold" /> : value}</span>
        <span className="min-w-0 truncate"><span className="sr-only">Bước {value}: </span>{label}{complete && <span className="sr-only"> (đã xong)</span>}</span>
      </button>
    </li>;
  })}</ol></nav>;
}

/** Bước 1: form riêng, gắn vào nút "Lưu và tiếp tục" ở footer qua `formId`. Chỉ gọi API khi có thay đổi. */
function DraftInfoStep({ formId, draft, disabled, onDirtyChange, onBlocked, onSave, quotaFailure, onQuotaReload }: { formId: string; draft: LeaveDraft; disabled: boolean; onDirtyChange: (dirty: boolean) => void; onBlocked: (value: boolean) => void; onSave: (values: InfoValues, dirty: boolean) => void; onQuotaReload: () => void; quotaFailure?: { startsAt?: string; endsAt?: string; message: string } }) {
  const form = useForm<InfoValues>({ defaultValues: infoDefaults(draft) });
  const [issues, setIssues] = useState<InfoIssues>({});
  const values = { ...infoDefaults(draft), ...useWatch({ control: form.control }) } as InfoValues;
  const dirty = form.formState.isDirty;
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const days = calendarDays(values);
  const previewPeriod = isoPeriod(infoPeriod(values));
  const serverWarning = quotaFailure && quotaFailure.startsAt === previewPeriod.startsAt && quotaFailure.endsAt === previewPeriod.endsAt ? quotaFailure.message : undefined;
  const quota = useLeaveQuotaAssessment(previewPeriod, undefined, true);
  const blocked = dirty && Boolean(quota.warning || serverWarning);
  useEffect(() => { onBlocked(blocked); }, [blocked, onBlocked]);
  useEffect(() => () => onBlocked(false), [onBlocked]);
  const submit = form.handleSubmit(v => { const next = infoIssues(v); setIssues(next); if (!next.period && !next.reason && !(dirty && (quota.warning || serverWarning))) onSave(v, dirty); });
  return <form id={formId} onSubmit={e => void submit(e)} noValidate className="space-y-5"><fieldset disabled={disabled} className="space-y-5">
    <fieldset className="space-y-2"><legend className="mb-2 text-sm font-semibold text-slate-900">Cách tính thời gian nghỉ</legend>
      <div role="radiogroup" aria-label="Cách tính thời gian nghỉ" className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-100 p-1">{([['days', 'Trọn ngày'], ['hours', 'Theo giờ cụ thể']] as const).map(([value, label]) =>
        <label key={value} className="relative flex min-h-10 cursor-pointer items-center rounded-md px-3 text-sm font-medium text-slate-700 has-checked:bg-white has-checked:font-semibold has-checked:text-slate-950 has-checked:shadow-[0_1px_2px_rgba(15,23,42,.12)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-red-700">
          <input type="radio" value={value} {...form.register('mode')} className="absolute inset-0 size-full cursor-pointer opacity-0" />{label}
        </label>)}</div>
    </fieldset>
    {values.mode === 'days' ? <div className="grid gap-4 sm:grid-cols-2">
      <label className="staff-field">Từ ngày<DateField className={fieldClass} {...form.register('from')} aria-invalid={Boolean(issues.period)} /></label>
      <label className="staff-field">Đến ngày<DateField className={fieldClass} {...form.register('to')} aria-invalid={Boolean(issues.period)} /></label>
    </div> : <div className="grid gap-4 sm:grid-cols-2">
      <label className="staff-field">Bắt đầu nghỉ (giờ Việt Nam)<input type="datetime-local" step={60} lang="vi-VN" className={fieldClass} {...form.register('startsAt')} aria-invalid={Boolean(issues.period)} /></label>
      <label className="staff-field">Kết thúc nghỉ (giờ Việt Nam)<input type="datetime-local" step={60} lang="vi-VN" className={fieldClass} {...form.register('endsAt')} aria-invalid={Boolean(issues.period)} /></label>
    </div>}
    {issues.period && <p role="alert" className="text-sm text-red-800">{issues.period}</p>}
    <div role="status" className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm">{values.mode === 'days'
      ? days ? <><p className="font-semibold text-slate-900">Tổng thời gian: {days} ngày lịch ({calendarDate(values.from)} – {calendarDate(values.to)})</p><p className="text-xs text-slate-500">Nghỉ trọn các ngày đã chọn, theo giờ Việt Nam. Tính cả ngày bắt đầu và kết thúc, chưa loại trừ cuối tuần hoặc ngày lễ.</p></> : <p className="text-slate-600">Chọn ngày bắt đầu và ngày kết thúc nghỉ.</p>
      : <p className="text-slate-600">Thời gian theo giờ Việt Nam, định dạng 24 giờ.</p>}</div>
    {(values.mode === 'hours' || days > 0) && <LeaveQuotaPreview assessment={quota} serverWarning={serverWarning} onQuotaReload={onQuotaReload} showHours />}
    <label className="staff-field">Lý do nghỉ<textarea rows={3} maxLength={2000} className={fieldClass} {...form.register('reason')} aria-invalid={Boolean(issues.reason)} /><span className="justify-self-end text-xs font-normal tabular-nums text-slate-500">{values.reason.length}/2000 ký tự</span></label>
    {issues.reason && <p role="alert" className="text-sm text-red-800">{issues.reason}</p>}
  </fieldset></form>;
}

function DraftWorkspace({ id, capabilities, onClose, onSubmitted }: { id: string; capabilities: LeaveCapabilities; onClose: () => void; onSubmitted: (id: string) => void }) {
  const { user } = useStaffAccess();
  const client = useQueryClient();
  const formId = useId();
  const query = useStaffQuery(['leave-draft', id], signal => workScheduleApi.draft(id, signal));
  const [stepState, setStep] = useState<DraftStep>();
  const [editor, setEditor] = useState(false);
  const [infoDirty, setInfoDirty] = useState(false);
  const [infoReset, setInfoReset] = useState(0);
  const [infoChanged, setInfoChanged] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedRevision, setSavedRevision] = useState<string>();
  const [savedMetadataVersion, setSavedMetadataVersion] = useState<number>();
  const [editorDraft, setEditorDraft] = useState<LeaveDraft>();
  const operation = useStaffOperation(undefined, leaveFormError, false);
  const infoOp = useStaffOperation(undefined, leaveFormError);
  const [submitQuotaWarning, setSubmitQuotaWarning] = useState('');
  const [infoBlocked, setInfoBlocked] = useState(false);
  const [infoQuotaFailure, setInfoQuotaFailure] = useState<{ startsAt?: string; endsAt?: string; message: string }>();
  const guard = useUnsavedChanges(infoDirty, operation.busy || infoOp.busy || editor);
  const submitRequest = useRef<{ draft: LeaveDraft; key: string } | null>(null);
  const item = query.data;
  const submitQuota = useLeaveQuotaAssessment(item && !item.submittedLeaveId ? { startsAt: item.startsAtUtc, endsAt: item.endsAtUtc } : {}, undefined, true);
  const overdue = Boolean(item && Date.parse(item.endsAtUtc) <= Date.now());
  const submitBlocked = Boolean(submitQuota.warning || submitQuotaWarning || submitQuota.overlapsLeave || overdue);
  const update = (draft: LeaveDraft) => { client.setQueriesData({ queryKey: ['staffing', user?.id], predicate: q => q.queryKey.includes('leave-draft') && q.queryKey.includes(id) }, draft); };
  const replay = Boolean(submitRequest.current && operation.review);
  const busy = operation.busy || infoOp.busy;
  // Nộp được khi bản Word được lưu trong phiên này, đúng revision và metadataVersion hiện tại (BE: leave.revision_required).
  // DTO nháp không cho biết bản Word cũ ứng với metadataVersion nào nên không suy đoán từ dữ liệu cũ.
  const wordReady = Boolean(item && savedRevision && savedRevision === item.documentRevisionId && savedMetadataVersion === item.metadataVersion);
  const infoValid = Boolean(item) && !Object.keys(infoIssues(infoDefaults(item!))).length;
  const step: DraftStep = stepState ?? (infoValid ? 2 : 1);
  const done = (s: DraftStep) => s === 1 ? infoValid && !infoDirty : s === 2 ? wordReady && !infoDirty : false;
  const reachable = (s: DraftStep) => !busy && (s === 1 || (s === 2 ? infoValid && !infoDirty : wordReady && !infoDirty));
  const submit = () => {
    if (!item || (!replay && (!wordReady || submitBlocked))) return;
    submitRequest.current ??= { draft: item, key: crypto.randomUUID() };
    const sent = submitRequest.current;
    setSubmitQuotaWarning('');
    void operation.run(async () => {
      try { return await workScheduleApi.submit(sent.draft, sent.key); }
      catch (error) {
        // 400 (vượt hạn mức, ngày chưa có lịch…): BE chưa nộp. Bỏ lần gửi cũ để cán bộ sửa thông tin rồi nộp lại bằng khóa mới.
        if (axios.isAxiosError(error) && error.response?.status === 400) submitRequest.current = null;
        setSubmitQuotaWarning(leaveQuotaWarning(error));
        throw error;
      }
    }, receipt => { toast.success('Đã gửi yêu cầu nghỉ phép.'); onSubmitted(receipt.leaveId); }, true);
  };
  const reopen = async () => {
    const latest = await query.refetch();
    if (latest.data && !latest.isError) { operation.reset(); infoOp.reset(); setSubmitQuotaWarning(''); setInfoQuotaFailure(undefined); submitRequest.current = null; setSavedRevision(undefined); setInfoReset(value => value + 1); setSaveError(''); setStep(undefined); }
  };
  const saveInfo = (values: InfoValues, dirty: boolean) => {
    if (!item) return;
    if (!dirty) { setStep(2); return; }
    const period = infoPeriod(values);
    setInfoQuotaFailure(undefined);
    void infoOp.run(async () => {
      const latest = await workScheduleApi.draft(id);
      if (latest.version !== item.version || latest.submittedLeaveId) throw new Error('Nháp đã thay đổi. Bấm Tải lại trạng thái trước khi sửa.');
      try {
        return await workScheduleApi.editDraft(id, { startsAt: vietnamIso(period.startsAt), endsAt: vietnamIso(period.endsAt), reason: values.reason, expectedVersion: item.version });
      } catch (error) {
        const message = leaveQuotaWarning(error);
        if (message) setInfoQuotaFailure({ ...isoPeriod(period), message });
        throw error;
      }
    }, result => { update(result); setSubmitQuotaWarning(''); if (submitQuotaWarning) operation.reset(); setInfoChanged(true); setSavedRevision(undefined); setInfoDirty(false); setStep(2); });
  };
  const openEditor = () => { if (!item) return; setEditorDraft(item); setSaveError(''); setEditor(true); };
  const wordStatus = saveError ? { tone: 'danger' as const, text: 'Lỗi lưu tài liệu', note: saveError }
    : wordReady ? { tone: 'success' as const, text: 'Đã lưu', note: `Hệ thống đã xác nhận bản Word lúc ${item ? dateText(item.updatedAtUtc) : '—'}. Bạn chưa nộp đơn.` }
    : infoChanged ? { tone: 'warning' as const, text: 'Cần lưu lại Word', note: 'Thông tin nghỉ vừa thay đổi. Mở đơn Word, kiểm tra nội dung khớp thông tin mới rồi bấm Lưu và đóng.' }
    : { tone: 'neutral' as const, text: 'Chưa hoàn thành', note: 'Mở đơn Word, điền và kiểm tra nội dung rồi bấm Lưu và đóng. Nội dung đã lưu trước đó (nếu có) sẽ được mở lại.' };
  const documentCard = (compact = false) => item && <section aria-label="Tài liệu Word" className="flex flex-wrap items-start gap-4 rounded-xl border border-slate-200 bg-white p-4">
    <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700"><FileDoc size={24} /></span>
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-slate-900">Đơn xin nghỉ (Word)</h3><Badge variant={wordStatus.tone} className="text-xs">{wordStatus.text}</Badge></div>
      {!compact && <p className={`text-sm ${wordStatus.tone === 'danger' ? 'text-red-800' : 'text-slate-600'}`} role={wordStatus.tone === 'danger' ? 'alert' : undefined}>{wordStatus.note}</p>}
    </div>
    <Button variant={compact || wordReady ? 'outline' : 'primary'} disabled={busy || query.isFetching || infoDirty} onClick={openEditor}>{wordReady ? 'Mở lại đơn Word' : 'Mở trình soạn thảo Word'}</Button>
  </section>;

  const submitted = item?.submittedLeaveId;
  const footer = !item || query.isError ? undefined : submitted
    ? <Button onClick={() => onSubmitted(submitted)}>Xem đơn đã nộp</Button>
    : <>
      <p className="mr-auto self-center text-sm text-slate-500" aria-live="polite">Bước {step}/3</p>
      {step > 1 && <Button variant="ghost" className="border border-slate-200 hover:text-slate-900" disabled={busy} onClick={() => setStep((step - 1) as DraftStep)}>Quay lại</Button>}
      {step === 1 && <Button type="submit" form={formId} disabled={busy || query.isFetching || infoOp.review || infoBlocked}>{infoOp.busy ? 'Đang lưu…' : 'Lưu và tiếp tục'}</Button>}
      {step === 2 && <Button disabled={!wordReady || busy || infoDirty} onClick={() => setStep(3)}>Tiếp tục</Button>}
      {step === 3 && <Button disabled={infoDirty || busy || query.isFetching || (operation.review && !replay) || (!replay && (!wordReady || submitBlocked))} onClick={submit}>{operation.busy ? 'Đang nộp…' : replay ? 'Kiểm tra / gửi lại lần nộp trước' : 'Nộp cho quản lý'}</Button>}
    </>;

  return <Modal open title="Nháp đơn xin nghỉ" description="Hoàn thành thông tin để gửi đơn đến quản lý." footer={editor ? undefined : footer}
    className={editor ? wordDialogClass : 'sm:max-h-[90dvh] sm:max-w-[52rem]'} bodyClassName={editor ? undefined : 'pt-0'} onOpenChange={v => !v && guard.requestClose(onClose)}>
    {!editor && <>
      <QueryState query={query} describeError={leaveFormError} />
      {!query.isError && item && (submitted ? <div className="space-y-4 pt-6">
        <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900"><CheckCircle size={20} aria-hidden="true" />Đơn đã được nộp cho quản lý. Bạn không thể sửa đơn này.</p>
        <dl className="grid gap-3 rounded-xl border border-slate-200 p-4 text-sm sm:grid-cols-2"><div className="sm:col-span-2"><dt className="text-slate-500">Thời gian nghỉ</dt><dd className="font-semibold tabular-nums">{leavePeriodText(item.startsAtUtc, item.endsAtUtc)}</dd></div><div className="sm:col-span-2"><dt className="text-slate-500">Lý do</dt><dd className="whitespace-pre-wrap break-words">{item.reason}</dd></div></dl>
      </div> : <div className="space-y-5">
        <div className="sticky top-0 z-10 -mx-6 space-y-3 border-b border-slate-100 bg-white px-6 pb-3 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><Badge variant="neutral" className="text-xs">Đang soạn</Badge>
            <div className="flex flex-wrap items-center gap-1 text-xs text-slate-500"><span className="mr-1">Lưu lần cuối: {dateText(item.updatedAtUtc)}</span>
              <Button size="small" variant="ghost" className="min-h-9 px-2 text-xs" disabled={busy || query.isFetching} onClick={() => guard.requestClose(() => void reopen())}><ArrowClockwise size={14} aria-hidden="true" />Tải lại trạng thái</Button>
              <Button size="small" variant="ghost" className="min-h-9 px-2 text-xs text-red-800 hover:bg-red-50" disabled={busy || query.isFetching || infoDirty} onClick={() => setConfirm(true)}><Trash size={14} aria-hidden="true" />Xóa nháp</Button>
            </div></div>
          <DraftStepper step={step} done={done} reachable={reachable} onSelect={value => value !== step && setStep(value)} />
        </div>
        {step === 1 && <section aria-label="Bước 1: Thông tin nghỉ" className="space-y-4">
          <h3 className="text-base font-semibold text-slate-900">Thông tin nghỉ phép</h3>
          <DraftInfoStep key={`${item.metadataVersion}-${infoReset}`} formId={formId} draft={item} disabled={busy || infoOp.review || query.isFetching} onDirtyChange={setInfoDirty} onBlocked={setInfoBlocked} onSave={saveInfo} quotaFailure={infoQuotaFailure} onQuotaReload={() => { setInfoQuotaFailure(undefined); infoOp.reset(); }} />
          {!infoQuotaFailure && <OperationError compact operation={infoOp} />}
        </section>}
        {step === 2 && <section aria-label="Bước 2: Soạn đơn Word" className="space-y-4">
          <h3 className="text-base font-semibold text-slate-900">Soạn đơn Word</h3>
          <p className="text-sm text-slate-600">Mở trình soạn thảo, kiểm tra nội dung khớp thời gian nghỉ ({leavePeriodText(item.startsAtUtc, item.endsAtUtc)}) rồi bấm <strong>Lưu và đóng</strong>. Đơn chưa được gửi ở bước này.</p>
          {documentCard()}
        </section>}
        {step === 3 && <section aria-label="Bước 3: Kiểm tra và nộp" className="space-y-4">
          <h3 className="text-base font-semibold text-slate-900">Kiểm tra và nộp</h3>
          <section aria-label="Thông tin nghỉ" className="rounded-xl border border-slate-200 p-4">
            <div className="mb-3 flex items-center justify-between gap-2"><h4 className="font-semibold text-slate-900">Thông tin nghỉ</h4><Button size="small" variant="ghost" className="border border-slate-200 hover:text-slate-900" disabled={busy} onClick={() => setStep(1)}><PencilSimple size={14} aria-hidden="true" />Chỉnh sửa</Button></div>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-500">Cán bộ</dt><dd className="font-semibold text-slate-900">{user?.profile?.fullName?.trim() || user?.username || '—'}</dd></div>
              <div><dt className="text-slate-500">Hình thức nghỉ</dt><dd className="font-semibold text-slate-900">{leaveKindText(item)}</dd></div>
              <div className="sm:col-span-2"><dt className="text-slate-500">Thời gian nghỉ</dt><dd className="font-semibold tabular-nums text-slate-900">{leavePeriodText(item.startsAtUtc, item.endsAtUtc)}</dd></div>
              <div className="sm:col-span-2"><dt className="text-slate-500">Lý do nghỉ</dt><dd className="whitespace-pre-wrap break-words text-slate-900">{item.reason}</dd></div>
            </dl>
          </section>
          {documentCard(true)}
          {overdue ? <p role="alert" className="text-sm text-red-800">Đã quá hạn gửi đơn nghỉ phép.</p>
            : <LeaveQuotaPreview assessment={submitQuota} serverWarning={submitQuotaWarning} onQuotaReload={() => { setSubmitQuotaWarning(''); operation.reset(); }} showHours />}
          {!overdue && submitQuota.overlapsLeave && !submitQuota.warning && !submitQuotaWarning && <p role="alert" className="text-sm text-red-800">Khoảng nghỉ trùng với đơn đã gửi.</p>}
          {!submitQuotaWarning && <OperationError compact operation={operation} />}
        </section>}
        {step !== 3 && !submitQuotaWarning && operation.error && <OperationError compact operation={operation} />}
      </div>)}
    </>}
    {editor && editorDraft && <Suspense fallback={<p role="status">Đang mở trình soạn Word…</p>}><DocxEditor sourceKey={`leave-${id}`} title="Đơn xin nghỉ" author={user?.username || 'Cán bộ'} subtitle="Bấm Lưu và đóng khi soạn xong, sau đó kiểm tra và nộp đơn ở bước 3" saveLabel="Lưu nháp Word" savedLabel="Đã lưu nháp, chưa nộp" saveAndCloseLabel="Lưu và đóng" errorMessage={leaveFormError}
      referenceData={[{ label: 'Thời gian nghỉ', value: leavePeriodText(editorDraft.startsAtUtc, editorDraft.endsAtUtc) }, { label: 'Lý do ngắn', value: editorDraft.reason }]}
      load={async signal => { const latest = await workScheduleApi.draft(id, signal); if (latest.version !== editorDraft.version || latest.submittedLeaveId) throw new Error('Nháp đã thay đổi. Quay lại và tải lại trạng thái trước khi soạn.'); return workScheduleApi.draftDocx(id, signal); }}
      onSave={async file => {
        try { const result = await workScheduleApi.saveDocx(editorDraft, file, capabilities.maxDocxBytes); update(result); setEditorDraft(result); setSavedRevision(result.documentRevisionId ?? undefined); setSavedMetadataVersion(result.metadataVersion); setInfoChanged(false); setSaveError(''); toast.success('Đã lưu nháp Word.'); }
        catch (error) { setSavedRevision(undefined); setSaveError(leaveFormError(error)); throw error; }
      }} onClose={() => { setEditor(false); void query.refetch(); }} /></Suspense>}
    {guard.confirmation}
    {confirm && item && <Modal open title="Xóa nháp đơn nghỉ?" onOpenChange={v => !v && !operation.busy && setConfirm(false)} footer={<><Button variant="outline" disabled={operation.busy} onClick={() => setConfirm(false)}>Quay lại</Button><Button className="bg-red-800 hover:bg-red-900" disabled={operation.busy} onClick={() => void operation.run(() => workScheduleApi.deleteDraft(id, item.version), () => { toast.success('Đã xóa nháp Word.'); onClose(); })}>{operation.busy ? 'Đang xử lý…' : 'Xóa nháp'}</Button></>}><p>Nháp chưa nộp và nội dung Word riêng sẽ không còn trong danh sách. Thao tác này không ảnh hưởng đơn đã nộp.</p><OperationError compact operation={operation} /></Modal>}
  </Modal>;
}

export function LeaveDraftsView({ capabilities, createOpen, createAction, switcher, templateAction, onCreateClose, onSubmitted, onShiftLeaveSent }: {
  capabilities: LeaveCapabilities;
  switcher?: ReactNode;
  createOpen: boolean;
  createAction: ReactNode;
  templateAction: ReactNode;
  onCreateClose: () => void;
  onSubmitted: (id: string) => void;
  /** Đã gửi yêu cầu nghỉ theo ca: chuyển sang danh sách yêu cầu nghỉ theo ca để theo dõi. */
  onShiftLeaveSent: () => void;
}) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string>();
  const query = useStaffQuery(['leave-drafts', page], signal => workScheduleApi.drafts(page, signal));
  return <div className="min-w-0 space-y-4">
    <PersonalLeaveListToolbar title="Đơn đang soạn" switcher={switcher} templateAction={templateAction} fetching={query.isFetching} onRefresh={() => void query.refetch()} />
    <QueryState query={query} describeError={leaveFormError} />
    {query.isSuccess && (query.data.items.length > 0
      ? <PersonalLeaveTable kind="drafts" items={query.data.items} onSelect={setSelected} />
      : !query.isFetching && <EmptyState icon={FileText} title="Chưa có đơn đang soạn"
        description="Tạo đơn nghỉ phép mới để lựa chọn thời gian nghỉ và gửi yêu cầu đến quản lý." action={createAction} />)}
    {query.data && (page > 1 || query.data.total > query.data.pageSize) && <Pager page={page} total={query.data.total} setPage={setPage} pageSize={query.data.pageSize} />}
    {createOpen && <CreateLeave capabilities={capabilities} onClose={onCreateClose} onCreated={id => { onCreateClose(); setSelected(id); }} onSubmitted={id => { onCreateClose(); onSubmitted(id); }} onShiftLeaveSent={() => { onCreateClose(); onShiftLeaveSent(); }} />}
    {selected && <DraftWorkspace key={selected} id={selected} capabilities={capabilities} onClose={() => setSelected(undefined)} onSubmitted={id => { setSelected(undefined); onSubmitted(id); }} />}
  </div>;
}
