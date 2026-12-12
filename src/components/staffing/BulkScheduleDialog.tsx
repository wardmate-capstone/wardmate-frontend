import { useMemo, useState } from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { Badge, Button, ErrorAlert, Modal, formSelectClass } from '@/components/ui';
import { workScheduleApi, type ScheduleSlot } from '@/lib/api/workSchedules';
import { staffingError } from '@/lib/api/staffingError';
import { DEFAULT_SHIFTS, DEFAULT_WORKDAYS_LABEL, defaultStaffSchedule } from '@/lib/defaultStaffSchedule';
import { scheduleDay } from '@/lib/scheduleCalendar';
import { OperationError, useStaffOperation, useStaffQuery } from './shared';
import { loadMonthData } from './scheduleMonthData';

type Officer = { id: string; label: string };
export type BulkScheduleResult = { month: string; officers: number; shifts: number; firstOfficerId?: string };

const monthLabel = (value: string) => `${Number(value.slice(5, 7))}/${value.slice(0, 4)}`;

/**
 * Xếp lịch hàng loạt (2026-12-12, theo yêu cầu chủ dự án; khôi phục chức năng đã gỡ ở FE-SCHEDULE-REMOVE-BULK-DEFAULT-1207).
 * Đọc lịch tháng một lần khi đổi tháng; tick/bỏ tick cán bộ thì bảng dự kiến tự tính lại ngay (không còn nút "Xem trước").
 * Lưu bằng PUT /schedules/{month}/draft (NHÁP, không tự công bố). Chỉ điền ngày trống, không ghi đè ca đã có;
 * tuân thủ 2 ca/ngày, ≥ 8 giờ/ngày có ca, ≤ 48 giờ/tuần, ≤ 500 ca/tháng (BE kiểm tra lại).
 */
