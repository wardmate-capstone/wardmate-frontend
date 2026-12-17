import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowsClockwise, PencilSimple } from '@phosphor-icons/react';
import { Badge, Button, ErrorAlert, Input, LIST_SEARCH_THRESHOLD, Modal, formSelectClass } from '@/components/ui';
import { workScheduleApi, type BulkScheduleInput } from '@/lib/api/workSchedules';
import { staffingErrorCode } from '@/lib/api/staffingError';
import { DEFAULT_SHIFTS } from '@/lib/defaultStaffSchedule';
import { clockMinutes, formatMinutes, MAX_DAILY_MINUTES } from '@/lib/scheduleHours';
import { fieldClass, searchStaffName, useStaffAccess } from './shared';

type Officer = { id: string; label: string; username?: string };
type WorkingHours = Pick<BulkScheduleInput, 'daysOfWeek' | 'shifts'>;
export type BulkScheduleResult = { month: string; officers: number; shifts: number; firstOfficerId?: string };

const weekdays = [
  { id: 1, short: 'T2', label: 'Thứ Hai' }, { id: 2, short: 'T3', label: 'Thứ Ba' },
  { id: 3, short: 'T4', label: 'Thứ Tư' }, { id: 4, short: 'T5', label: 'Thứ Năm' },
  { id: 5, short: 'T6', label: 'Thứ Sáu' }, { id: 6, short: 'T7', label: 'Thứ Bảy' },
  { id: 0, short: 'CN', label: 'Chủ nhật' },
];
const defaultHours = (): WorkingHours => ({
  daysOfWeek: [1, 2, 3, 4, 5],
  shifts: [{ start: DEFAULT_SHIFTS[0].start, end: DEFAULT_SHIFTS[0].end }, { start: DEFAULT_SHIFTS[1].start, end: DEFAULT_SHIFTS[1].end }],
});
const monthLabel = (value: string) => Number(value.slice(5, 7)) + '/' + value.slice(0, 4);
const checkbox = 'size-4 shrink-0 accent-red-700';

function validateHours(config: WorkingHours) {
  const durations = config.shifts.map(({ start, end }) => clockMinutes(start, end, false));
  const shifts = config.shifts.map(({ start, end }, index) => ({
    start: start ? '' : 'Chọn giờ bắt đầu.',
    end: !end ? 'Chọn giờ kết thúc.' : start && !durations[index] ? 'Giờ kết thúc phải sau giờ bắt đầu.' : '',
  }));
  const [morning, afternoon] = config.shifts;
  if (durations.every(Boolean) && morning.start < afternoon.end && afternoon.start < morning.end) {
    shifts[1].start = 'Hai ca không được chồng giờ.';
  }
  const minutes = durations[0] + durations[1];
  const total = durations.every(Boolean) && minutes > MAX_DAILY_MINUTES ? 'Tổng hai ca không được vượt quá 8 giờ.' : '';
  const days = config.daysOfWeek.length ? '' : 'Chọn ít nhất một ngày làm việc.';
  return { days, shifts, total, minutes, valid: !days && !total && shifts.every(shift => !shift.start && !shift.end) };
}

function bulkError(error: unknown) {
  const response = axios.isAxiosError(error) ? error.response : undefined;
  const code = staffingErrorCode(error);
  const status = response?.status;
  let message = 'Chưa xử lý được lịch. Vui lòng tải lại bản xem trước.';
  if (status === 400) {
    const { detail, title, errors } = response?.data ?? {};
    message = [detail, title].find(value => typeof value === 'string' && value.trim()) ?? 'Kiểm tra tháng, ngày làm việc, giờ ca và cán bộ đã chọn.';
    if (code === 'validation.failed' && errors && Object.keys(errors).some(key => /shifts/i.test(key))) {
      message = 'Máy chủ không đọc được giờ của hai ca. Hãy kiểm tra giờ bắt đầu và kết thúc rồi áp dụng lại.';
    }
  } else if (status === 403) message = 'Bạn không có quyền xếp lịch hàng loạt cho phường này.';
  else if (code === 'schedule.changed') message = 'Lịch tháng vừa thay đổi. Kiểm tra bản xem trước mới rồi bấm Lưu bản nháp lần nữa.';
  else if (code === 'schedule.no_slots_added') message = 'Không có ngày trống phù hợp để thêm ca.';
  else if (code === 'schedule.conflicts') message = 'Lịch tháng có ca xung đột. Mở lại lịch tháng để kiểm tra và chỉnh sửa.';
  else if (status === 422) message = 'Có cán bộ không đủ điều kiện xếp lịch hoặc phường chưa có cán bộ đủ điều kiện. Kiểm tra lại danh sách.';
  else if (status === 503 || (axios.isAxiosError(error) && !response)) message = 'Kết nối dịch vụ tạm thời gián đoạn. Tải lại bản xem trước trước khi thử lưu.';
  else if (status === 404 || status === 405) message = 'Môi trường này chưa hỗ trợ API xếp lịch hàng loạt.';
  else if (!axios.isAxiosError(error) && error instanceof Error) message = error.message;
  return { message, code, status };
}

