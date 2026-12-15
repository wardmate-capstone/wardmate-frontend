import { useState } from 'react';
import axios from 'axios';
import { EmptyState, Pagination } from '@/components/ui';
import { staffingApi } from '@/lib/api/staffing';
import { workScheduleApi } from '@/lib/api/workSchedules';
import { addCalendarDays } from '@/lib/calendarRules';
import { DEFAULT_SHIFTS } from '@/lib/defaultStaffSchedule';
import { loadApprovedShiftChanges } from '@/lib/leaveDayEstimate';
import { leaveDateText, weekdayText } from '@/lib/leavePeriod';
import { vietnamIso, vietnamLocal } from '@/lib/staffingValidation';
import { QueryState, StaffStatus } from './shared';

const pageSize = 10;
const amount = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const midnight = (date: string) => Date.parse(vietnamIso(`${date}T00:00`));
const localTime = (stamp: number) => vietnamLocal(new Date(stamp).toISOString());
// Các trường *AtUtc vẫn là UTC khi bản ghi được tuần tự hóa mà thiếu hậu tố múi giờ.
const utcStamp = (value: string) => Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);

type Interval = { start: number; end: number };
type LeaveInterval = Interval & { id: string };
type LeaveDay = { date: string; officerId: string; leaves: LeaveInterval[]; shifts: Interval[] };

function interval(startUtc: string, endUtc: string): Interval {
  const start = utcStamp(startUtc), end = utcStamp(endUtc);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error('Dữ liệu thời gian nghỉ hoặc ca làm không hợp lệ. Vui lòng tải lại.');
  }
  return { start, end };
}

function mergeOverlaps(intervals: Interval[]): Interval[] {
  const merged: Interval[] = [];
  for (const current of intervals.sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && current.start < last.end) last.end = Math.max(last.end, current.end);
    else merged.push({ ...current });
  }
  return merged;
}

