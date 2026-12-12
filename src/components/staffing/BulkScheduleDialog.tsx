import { useMemo, useState } from 'react';
import { Badge, Button, Modal, formSelectClass } from '@/components/ui';
import { workScheduleApi, type ScheduleSlot } from '@/lib/api/workSchedules';
import { DEFAULT_SHIFTS, DEFAULT_WORKDAYS_LABEL, defaultStaffSchedule } from '@/lib/defaultStaffSchedule';
import { scheduleDay } from '@/lib/scheduleCalendar';
import { OperationError, useStaffOperation } from './shared';
import { loadMonthData, type MonthData } from './scheduleMonthData';

type Officer = { id: string; label: string };
type Preview = { month: string; data: MonthData; current: ScheduleSlot[]; generated: ScheduleSlot[]; expectedVersion: number; officerIds: string[] };
export type BulkScheduleResult = { month: string; officers: number; shifts: number; firstOfficerId?: string };

const monthLabel = (value: string) => `${Number(value.slice(5, 7))}/${value.slice(0, 4)}`;

/**
 * Xếp lịch hàng loạt (2026-12-12, theo yêu cầu chủ dự án; khôi phục chức năng đã gỡ ở FE-SCHEDULE-REMOVE-BULK-DEFAULT-1207).
 * Dùng lại API lịch tháng hiện có: GET /schedules/{month} để đọc, PUT /schedules/{month}/draft để lưu NHÁP.
 * Không tự công bố: Lãnh đạo kiểm tra rồi dùng "Xác nhận công bố lịch" như cũ. Chỉ điền ngày trống,
 * không ghi đè ca đã có; tuân thủ 2 ca/ngày, ≥ 8 giờ/ngày có ca, ≤ 48 giờ/tuần, ≤ 500 ca/tháng (BE kiểm tra lại).
 */
