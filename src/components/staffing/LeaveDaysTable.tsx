import { useState } from 'react';
import { EmptyState, Pagination } from '@/components/ui';
import { staffingApi } from '@/lib/api/staffing';
import { addCalendarDays } from '@/lib/calendarRules';
import { DEFAULT_DAILY_MINUTES, DEFAULT_SHIFTS } from '@/lib/defaultStaffSchedule';
import { leaveDateText, weekdayText } from '@/lib/leavePeriod';
import { vietnamIso, vietnamLocal } from '@/lib/staffingValidation';
import { QueryState, StaffStatus } from './shared';

const pageSize = 10;
const columns = ['Ngày nghỉ', 'Ca nghỉ', 'Thời gian nghỉ', 'Số giờ nghỉ', 'Trạng thái'];
const fullDayTimes = DEFAULT_SHIFTS.map(shift => `${shift.start} – ${shift.end}`);
const amount = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const midnight = (date: string) => Date.parse(vietnamIso(`${date}T00:00`));
const localTime = (stamp: number) => vietnamLocal(new Date(stamp).toISOString());
// Các trường *AtUtc vẫn là UTC khi bản ghi được tuần tự hóa mà thiếu hậu tố múi giờ.
const utcStamp = (value: string) => Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);

type Interval = { start: number; end: number };
type LeaveDay = { date: string; officerId: string; intervals: Interval[] };

export async function loadLeaveDays(year: number, month: number | undefined, officerId: string | undefined, signal: AbortSignal) {
  const boundary = (offset: number) => new Date(Date.UTC(year, offset, 1)).toISOString().slice(0, 10);
  // GET /leaves giới hạn 93 ngày. Chia năm theo quý và khử trùng các đơn giao ranh giới quý.
  const dates = month === undefined ? [0, 3, 6, 9, 12].map(boundary) : [month - 1, month].map(boundary);
  const ranges = dates.map(date => vietnamIso(`${date}T00:00`));
  const batches = await Promise.all(ranges.slice(1).map((to, index) => staffingApi.leaves(ranges[index], to, signal)));
  const leaves = new Map(batches.flat().map(leave => [leave.id, leave]));
  const from = Date.parse(ranges[0]);
  const to = Date.parse(ranges[ranges.length - 1]);
  const days = new Map<string, LeaveDay>();

  for (const leave of leaves.values()) {
    if (leave.status !== 'APPROVED' || (officerId && leave.officerId.toLowerCase() !== officerId.toLowerCase())) continue;
    const leaveStart = utcStamp(leave.startsAtUtc);
    const leaveEnd = utcStamp(leave.endsAtUtc);
    if (!Number.isFinite(leaveStart) || !Number.isFinite(leaveEnd) || leaveEnd <= leaveStart) {
      throw new Error('Dữ liệu thời gian nghỉ đã duyệt không hợp lệ. Vui lòng tải lại.');
    }
    const start = Math.max(from, leaveStart);
    const end = Math.min(to, leaveEnd);
    if (end <= start) continue;
    const id = leave.officerId.toLowerCase();
    let date = localTime(start).slice(0, 10);
    for (let dayStart = midnight(date); dayStart < end;) {
      const nextDate = addCalendarDays(date, 1);
      const nextStart = midnight(nextDate);
      const key = `${date}/${id}`;
      const day = days.get(key) ?? { date, officerId: id, intervals: [] };
      day.intervals.push({ start: Math.max(start, dayStart), end: Math.min(end, nextStart) });
      days.set(key, day);
      date = nextDate;
      dayStart = nextStart;
    }
  }
  return [...days.values()]
    .sort((a, b) => b.date.localeCompare(a.date) || a.officerId.localeCompare(b.officerId))
    .map(day => {
      const intervals = day.intervals.sort((a, b) => a.start - b.start);
      const dayStart = midnight(day.date);
      const nextStart = midnight(addCalendarDays(day.date, 1));
      const shiftLabels = intervals.map(({ start, end }) => DEFAULT_SHIFTS.find(shift =>
        start === Date.parse(vietnamIso(`${day.date}T${shift.start}`)) && end === Date.parse(vietnamIso(`${day.date}T${shift.end}`)))?.label);
      const times = intervals.map(({ start, end }) =>
        `${localTime(start).slice(11)} – ${end === nextStart ? '24:00' : localTime(end).slice(11)}`);
      const fullDay = intervals.some(({ start, end }) => start === dayStart && end === nextStart) ||
        (shiftLabels.length === DEFAULT_SHIFTS.length && DEFAULT_SHIFTS.every(shift => shiftLabels.includes(shift.label)));
      const shifts = fullDay ? ['Cả ngày'] : shiftLabels.map(label => label ?? 'Theo giờ');
      const minutes = fullDay ? DEFAULT_DAILY_MINUTES : intervals.reduce((total, { start, end }) => total + (end - start) / 60000, 0);
      return { date: day.date, officerId: day.officerId, shifts, times: fullDay ? fullDayTimes : times, minutes };
    });
}

type LeaveDaysQuery = {
  data?: Awaited<ReturnType<typeof loadLeaveDays>>;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  error: unknown;
  refetch: () => unknown;
};

export function LeaveDaysTable({ query, period, officerName, approvedDays }: {
  query: LeaveDaysQuery;
  period: string;
  officerName?: (id: string) => string;
  /** Số ngày nghỉ đã duyệt do BE tính theo ca thực tế (0,5 / 1 ngày); không quy đổi từ số giờ. */
  approvedDays?: number;
}) {
  const [page, setPage] = useState(1);
  const rows = query.data ?? [];
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visible = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const totalMinutes = rows.reduce((sum, row) => sum + row.minutes, 0);
  const count = officerName ? 'ngày nghỉ theo cán bộ' : 'ngày nghỉ';
  const grid = 'md:table-row max-md:grid max-md:grid-cols-2 max-md:gap-3 max-md:p-3';
  const cell = 'min-w-0 align-top md:px-3 md:py-3';

  return <section className="admin-card min-w-0 space-y-4 p-4 sm:p-5" aria-labelledby="leave-days-heading" aria-busy={query.isFetching}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id="leave-days-heading" className="text-base font-semibold text-slate-950">Danh sách ngày nghỉ</h2>
      {!query.isPending && !query.isError && <span className="text-sm text-slate-600">{amount(rows.length)} {count}</span>}
    </div>
    <p className="text-sm text-slate-600">Chi tiết nghỉ phép đã duyệt trong {period}.</p>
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
                <><time className="font-medium tabular-nums" dateTime={row.date}>{leaveDateText(row.date)}</time>
                  <span className="block text-xs text-slate-600">{weekdayText(row.date)}</span>
                  {officerName && <span className="block break-words text-xs text-slate-600">{officerName(row.officerId)}</span>}</>,
                row.shifts.map((shift, i) => <div key={i}>{shift}</div>),
                row.times.map((time, i) => <div key={i} className="tabular-nums">{time}</div>),
                `${amount(row.minutes / 60)} giờ`,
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
          <span className="tabular-nums">{amount(totalMinutes / 60)} giờ{approvedDays !== undefined ? ` · ${amount(approvedDays)} ngày nghỉ` : ''}</span>
        </div>
        {rows.length > pageSize && <Pagination page={currentPage} total={rows.length} pageSize={pageSize} onPageChange={setPage}
          unit={count} label="Phân trang danh sách ngày nghỉ" />}
      </>}
  </section>;
}