export async function loadLeaveDays(year: number, month: number | undefined, officerId: string | undefined, signal: AbortSignal) {
  const boundary = (offset: number) => new Date(Date.UTC(year, offset, 1)).toISOString().slice(0, 10);
  // Chia năm theo quý để giữ giới hạn 93 ngày của các API. Khử trùng theo ID.
  const dates = month === undefined ? [0, 3, 6, 9, 12].map(boundary) : [month - 1, month].map(boundary);
  const ranges = dates.map(date => vietnamIso(`${date}T00:00`));
  const [batches, changes] = await Promise.all([
    Promise.all(ranges.slice(1).map((to, index) => Promise.all([
      staffingApi.leaves(ranges[index], to, signal), staffingApi.shifts(ranges[index], to, signal),
    ]))),
    loadApprovedShiftChanges(signal),
  ]);
  const inScope = (id: string) => !officerId || id.toLowerCase() === officerId.toLowerCase();
  const leaves = new Map(batches.flatMap(([items]) => items.filter(leave => inScope(leave.officerId))
    .map(leave => [leave.id.toLowerCase(), leave])));
  const shifts = new Map(batches.flatMap(([, items]) => items.filter(shift => inScope(shift.officerId) && !shift.cancelledAtUtc)
    .map(shift => [shift.id.toLowerCase(), { officerId: shift.officerId, ...interval(shift.startsAtUtc, shift.endsAtUtc) }])));
  const approved = new Map([...leaves].filter(([, leave]) => leave.status === 'APPROVED')
    .map(([id, leave]) => [id, { officerId: leave.officerId, ...interval(leave.startsAtUtc, leave.endsAtUtc) }]));
  const from = Date.parse(ranges[0]);
  const to = Date.parse(ranges[ranges.length - 1]);
  const linked = new Map(changes.flatMap(change => {
    if (change.status !== 'APPROVED' || !change.leaveId || !inScope(change.officerId)) return [];
    const original = { officerId: change.officerId, ...interval(change.originalStart, change.originalEnd) };
    if (original.end <= from || original.start >= to) return [];
    return [[change.leaveId.toLowerCase(), { shiftId: change.shiftId.toLowerCase(), original }] as const];
  }));
  let unverifiedShiftLeaves = 0;
  let cancelledShiftLeaves = 0;
  await Promise.all([...linked].map(async ([id, { shiftId, original }]) => {
    // Yêu cầu theo ca có thể vẫn APPROVED sau khi đơn liên kết bị hủy.
    const leave = leaves.get(id) ?? await workScheduleApi.leaveDetail(id, signal).then(detail => detail.leave).catch(error => {
      if (axios.isAxiosError(error) && error.response?.status === 404) return undefined;
      throw error;
    });
    if (!leave || leave.officerId.toLowerCase() !== original.officerId.toLowerCase()) {
      unverifiedShiftLeaves++;
      return;
    }
    if (leave.status !== 'APPROVED') {
      if (leave.status === 'CANCELLED') cancelledShiftLeaves++;
      return;
    }
    // Ca đã hủy do nghỉ vẫn là giờ làm được nghỉ. Đơn liên kết chỉ được đếm một lần.
    shifts.set(shiftId, original);
    if (!approved.has(id)) approved.set(id, { officerId: leave.officerId, ...interval(leave.startsAtUtc, leave.endsAtUtc) });
  }));
  const days = new Map<string, LeaveDay>();

  function addToDays(item: Interval & { officerId: string }, leaveId?: string) {
    const start = Math.max(from, item.start);
    const end = Math.min(to, item.end);
    if (end <= start) return;
    const id = item.officerId.toLowerCase();
    let date = localTime(start).slice(0, 10);
    for (let dayStart = midnight(date); dayStart < end;) {
      const nextDate = addCalendarDays(date, 1);
      const nextStart = midnight(nextDate);
      const key = `${date}/${id}`;
      const day = days.get(key) ?? { date, officerId: id, leaves: [], shifts: [] };
      const slice = { start: Math.max(start, dayStart), end: Math.min(end, nextStart) };
      if (leaveId) day.leaves.push({ id: leaveId, ...slice });
      else day.shifts.push(slice);
      days.set(key, day);
      date = nextDate;
      dayStart = nextStart;
    }
  }
  for (const [id, leave] of approved) addToDays(leave, id);
  for (const shift of shifts.values()) addToDays(shift);
  const rows = [...days.values()]
    .filter(day => day.leaves.length)
    .sort((a, b) => b.date.localeCompare(a.date) || a.officerId.localeCompare(b.officerId))
    .map(day => {
      const dayStart = midnight(day.date);
      const nextStart = midnight(addCalendarDays(day.date, 1));
      const leave = mergeOverlaps(day.leaves);
      const wholeDay = leave.some(({ start, end }) => start === dayStart && end === nextStart);
      const covered = day.shifts.map(shift => leave.map(({ start, end }) => ({
        start: Math.max(start, shift.start), end: Math.min(end, shift.end),
      })).filter(({ start, end }) => end > start));
      const coveredCount = covered.filter(parts => parts.length).length;
      const intervals = day.shifts.length ? mergeOverlaps(covered.flat()) : wholeDay ? [] : leave;
      const days = day.shifts.length < 2 ? 1 : coveredCount === 0 ? 0 : coveredCount < day.shifts.length ? 0.5 : 1;
      const fullDay = wholeDay || (day.shifts.length > 1 && day.shifts.every((shift, index) =>
        covered[index].some(({ start, end }) => start === shift.start && end === shift.end)));
      const times = intervals.map(({ start, end }) => ({ start: localTime(start).slice(11), end: end === nextStart ? '24:00' : localTime(end).slice(11) }));
      const labels = !intervals.length ? [day.shifts.length ? 'Ngoài giờ làm' : 'Chưa có lịch ca'] : fullDay ? ['Cả ngày']
        : times.map(({ start, end }) => DEFAULT_SHIFTS.find(shift => shift.start === start && shift.end === end)?.label ?? 'Theo giờ');
      const minutes = intervals.reduce((total, { start, end }) => total + (end - start) / 60000, 0);
      return { date: day.date, officerId: day.officerId, leaveIds: day.leaves.map(item => item.id), days, shifts: labels,
        times: times.map(({ start, end }) => `${start} – ${end}`), minutes, missingSchedule: wholeDay && !day.shifts.length };
    });
  return { rows, cancelledShiftLeaves, unverifiedShiftLeaves };
}