export function BulkScheduleDialog({ initialMonth, months, officers, name, onClose, onSaved }: {
  initialMonth: string; months: string[]; officers: Officer[]; name: (id: string) => string;
  onClose: () => void; onSaved: (result: BulkScheduleResult) => void;
}) {
  const operation = useStaffOperation(name);
  const [month, setMonth] = useState(months.includes(initialMonth) ? initialMonth : months[0]);
  const [selected, setSelected] = useState(() => new Set(officers.map(o => o.id)));
  const [preview, setPreview] = useState<Preview | null>(null);
  // Chỉ để hiện vòng quay đúng nút đang chạy; khóa thao tác vẫn theo operation.busy như cũ.
  const [action, setAction] = useState<'preview' | 'save' | null>(null);
  const reset = () => { setPreview(null); operation.reset(); };
  const toggle = (id: string) => { reset(); setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); };
  const allSelected = officers.length > 0 && selected.size === officers.length;
  const summary = useMemo(() => preview ? preview.officerIds.map(id => {
    const rows = preview.generated.filter(s => s.officerId === id);
    return { id, days: new Set(rows.map(s => scheduleDay(s.startsAt))).size, shifts: rows.length };
  }) : [], [preview]);
  const filled = summary.filter(row => row.shifts > 0);
  const reason = `Xếp lịch hàng loạt tháng ${monthLabel(month)} cho ${filled.length} cán bộ`;

  const calculate = async () => { reset(); setAction('preview'); await operation.run(async () => {
    const target = `${month}-01`;
    const data = await loadMonthData(target);
    // Bản nháp dựa trên lịch chính thức cũ: không tự ghi đè thay đổi của người khác.
    if (data.draft && data.draft.baseFingerprint !== data.baseFingerprint) throw new Error('Bản đang soạn của tháng này dựa trên lịch chính thức cũ. Mở lịch của một cán bộ, chọn "Bắt đầu lại từ lịch chính thức" rồi xếp lịch hàng loạt lại.');
    const current = data.draft ? data.draft.slots : data.slots;
    const officerIds = officers.map(o => o.id).filter(id => selected.has(id));
    const generated = defaultStaffSchedule(target, officerIds, current, data.leaves, data.closures, { carry: data.carry });
    return { month: target, data, current, generated, expectedVersion: data.draft?.version ?? 0, officerIds };
  }, setPreview, true, true); setAction(null); };

  const save = async () => { if (!preview) return; setAction('save'); await operation.run(async () => {
    const latest = await workScheduleApi.month(preview.month);
    if (latest.baseFingerprint !== preview.data.baseFingerprint || (latest.draft?.version ?? 0) !== preview.expectedVersion) throw new Error('Lịch tháng vừa được người khác thay đổi. Bấm "Xem trước" lại để tính trên dữ liệu mới.');
    return workScheduleApi.saveMonth(preview.month, { expectedVersion: preview.expectedVersion, baseFingerprint: preview.data.baseFingerprint, slots: [...preview.current, ...preview.generated], reason });
  }, () => onSaved({ month: preview.month, officers: filled.length, shifts: preview.generated.length, firstOfficerId: filled[0]?.id })); setAction(null); };
  const busy = operation.busy;
  const checkbox = 'size-4 shrink-0 accent-red-700';

  return <Modal open title="Xếp lịch hàng loạt" description="Tự động xếp ca làm việc cho các cán bộ được chọn."
    className="sm:max-h-[88dvh] sm:max-w-[680px]" headerClassName="px-5 py-4 pr-16 sm:px-6" bodyClassName="space-y-4 p-5 sm:px-6" footerClassName="gap-2 px-5 py-3 sm:px-6"
    onOpenChange={v => { if (!v && !busy) onClose(); }}
    footer={<>
      <Button variant="outline" size="small" disabled={busy} onClick={onClose}>Đóng</Button>
      <Button size="small" loading={action === 'save'} disabled={busy || operation.review || !preview || !preview.generated.length} onClick={() => void save()}>Lưu bản nháp</Button>
    </>}>
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" aria-label="Khung giờ mặc định">
        <Badge className="px-2.5 py-0.5 text-xs font-medium">{DEFAULT_WORKDAYS_LABEL}</Badge>
        {DEFAULT_SHIFTS.map(s => <Badge key={s.key} variant="info" className="px-2.5 py-0.5 text-xs font-medium">{s.label}: {s.start}–{s.end}</Badge>)}
      </div>
      <details className="group text-sm text-slate-600">
        <summary className="w-fit cursor-pointer rounded text-xs font-semibold text-slate-700 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800">Quy tắc xếp lịch</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed">
          <li>Chỉ điền ngày còn trống; giữ nguyên ca đã có, không ghi đè.</li>
          <li>Bỏ qua Thứ Bảy, Chủ nhật, ngày nghỉ/lễ và ngày có nghỉ phép đã duyệt.</li>
          <li>Không xếp ca đã qua; không để tuần làm việc vượt 48 giờ.</li>
          <li>Kết quả lưu thành bản nháp, chưa công bố cho cán bộ.</li>
        </ul>
      </details>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-semibold text-slate-800 sm:max-w-60">Tháng xếp lịch
        <select className={formSelectClass} value={month} disabled={busy} onChange={e => { reset(); setMonth(e.target.value); }}>
          {months.map(m => <option key={m} value={m}>Tháng {monthLabel(m)}</option>)}
        </select>
      </label>
      <Button variant="outline" loading={action === 'preview'} disabled={busy || !selected.size} onClick={() => void calculate()}>Xem trước</Button>
    </div>
    <div role="group" aria-labelledby="bulk-officers-title" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id="bulk-officers-title" className="text-sm font-semibold text-slate-800">Cán bộ áp dụng ({selected.size}/{officers.length})</span>
        {officers.length > 0 && <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className={checkbox} checked={allSelected} disabled={busy} onChange={() => { reset(); setSelected(allSelected ? new Set() : new Set(officers.map(o => o.id))); }} />Chọn tất cả</label>}
      </div>
      {officers.length ? <div className="grid max-h-40 grid-cols-1 gap-x-3 overflow-y-auto rounded-lg bg-slate-50 p-1.5 sm:grid-cols-2">
        {officers.map(o => <label key={o.id} title={o.label} className="flex min-h-9 min-w-0 items-center gap-2 rounded-md px-2 text-sm text-slate-800 hover:bg-white"><input type="checkbox" className={checkbox} checked={selected.has(o.id)} disabled={busy} onChange={() => toggle(o.id)} /><span className="truncate">{o.label}</span></label>)}
      </div> : <p className="staff-note">Phường chưa có cán bộ Một cửa đang hoạt động để xếp lịch.</p>}
    </div>
    {preview && <section aria-labelledby="bulk-preview-title" className="space-y-2">
      <p id="bulk-preview-title" className="text-sm font-semibold text-slate-900">{preview.generated.length ? `${filled.length} cán bộ · ${preview.generated.length} ca làm việc` : 'Không có ngày trống phù hợp để điền thêm ca.'}<span className="font-normal text-slate-500"> · Tháng {monthLabel(preview.month)}</span></p>
      <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <caption className="sr-only">Số ca dự kiến thêm theo cán bộ</caption>
          <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr><th scope="col" className="px-3 py-1.5 text-left font-semibold">Cán bộ</th><th scope="col" className="w-24 px-3 py-1.5 text-right font-semibold">Số ngày</th><th scope="col" className="w-24 px-3 py-1.5 text-right font-semibold">Số ca</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{summary.map(row => <tr key={row.id} className={row.shifts ? '' : 'text-slate-500'}>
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