function WorkingHoursEditor({ value, onChange, onApply }: {
  value: WorkingHours; onChange: (value: WorkingHours) => void; onApply: () => void;
}) {
  const issues = validateHours(value);
  const toggleDay = (day: number) => {
    const daysOfWeek = weekdays.map(({ id }) => id).filter(id => id === day ? !value.daysOfWeek.includes(id) : value.daysOfWeek.includes(id));
    onChange({ ...value, daysOfWeek });
  };
  return <div id="bulk-hours-editor" className="space-y-3">
    <fieldset aria-describedby={issues.days ? 'bulk-days-error' : undefined} className="space-y-1.5">
      <legend className="text-xs font-medium text-slate-600">Ngày làm việc trong tuần</legend>
      <div className="flex flex-wrap gap-1.5">{weekdays.map(day => {
        const selected = value.daysOfWeek.includes(day.id);
        return <button key={day.id} type="button" aria-label={day.label} aria-pressed={selected} onClick={() => toggleDay(day.id)}
          className={'min-h-9 rounded-full border px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-red-700 ' +
          (selected ? 'border-red-800 bg-red-800 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-red-50')}>{day.short}</button>;
      })}</div>
      {issues.days && <p id="bulk-days-error" className="text-xs text-red-800">{issues.days}</p>}
    </fieldset>
 
    {value.shifts.map((shift, index) => <fieldset key={DEFAULT_SHIFTS[index].key} className="grid grid-cols-2 gap-x-2 gap-y-1.5">
      <legend className="mb-1 text-sm font-semibold text-slate-900">{DEFAULT_SHIFTS[index].label}</legend>
      {(['start', 'end'] as const).map(field => {
        const issue = issues.shifts[index][field], errorId = 'bulk-time-' + index + '-' + field;
        return <label key={field} className="grid min-w-0 gap-1 text-xs text-slate-600">
          {field === 'start' ? 'Bắt đầu' : 'Kết thúc'}
          <input type="time" lang="vi-VN" step={60} value={shift[field]} className={fieldClass + ' min-w-0'}
            aria-invalid={Boolean(issue)} aria-describedby={issue ? errorId : undefined}
            onChange={event => {
              const shifts: WorkingHours['shifts'] = [...value.shifts];
              shifts[index] = { ...shift, [field]: event.target.value };
              onChange({ ...value, shifts });
            }} />
          {issue && <span id={errorId} className="text-red-800">{issue}</span>}
        </label>;
      })}
    </fieldset>)}
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-slate-600">Tổng thời gian làm việc</span>
      <output className={issues.valid ? 'font-semibold text-emerald-800' : 'font-semibold text-slate-800'}>{formatMinutes(issues.minutes)} / ngày</output>
    </div>
    {issues.total && <p className="text-xs text-red-800">{issues.total}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button size="small" variant="outline" onClick={() => onChange(defaultHours())}>Khôi phục mặc định</Button>
      <Button size="small" disabled={!issues.valid} onClick={onApply}>Áp dụng</Button>
    </div>
  </div>;
}

export function BulkScheduleDialog({ initialMonth, months, officers, onClose, onSaved, onReviewMonth }: {
  initialMonth: string; months: string[]; officers: Officer[];
  onClose: () => void; onSaved: (result: BulkScheduleResult) => void;
  onReviewMonth: (month: string, officerId?: string) => void;
}) {
  const { user } = useStaffAccess();
  const client = useQueryClient();
  const [month, setMonth] = useState(months.includes(initialMonth) ? initialMonth : months[0]);
  const [selected, setSelected] = useState(() => new Set(officers.map(officer => officer.id)));
  const [hours, setHours] = useState(defaultHours);
  const [editing, setEditing] = useState<WorkingHours | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<ReturnType<typeof bulkError>>();
  const saveLock = useRef(false);
  const officerIds = officers.map(officer => officer.id).filter(id => selected.has(id)).sort();
  const [search, setSearch] = useState('');
  const words = searchStaffName(search).split(/\s+/).filter(Boolean);
  const shownOfficers = officers.filter(officer => words.every(word => searchStaffName(officer.label).includes(word)));
  const shownSelected = shownOfficers.length > 0 && shownOfficers.every(officer => selected.has(officer.id));
  // Đang tìm thì chỉ chọn/bỏ chọn những người tìm thấy, người khác giữ nguyên.
  const toggleShown = () => {
    setSaveError(undefined);
    setSelected(previous => {
      const next = new Set(previous);
      for (const officer of shownOfficers) if (shownSelected) next.delete(officer.id); else next.add(officer.id);
      return next;
    });
  };
  const allSelected = officerIds.length > 0 && officerIds.length === officers.length;
  const targetMonth = month + '-01';
  const request: BulkScheduleInput = {
    year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)), ...hours,
    applyToAllOfficers: allSelected, officerIds: allSelected ? [] : officerIds,
  };
  const key = JSON.stringify(request);
  const [settledKey, setSettledKey] = useState(key);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledKey(key), 300);
    return () => window.clearTimeout(timer);
  }, [key]);

  const valid = officerIds.length > 0 && validateHours(hours).valid;
  const waiting = key !== settledKey;
  const preview = useQuery({
    queryKey: ['staffing', user?.id, user?.wardId, 'bulk-assign-preview', request],
    queryFn: ({ signal }) => workScheduleApi.bulkAssign(request, { saveDraft: false, signal }),
    enabled: Boolean(user) && valid && !waiting,
    retry: false, staleTime: 0, refetchOnMount: 'always', gcTime: 0,
  });
  const data = valid && !waiting && preview.isSuccess && !preview.isFetching ? preview.data : undefined;
  const issue = valid && !waiting && preview.isError ? bulkError(preview.error) : saveError;
  const canSave = !saving && !editing && data && data.totalAddedShifts > 0 &&
    (!saveError || saveError.code === 'schedule.changed' || saveError.code === 'schedule.no_slots_added');
  const retryPreview = () => {
    setSaveError(undefined);
    void preview.refetch();
  };
  const toggle = (id: string) => {
    setSaveError(undefined);
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const save = async () => {
    if (saveLock.current || !canSave || !data) return;
    saveLock.current = true;
    setSaving(true);
    setSaveError(undefined);
    try {
      const result = await workScheduleApi.bulkAssign(request, {
        saveDraft: true, expectedVersion: data.currentDraftVersion, baseFingerprint: data.baseFingerprint,
      });
      const affected = result.officerSummaries.filter(row => row.addedShifts > 0);
      onSaved({ month: result.month, officers: affected.length, shifts: result.totalAddedShifts, firstOfficerId: affected[0]?.officerId });
      void client.invalidateQueries({ queryKey: ['staffing', user?.id] });
    } catch (error) {
      const failure = bulkError(error);
      setSaveError(failure);
      if (failure.code === 'schedule.changed' || failure.code === 'schedule.no_slots_added') await preview.refetch();
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  return <Modal open title="Xếp lịch hàng loạt" description="Tự động xếp ca làm việc cho các cán bộ được chọn."
    className="sm:max-h-[88dvh] sm:max-w-[680px]" headerClassName="px-5 py-4 pr-16 sm:px-6" bodyClassName="space-y-4 p-4 sm:px-6" footerClassName="gap-2 px-5 py-3 sm:px-6"
    onOpenChange={open => { if (!open && !saveLock.current) onClose(); }}
    footer={<>
      <Button variant="outline" size="small" disabled={saving} onClick={onClose}>Đóng</Button>
      <Button size="small" loading={saving} disabled={!canSave} onClick={() => void save()}>Lưu bản nháp</Button>
    </>}>
    <section aria-label="Ngày và giờ làm việc" className="space-y-2.5 rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Ngày và giờ làm việc</h3>
        <Button variant="outline" size="small" disabled={saving} aria-expanded={Boolean(editing)}
          aria-controls={editing ? 'bulk-hours-editor' : undefined} onClick={() => setEditing(editing ? null : hours)}>
          <PencilSimple size={16} aria-hidden="true" />{editing ? 'Thu gọn' : 'Sửa ngày, giờ'}
        </Button>
      </div>
      {editing ? <WorkingHoursEditor value={editing} onChange={setEditing} onApply={() => {
        if (!validateHours(editing).valid) return;
        setSaveError(undefined); setHours(editing); setEditing(null);
      }} /> : <div className="flex flex-wrap gap-1.5">
        <Badge>{weekdays.filter(day => hours.daysOfWeek.includes(day.id)).map(day => day.short).join(', ')}</Badge>
        {hours.shifts.map((shift, index) => <Badge key={DEFAULT_SHIFTS[index].key} variant="info">{DEFAULT_SHIFTS[index].label}: {shift.start}–{shift.end}</Badge>)}
      </div>}
    </section>
    <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800">Tháng xếp lịch
      <select className={formSelectClass} value={month} disabled={saving} onChange={event => { setSaveError(undefined); setMonth(event.target.value); }}>
        {months.map(value => <option key={value} value={value}>Tháng {monthLabel(value)}</option>)}
      </select>
    </label>
    <div role="group" aria-labelledby="bulk-officers-title" aria-describedby={!valid ? 'bulk-officers-error' : undefined} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id="bulk-officers-title" className="text-sm font-semibold text-slate-800">Cán bộ áp dụng ({officerIds.length}/{officers.length})</span>
        {officers.length > 0 && <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className={checkbox} checked={shownSelected} disabled={saving || !shownOfficers.length}
          onChange={toggleShown} />{words.length ? 'Chọn tất cả kết quả tìm' : 'Chọn tất cả'}</label>}
      </div>
      {officers.length > LIST_SEARCH_THRESHOLD && <Input type="search" aria-label="Tìm cán bộ áp dụng" placeholder="Tìm theo tên cán bộ…" value={search} disabled={saving} onChange={event => setSearch(event.target.value)} />}
      {officers.length > 0 && !shownOfficers.length && <p className="text-sm text-slate-600">Không tìm thấy cán bộ phù hợp.</p>}
      {shownOfficers.length > 0 && <div className="grid max-h-44 grid-cols-1 gap-x-3 overflow-y-auto rounded-lg bg-slate-50 p-1.5 sm:grid-cols-2">
        {shownOfficers.map(officer => <label key={officer.id} title={officer.label} className="flex min-h-9 min-w-0 items-center gap-2 rounded-md px-2 text-sm text-slate-800 hover:bg-white">
          <input type="checkbox" className={checkbox} checked={selected.has(officer.id)} disabled={saving} onChange={() => toggle(officer.id)} />
          <span className="truncate">{officer.label}{officer.username && officers.some(other => other.id !== officer.id && other.label === officer.label) ? ` (${officer.username})` : ''}</span>
        </label>)}
      </div>}
      {!officerIds.length && <p id="bulk-officers-error" className="text-xs text-red-800">{officers.length ? 'Chọn ít nhất một cán bộ.' : 'Phường chưa có cán bộ đủ điều kiện xếp lịch.'}</p>}
    </div>

    {valid && (waiting || preview.isFetching || preview.isPending) && <p role="status" className="flex items-center gap-2 text-sm text-slate-600">
      <ArrowsClockwise size={16} className="motion-safe:animate-spin" aria-hidden="true" />Đang xem trước lịch tháng {monthLabel(month)}…
    </p>}
    {data && <section aria-labelledby="bulk-preview-title" className="space-y-2">
      <p id="bulk-preview-title" aria-live="polite" className="text-sm font-semibold text-slate-900">
        {data.totalAddedShifts > 0 ? data.totalAddedDays + ' ngày · ' + data.totalAddedShifts + ' ca làm việc' : 'Không có ngày trống phù hợp để thêm ca.'}
        <span className="font-normal text-slate-500"> · Tháng {monthLabel(month)}</span>
      </p>
      {data.officerSummaries.length > 0 && <div className="max-h-48 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <caption className="sr-only">Số ca dự kiến thêm theo cán bộ</caption>
          <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600"><tr>
            <th scope="col" className="px-2.5 py-1.5 text-left">Cán bộ</th>
            <th scope="col" className="w-16 px-2.5 py-1.5 text-right">Số ngày</th>
            <th scope="col" className="w-14 px-2.5 py-1.5 text-right">Số ca</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">{data.officerSummaries.map(row => <tr key={row.officerId}>
            <td className="px-2.5 py-1.5 [overflow-wrap:anywhere]">{row.fullName || officers.find(officer => officer.id === row.officerId)?.label || 'Cán bộ'}<span className="block text-xs text-slate-600">{row.statusText}</span></td>
            <td className="px-2.5 py-1.5 text-right tabular-nums">{row.addedDays}</td>
            <td className="px-2.5 py-1.5 text-right tabular-nums">{row.addedShifts}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>}
    {issue && <ErrorAlert onRetry={issue.code === 'schedule.conflicts' ? undefined :
      valid && !waiting && (preview.isError || (saveError && issue.code !== 'schedule.changed' && issue.code !== 'schedule.no_slots_added')) ? retryPreview : undefined}
      retryLabel="Tải lại xem trước" retrying={preview.isFetching || saving}>
      <p>{issue.message}</p>
      {issue.code === 'schedule.conflicts' && <Button size="small" variant="outline" className="mt-2" disabled={saving}
        onClick={() => onReviewMonth(targetMonth, officerIds[0])}>Mở lịch tháng để xử lý</Button>}
    </ErrorAlert>}
  </Modal>;
}