export function BulkScheduleDialog({ initialMonth, months, officers, name, onClose, onSaved }: {
  initialMonth: string; months: string[]; officers: Officer[]; name: (id: string) => string;
  onClose: () => void; onSaved: (result: BulkScheduleResult) => void;
}) {
  const operation = useStaffOperation(name);
  const [month, setMonth] = useState(months.includes(initialMonth) ? initialMonth : months[0]);
  const [selected, setSelected] = useState(() => new Set(officers.map(o => o.id)));
  const target = `${month}-01`;
  const monthQuery = useStaffQuery(['bulk-schedule', target], signal => loadMonthData(target, signal));
  const data = monthQuery.data;

  // Tính lại ngay mỗi khi đổi tháng hoặc tick cán bộ; lỗi quy tắc (bản nháp cũ, vượt 500 ca) hiện thay cho bảng.
  const plan = useMemo(() => {
    if (!data) return null;
    // Bản nháp dựa trên lịch chính thức cũ: không tự ghi đè thay đổi của người khác.
    if (data.draft && data.draft.baseFingerprint !== data.baseFingerprint) return { error: 'Bản đang soạn của tháng này dựa trên lịch chính thức cũ. Mở lịch của một cán bộ, chọn "Bắt đầu lại từ lịch chính thức" rồi xếp lịch hàng loạt lại.' };
    const current = data.draft ? data.draft.slots : data.slots;
    const officerIds = officers.map(o => o.id).filter(id => selected.has(id));
    try {
      const generated: ScheduleSlot[] = officerIds.length ? defaultStaffSchedule(target, officerIds, current, data.leaves, data.closures, { carry: data.carry }) : [];
      const summary = officerIds.map(id => {
        const rows = generated.filter(s => s.officerId === id);
        return { id, days: new Set(rows.map(s => scheduleDay(s.startsAt))).size, shifts: rows.length };
      });
      return { current, generated, summary, expectedVersion: data.draft?.version ?? 0 };
    } catch (e) { return { error: staffingError(e, name) }; }
  }, [data, officers, selected, target, name]);
  const preview = plan && !('error' in plan) ? plan : null;
  const filled = preview?.summary.filter(row => row.shifts > 0) ?? [];
  const reason = `Xếp lịch hàng loạt tháng ${monthLabel(month)} cho ${filled.length} cán bộ`;

  const toggle = (id: string) => { operation.reset(); setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); };
  const allSelected = officers.length > 0 && selected.size === officers.length;

  const save = async () => { if (!preview || !data) return; await operation.run(async () => {
    const latest = await workScheduleApi.month(target);
    if (latest.baseFingerprint !== data.baseFingerprint || (latest.draft?.version ?? 0) !== preview.expectedVersion) {
      void monthQuery.refetch();
      throw new Error('Lịch tháng vừa được người khác thay đổi. Bảng dự kiến đã được tính lại trên dữ liệu mới, vui lòng kiểm tra rồi lưu lại.');
    }
    return workScheduleApi.saveMonth(target, { expectedVersion: preview.expectedVersion, baseFingerprint: data.baseFingerprint, slots: [...preview.current, ...preview.generated], reason });
  }, () => onSaved({ month: target, officers: filled.length, shifts: preview.generated.length, firstOfficerId: filled[0]?.id }), true); };
  const busy = operation.busy;
  const checkbox = 'size-4 shrink-0 accent-red-700';

  return <Modal open title="Xếp lịch hàng loạt" description="Tự động xếp ca làm việc cho các cán bộ được chọn."
    className="sm:max-h-[88dvh] sm:max-w-[680px]" headerClassName="px-5 py-4 pr-16 sm:px-6" bodyClassName="space-y-4 p-5 sm:px-6" footerClassName="gap-2 px-5 py-3 sm:px-6"
    onOpenChange={v => { if (!v && !busy) onClose(); }}
    footer={<>
      <Button variant="outline" size="small" disabled={busy} onClick={onClose}>Đóng</Button>
      <Button size="small" loading={busy} disabled={busy || !preview || !preview.generated.length} onClick={() => void save()}>Lưu bản nháp</Button>
    </>}>
    <div className="flex flex-wrap gap-1.5" aria-label="Khung giờ mặc định">
      <Badge className="px-2.5 py-0.5 text-xs font-medium">{DEFAULT_WORKDAYS_LABEL}</Badge>
      {DEFAULT_SHIFTS.map(s => <Badge key={s.key} variant="info" className="px-2.5 py-0.5 text-xs font-medium">{s.label}: {s.start}–{s.end}</Badge>)}
    </div>
    <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800 sm:max-w-60">Tháng xếp lịch
      <select className={formSelectClass} value={month} disabled={busy} onChange={e => { operation.reset(); setMonth(e.target.value); }}>
        {months.map(m => <option key={m} value={m}>Tháng {monthLabel(m)}</option>)}
      </select>
    </label>
    <div role="group" aria-labelledby="bulk-officers-title" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id="bulk-officers-title" className="text-sm font-semibold text-slate-800">Cán bộ áp dụng ({selected.size}/{officers.length})</span>
        {officers.length > 0 && <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className={checkbox} checked={allSelected} disabled={busy} onChange={() => { operation.reset(); setSelected(allSelected ? new Set() : new Set(officers.map(o => o.id))); }} />Chọn tất cả</label>}
      </div>
      {officers.length ? <div className="grid max-h-40 grid-cols-1 gap-x-3 overflow-y-auto rounded-lg bg-slate-50 p-1.5 sm:grid-cols-2">
        {officers.map(o => <label key={o.id} title={o.label} className="flex min-h-9 min-w-0 items-center gap-2 rounded-md px-2 text-sm text-slate-800 hover:bg-white"><input type="checkbox" className={checkbox} checked={selected.has(o.id)} disabled={busy} onChange={() => toggle(o.id)} /><span className="truncate">{o.label}</span></label>)}
      </div> : <p className="staff-note">Phường chưa có cán bộ Một cửa đang hoạt động để xếp lịch.</p>}
    </div>
    {monthQuery.isPending ? <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><ArrowsClockwise size={18} className="motion-safe:animate-spin" aria-hidden="true" />Đang đọc lịch tháng {monthLabel(month)}…</p>
      : monthQuery.isError ? <ErrorAlert onRetry={() => void monthQuery.refetch()}>{staffingError(monthQuery.error, name)}</ErrorAlert>
      : plan && 'error' in plan ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{plan.error}</p>
      : preview && preview.summary.length > 0 && <section aria-labelledby="bulk-preview-title" className="space-y-2">
        <p id="bulk-preview-title" aria-live="polite" className="text-sm font-semibold text-slate-900">{preview.generated.length ? `${filled.length} cán bộ · ${preview.generated.length} ca làm việc` : 'Không có ngày trống phù hợp để điền thêm ca.'}<span className="font-normal text-slate-500"> · Tháng {monthLabel(month)}</span></p>
        <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <caption className="sr-only">Số ca dự kiến thêm theo cán bộ</caption>
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr><th scope="col" className="px-3 py-1.5 text-left font-semibold">Cán bộ</th><th scope="col" className="w-24 px-3 py-1.5 text-right font-semibold">Số ngày</th><th scope="col" className="w-24 px-3 py-1.5 text-right font-semibold">Số ca</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{preview.summary.map(row => <tr key={row.id} className={row.shifts ? '' : 'text-slate-500'}>
              <td className="px-3 py-1.5">{name(row.id)}{!row.shifts && <span className="block text-xs">Không thêm: đã có lịch hoặc nghỉ</span>}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{row.days}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{row.shifts}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>}
    <OperationError operation={operation} />
  </Modal>;
}
