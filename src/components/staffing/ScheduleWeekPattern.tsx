import { useEffect, useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, Modal } from '@/components/ui';
import { workScheduleApi, type WeekEntry } from '@/lib/api/workSchedules';
import { DEFAULT_SHIFTS } from '@/lib/defaultStaffSchedule';
import { MAX_DAILY_MINUTES, clockMinutes } from '@/lib/scheduleHours';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { OperationError, QueryState, fieldClass, useStaffDirectory, useStaffOperation, useStaffQuery } from './shared';
import { OfficerSelect, officerOption } from './OfficerSelect';

/** Chỉ số các dòng thứ 3 trở đi của cùng cán bộ + cùng thứ trong tuần. */
function overLimit(entries: readonly { officerId: string; day: number }[]) {
  const seen = new Map<string, number>();
  return entries.flatMap((e, i) => { if (!e.officerId) return []; const key = `${e.officerId.toLowerCase()}:${e.day}`; const count = (seen.get(key) ?? 0) + 1; seen.set(key, count); return count > 2 ? [i] : []; });
}
/** Chỉ số các dòng làm cán bộ vượt 8 giờ trong cùng một thứ (giờ kết thúc nhỏ hơn giờ bắt đầu là ca qua đêm, tính cả vào ngày bắt đầu như BE). */
function overHours(entries: readonly { officerId: string; day: number; start: string; end: string }[]) {
  const totals = new Map<string, number>();
  return entries.flatMap((e, i) => {
    if (!e.officerId) return [];
    const start = e.start.slice(0, 5), end = e.end.slice(0, 5), key = `${e.officerId.toLowerCase()}:${e.day}`;
    const total = (totals.get(key) ?? 0) + clockMinutes(start, end, end < start);
    totals.set(key, total);
    return total > MAX_DAILY_MINUTES ? [i] : [];
  });
}
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/);
const schema = z.object({ entries: z.array(z.object({ day: z.number().int().min(0).max(6), start: time, end: time, officerId: z.guid() })).max(200) }).superRefine((v, ctx) => {
  v.entries.forEach((r, i) => { if (r.start.padEnd(8, ':00') === r.end.padEnd(8, ':00')) ctx.addIssue({ code: 'custom', path: ['entries', i, 'end'], message: 'Giờ bắt đầu và kết thúc phải khác nhau.' }); });
  // HOLIDAY-QUOTA-1211: tối đa 2 ca/ngày/cán bộ (BE 400 schedule.daily_shift_limit_exceeded).
  overLimit(v.entries).forEach(i => ctx.addIssue({ code: 'custom', path: ['entries', i, 'day'], message: 'Cán bộ đã có 2 ca trong ngày này.' }));
  overHours(v.entries).forEach(i => ctx.addIssue({ code: 'custom', path: ['entries', i, 'end'], message: 'Vượt quá 8 giờ/ngày.' }));
});
const days = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export function ScheduleWeekPattern({ onClose }: { onClose: () => void }) {
  const query = useStaffQuery(['week-pattern'], signal => workScheduleApi.week(signal));
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false);
  const guard = useUnsavedChanges(dirty, busy);
  return <Modal open title="Giờ làm lặp lại hằng tuần" description="Dùng khi nhiều tuần có cùng giờ làm. Lưu thiết lập ở đây chưa thay đổi lịch của cán bộ." className="sm:max-w-4xl" onOpenChange={v => !v && guard.requestClose(onClose)}><QueryState query={query} />{query.data && <Fields entries={query.data.entries} version={query.data.version} onClose={onClose} onDirty={setDirty} onBusy={setBusy} />}{guard.confirmation}</Modal>;
}
function Fields({ entries, version, onClose, onDirty, onBusy }: { entries: WeekEntry[]; version: number; onClose: () => void; onDirty: (dirty: boolean) => void; onBusy: (busy: boolean) => void }) {
  const [baseVersion] = useState(version);
  const directory = useStaffDirectory(true), operation = useStaffOperation();
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { entries } });
  const array = useFieldArray({ control: form.control, name: 'entries' });
  const watched = useWatch({ control: form.control, name: 'entries' }) ?? [];
  const over = new Set(overLimit(watched)), tooLong = new Set(overHours(watched));
  const officers = (directory.data ?? []).filter(o => o.isActive && o.roles.includes('FRONT_DESK_OFFICER') && !o.roles.includes('MANAGER')).map(officerOption);
  const officerName = (id: string) => { const o = directory.data?.find(p => p.id.toLowerCase() === id.toLowerCase()); return o?.fullName || o?.username || 'Cán bộ'; };
  const overSummary = [...new Set([...over].map(i => `${officerName(watched[i].officerId)} – ${days[watched[i].day] ?? ''}`))];
  useEffect(() => onDirty(form.formState.isDirty), [form.formState.isDirty, onDirty]);
  useEffect(() => onBusy(operation.busy), [operation.busy, onBusy]);
  const submit = form.handleSubmit(async v => { await operation.run(() => workScheduleApi.saveWeek(baseVersion, v.entries.map(e => ({ ...e, start: e.start.length === 5 ? e.start + ':00' : e.start, end: e.end.length === 5 ? e.end + ':00' : e.end }))), onClose); });
  return <form onSubmit={e => void submit(e)} noValidate className="space-y-4"><QueryState query={directory} /><fieldset disabled={operation.busy || operation.review} className="space-y-3">{array.fields.map((row, i) => <div key={row.id} className="staff-editor-row"><Controller control={form.control} name={`entries.${i}.officerId`} render={({ field, fieldState }) => <OfficerSelect label="Cán bộ" officers={officers} value={field.value} onChange={field.onChange} onBlur={field.onBlur} invalid={fieldState.invalid} disabled={directory.isPending || directory.isError} />} /><label className="staff-field">Ngày<select className={fieldClass} aria-invalid={over.has(i)} {...form.register(`entries.${i}.day`, { valueAsNumber: true })}>{days.map((d, value) => <option key={d} value={value}>{d}</option>)}</select>{over.has(i) && <span role="alert" className="text-xs font-medium text-red-700">Vượt 2 ca/ngày của cán bộ này.</span>}</label><label className="staff-field">Từ giờ<input type="time" step="1" className={fieldClass} {...form.register(`entries.${i}.start`)} /></label><label className="staff-field">Đến giờ<input type="time" step="1" className={fieldClass} aria-invalid={tooLong.has(i)} {...form.register(`entries.${i}.end`)} />{tooLong.has(i) && <span role="alert" className="text-xs font-medium text-red-700">Vượt quá 8 giờ/ngày.</span>}</label><Button type="button" variant="outline" aria-label={`Xóa dòng ${i + 1}`} onClick={() => array.remove(i)}>Xóa</Button></div>)}<Button type="button" variant="outline" disabled={array.fields.length >= 200} onClick={() => array.append({ day: 1, start: DEFAULT_SHIFTS[0].start + ':00', end: DEFAULT_SHIFTS[0].end + ':00', officerId: '' })}><Plus size={16} weight="bold" aria-hidden="true" />Thêm giờ làm</Button></fieldset>{overSummary.length > 0 && <p role="alert" className="text-sm text-red-800">Mỗi cán bộ chỉ được tối đa 2 ca mỗi ngày. Bỏ bớt dòng của: {overSummary.slice(0, 5).join('; ')}{overSummary.length > 5 ? ` và ${overSummary.length - 5} trường hợp khác` : ''}.</p>}{form.formState.errors.entries && !overSummary.length && !tooLong.size && <p role="alert" className="text-sm text-red-800">Kiểm tra cán bộ, ngày và giờ; tối đa 200 dòng, giờ đầu/cuối phải khác nhau, tối đa 2 ca/ngày cho mỗi cán bộ.</p>}<OperationError operation={operation} /><Button type="submit" disabled={operation.busy || operation.review || directory.isError || directory.isPending}>Lưu thiết lập</Button></form>;
}