export function summarizeLeaveDays(rows: Awaited<ReturnType<typeof loadLeaveDays>>['rows']) {
  return {
    approvedRequests: new Set(rows.flatMap(row => row.leaveIds)).size,
    approvedDays: rows.reduce((sum, row) => sum + row.days, 0),
    approvedHours: rows.reduce((sum, row) => sum + row.minutes, 0) / 60,
  };
}

type LeaveDaysQuery = {
  data?: Awaited<ReturnType<typeof loadLeaveDays>>;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  error: unknown;
  refetch: () => unknown;
};

export function LeaveDaysTable({ query, period, showSummary, officerName }: {
  query: LeaveDaysQuery;
  period: string;
  showSummary: boolean;
  officerName?: (id: string) => string;
}) {
  const [page, setPage] = useState(1);
  const rows = query.data?.rows ?? [];
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visible = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const { approvedHours, approvedDays } = summarizeLeaveDays(rows);
  const count = officerName ? 'ngày nghỉ theo cán bộ' : 'ngày nghỉ';
  const columns = [...(officerName ? ['Cán bộ'] : []), 'Ngày nghỉ', 'Ca nghỉ', 'Thời gian nghỉ', 'Số giờ nghỉ', 'Trạng thái'];
  const grid = 'md:table-row max-md:grid max-md:grid-cols-2 max-md:gap-3 max-md:p-3';
  const cell = 'min-w-0 align-top md:px-3 md:py-3';

  return <section className="admin-card min-w-0 space-y-4 p-4 sm:p-5" aria-labelledby="leave-days-heading" aria-busy={query.isFetching}>
    <div className={showSummary ? 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1' : 'sr-only'}>
      <h2 id="leave-days-heading" className="text-base font-semibold text-slate-950">Danh sách ngày nghỉ</h2>
      {showSummary && !query.isPending && !query.isError && <span className="text-sm text-slate-600">{amount(rows.length)} {count}</span>}
    </div>
    {showSummary && <p className="text-sm text-slate-600">Chi tiết nghỉ phép đã duyệt trong {period}.</p>}
    {query.isPending || query.isError ? <QueryState query={query} />
      : !rows.length ? <EmptyState title="Chưa có ngày nghỉ đã duyệt trong kỳ này." />
      : <>
        <table aria-labelledby="leave-days-heading" role="table" className="block w-full text-left text-sm text-slate-800 md:table">
          <thead role="rowgroup" className="max-md:sr-only">
            <tr role="row" className="border-b border-slate-200">
              {columns.map(label => <th role="columnheader" scope="col" key={label} className="px-3 py-2.5 font-semibold text-slate-600">{label}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-slate-100 md:table-row-group">
            {visible.map(row => {
              const cells = [
                ...(officerName ? [<span className="break-words font-medium">{officerName(row.officerId)}</span>] : []),
                <><time className="font-medium tabular-nums" dateTime={row.date}>{leaveDateText(row.date)}</time>
                  <span className="block text-xs text-slate-600">{weekdayText(row.date)}</span></>,
                row.shifts.map((shift, i) => <div key={i}>{shift}</div>),
                row.times.map((time, i) => <div key={i} className="tabular-nums">{time}</div>),
                row.missingSchedule ? '—' : `${amount(row.minutes / 60)} giờ`,
                <StaffStatus value="APPROVED" />,
              ];
              return <tr role="row" key={`${row.date}/${row.officerId}`} className={grid}>
                {cells.map((value, i) => <td role="cell" key={columns[i]} className={cell}>
                  <span aria-hidden="true" className="mb-1 block text-xs text-slate-500 md:hidden">{columns[i]}</span>
                  {value}
                </td>)}
              </tr>;
            })}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-3 text-sm font-semibold text-slate-950">
          <span>Tổng thời gian nghỉ</span>
          <span className="tabular-nums">{amount(approvedHours)} giờ · {amount(approvedDays)} ngày nghỉ</span>
        </div>
        {rows.length > pageSize && <Pagination page={currentPage} total={rows.length} pageSize={pageSize} onPageChange={setPage}
          unit={count} label="Phân trang danh sách ngày nghỉ" />}
      </>}
  </section>;
}
