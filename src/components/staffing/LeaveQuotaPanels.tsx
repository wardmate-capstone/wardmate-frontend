import { Warning } from '@phosphor-icons/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui';
import { formatDays, leaveQuotasApi } from '@/lib/api/leaveQuotas';
import { addCalendarDays } from '@/lib/calendarRules';
import { estimateLeaveDays, loadLeaveQuotaSchedule } from '@/lib/leaveDayEstimate';
import { calendarDate, scheduleDay } from '@/lib/scheduleCalendar';
import { durationText } from '@/lib/leavePeriod';
import { vietnamLocal } from '@/lib/staffingValidation';
import { useStaffAccess, useStaffQuery } from './shared';

// HOLIDAY-QUOTA-1211: hiển thị hạn mức nghỉ phép. Mọi con số hạn mức/đã duyệt/đang chờ/còn lại lấy từ BE;
// FE chỉ ước tính số ngày của đơn đang soạn để cảnh báo trước, không thay thế kết quả kiểm tra của BE.

export const vietnamPeriodNow = () => { const now = vietnamLocal(new Date().toISOString()); return { year: Number(now.slice(0, 4)), month: Number(now.slice(5, 7)) }; };
export const quotaYears = (selected: number) => { const { year } = vietnamPeriodNow(); return [...new Set([year - 1, year, year + 1, selected])].filter(y => y >= 2000 && y <= 2100).sort((a, b) => a - b); };
const days = (value: number) => `${formatDays(value)} ngày`;

export type QuotaTone = { variant: 'neutral' | 'success' | 'warning' | 'danger'; label: string };
/** Trạng thái hạn mức từ số "còn lại" của BE: hết (≤ 0), sắp hết (≤ max(0,5; 20% hạn mức)), còn. */
export function quotaTone(limit: number | null, remaining: number | null): QuotaTone {
  if (limit === null || remaining === null) return { variant: 'neutral', label: 'Chưa áp dụng' };
  if (remaining <= 0) return { variant: 'danger', label: 'Đã hết hạn mức' };
  if (remaining <= Math.max(0.5, limit * 0.2)) return { variant: 'warning', label: 'Sắp hết hạn mức' };
  return { variant: 'success', label: 'Còn hạn mức' };
}

export type QuotaPeriod = { startsAt?: string; endsAt?: string };

export function useLeaveQuotaAssessment({ startsAt, endsAt }: QuotaPeriod, decidingOfficerId?: string, requireActiveShift = false) {
  const { user, manager, can } = useStaffAccess();
  const officerId = decidingOfficerId ?? user?.id;
  const approval = decidingOfficerId !== undefined;
  const start = startsAt ? Date.parse(startsAt) : NaN, end = endsAt ? Date.parse(endsAt) : NaN;
  const valid = Boolean(officerId) && Number.isFinite(start) && Number.isFinite(end) && end > start
    && end - start <= 93 * 86400000 && (!approval || (manager && can('workflow.staffing.manage')));
  const firstDay = valid ? scheduleDay(new Date(start).toISOString()) : '';
  const lastDay = valid ? scheduleDay(new Date(end - 1).toISOString()) : '';
  const from = valid ? new Date(Date.parse(firstDay + 'T00:00:00+07:00')).toISOString() : '';
  const to = valid ? new Date(Date.parse(addCalendarDays(lastDay, 1) + 'T00:00:00+07:00')).toISOString() : '';
  const months: string[] = [];
  if (valid) for (let day = firstDay; day <= lastDay; day = addCalendarDays(day, 1)) {
    if (!months.includes(day.slice(0, 7))) months.push(day.slice(0, 7));
  }
  const schedule = useStaffQuery(['leave-quota-preview', from, to, officerId, approval],
    signal => loadLeaveQuotaSchedule(from, to, officerId!, !approval, signal), valid);
  const balances = useStaffQuery(['leave-quota', 'preview-balances', officerId, approval, ...months], signal =>
    Promise.all(months.map(async key => {
      const period = { year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)) };
      if (!approval) return leaveQuotasApi.my(period, signal);
      return (await leaveQuotasApi.ward(period, signal)).officers.find(row => row.officerId.toLowerCase() === officerId?.toLowerCase());
    })), valid);
  const scheduleReady = valid && schedule.isSuccess && !schedule.isFetching;
  const ready = scheduleReady && balances.isSuccess && !balances.isFetching;
  const estimate = scheduleReady && schedule.data
    ? estimateLeaveDays(new Date(start).toISOString(), new Date(end).toISOString(), schedule.data.shifts, schedule.data.existing) : undefined;
  // Ước tính khi chỉ tính đơn đã duyệt (đơn chờ cùng ngày làm phần dự kiến ở trên nhỏ đi).
  const alone = scheduleReady && schedule.data && !approval
    ? estimateLeaveDays(new Date(start).toISOString(), new Date(end).toISOString(), schedule.data.shifts, schedule.data.approvedLeaves) : estimate;
  const rows = ready ? balances.data?.flatMap((balance, index) => balance ? [{ key: months[index], balance }] : []) ?? [] : [];
  const monthly = rows.filter(row => row.balance.isQuotaConfigured).map(({ key, balance }) => ({
    label: 'Tháng ' + balance.month + '/' + balance.year,
    limit: balance.maxMonthlyDays, approved: balance.monthlyApprovedDays, pending: balance.monthlyPendingDays,
    remaining: balance.monthlyRemainingDays, requested: estimate?.byMonth[key] ?? 0, alone: alone?.byMonth[key] ?? 0,
  }));
  const yearly = [...new Map(rows.filter(row => row.balance.isQuotaConfigured).map(({ balance }) => [balance.year, balance])).values()]
    .map(balance => ({
      label: 'Năm ' + balance.year,
      limit: balance.maxYearlyDays, approved: balance.yearlyApprovedDays, pending: balance.yearlyPendingDays,
      remaining: balance.yearlyRemainingDays,
      requested: Object.entries(estimate?.byMonth ?? {}).reduce((sum, [key, value]) => sum + (Number(key.slice(0, 4)) === balance.year ? value : 0), 0),
      alone: Object.entries(alone?.byMonth ?? {}).reduce((sum, [key, value]) => sum + (Number(key.slice(0, 4)) === balance.year ? value : 0), 0),
    }));
  // BE (ValidateAgainstQuotaAsync): gửi đơn tính cả phần đang chờ; duyệt chỉ tính phần đã duyệt.
  const over = (row: (typeof monthly)[number], withPending: boolean) => row.limit !== null
    && (withPending ? row.approved + row.pending + row.requested : row.approved + row.alone) > row.limit;
  const exceeds = (row: (typeof monthly)[number]) => over(row, !approval);
  const missing = requireActiveShift && scheduleReady && schedule.data
    ? estimateLeaveDays(new Date(start).toISOString(), new Date(end).toISOString(), schedule.data.activeShifts).days.find(day => day.covered === 0)
    : undefined;
  // Chỉ vượt khi cộng phần đang chờ: cán bộ vẫn bị chặn (BE tính cả đơn chờ) nhưng cần biết nguyên nhân.
  const pendingOnly = !approval && ![...monthly, ...yearly].some(row => over(row, false));
  const warning = missing ? `Ngày ${calendarDate(missing.date)} chưa có ca làm trong khoảng nghỉ.`
    : (yearly.some(exceeds) || monthly.some(exceeds)) && pendingOnly ? 'Không đủ hạn mức do còn đơn đang chờ duyệt.'
    : yearly.some(exceeds) ? 'Không đủ hạn mức nghỉ phép trong năm.'
    : monthly.some(exceeds) ? 'Không đủ hạn mức nghỉ phép trong tháng.' : undefined;
  const scheduledMinutes = scheduleReady && schedule.data ? schedule.data.shifts.reduce((sum, shift) =>
    sum + Math.max(0, Math.min(end, Date.parse(shift.endsAt)) - Math.max(start, Date.parse(shift.startsAt))) / 60000, 0) : 0;
  // Duyệt: hạn mức đủ cho đơn này nhưng không đủ nếu tính cả các đơn khác đang chờ.
  // Số "chờ" của BE đã gồm chính đơn đang duyệt, nên không cộng thêm phần dự kiến.
  const reserved = !warning && approval && [...monthly, ...yearly].some(row => row.limit !== null && row.approved + row.pending > row.limit);
  const overlapsLeave = scheduleReady && Boolean(schedule.data?.activeLeaves.some(leave =>
    Date.parse(leave.startsAt) < end && Date.parse(leave.endsAt) > start));
  const refresh = async () => {
    const results = await Promise.all([schedule.refetch(), balances.refetch()]);
    return results.every(result => result.isSuccess);
  };
  return { valid, estimate, monthly, yearly, warning, reserved, scheduledMinutes, approval, overlapsLeave, scheduleReady, scheduleUnavailable: schedule.isError,
    pendingShiftIds: scheduleReady ? schedule.data?.pendingShiftIds : undefined, refresh,
    loading: valid && (schedule.isPending || balances.isPending || schedule.isFetching || balances.isFetching),
    unavailable: schedule.isError || balances.isError || (ready && rows.length < months.length) };
}

/** Lưới thông tin ngắn (cán bộ, ngày, ca, thời lượng…) dùng chung cho hộp thoại xin nghỉ và duyệt nghỉ. */
export type LeaveFact = [label: string, value: ReactNode, wide?: boolean];
export function LeaveFacts({ rows }: { rows: (LeaveFact | false | undefined)[] }) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
    {rows.filter((row): row is LeaveFact => Boolean(row)).map(([label, value, wide]) => <div key={label} className={`min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <dt className="text-xs text-slate-500">{label}</dt><dd className="break-words font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>)}
  </dl>;
}

/** Một dòng lỗi/cảnh báo đỏ, dùng thay cho khối thông báo dài trong hộp thoại nghỉ phép. */
export function InlineAlert({ children, id }: { children: ReactNode; id?: string }) {
  return <p id={id} role="alert" className="flex items-center gap-2 text-sm text-red-800"><Warning size={16} className="shrink-0" aria-hidden="true" />{children}</p>;
}

/** Số ngày tính vào hạn mức của khoảng đang xét (ước tính theo quy tắc BE), hoặc trạng thái đang tải. */
export const quotaDaysText = (assessment: ReturnType<typeof useLeaveQuotaAssessment>) =>
  assessment.estimate ? days(assessment.estimate.total) : assessment.loading ? 'Đang tính…' : '—';

/**
 * Hạn mức tháng/năm dạng bảng nhỏ và đúng MỘT dòng thông báo: cảnh báo đỏ, hoặc `note` khi yêu cầu hợp lệ.
 * `hideTotal`: hộp thoại đã hiện "Tính vào hạn mức" trong lưới thông tin.
 */
export function LeaveQuotaPreview({ assessment, serverWarning, onQuotaReload, showHours = false, hideTotal = false, note }: {
  assessment: ReturnType<typeof useLeaveQuotaAssessment>; serverWarning?: string; onQuotaReload?: () => void; showHours?: boolean;
  hideTotal?: boolean; note?: string;
}) {
  // BE báo vượt hạn mức: tự tải lại hạn mức (thay nút "Kiểm tra lại hạn mức" đã bỏ) để bảng và nút gửi phản ánh số mới.
  const latest = useRef({ assessment, onQuotaReload });
  latest.current = { assessment, onQuotaReload };
  useEffect(() => {
    if (!serverWarning || !latest.current.onQuotaReload) return;
    void latest.current.assessment.refresh().then(ok => { if (ok) latest.current.onQuotaReload?.(); });
  }, [serverWarning]);
  if (!assessment.valid) return null;
  const { estimate, monthly, yearly, warning, reserved, loading, unavailable } = assessment;
  const message = serverWarning || warning;
  const rows = [...monthly, ...yearly].filter(row => row.limit !== null);
  const line = message ? <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-red-800">
      <p role="alert" className="flex items-center gap-2"><Warning size={16} className="shrink-0" aria-hidden="true" />{message}</p>
    </div>
    : unavailable ? <p role="status" className="text-slate-600">Chưa kiểm tra được hạn mức.</p>
    : reserved ? <p className="text-slate-600">Còn đơn khác đang chờ; hạn mức vẫn đủ để duyệt đơn này.</p>
    : note && !loading ? <p className="text-slate-600">{note}</p> : null;
  // Chưa đặt hạn mức và không có gì để báo: không vẽ khung rỗng.
  if (!rows.length && !line && !loading && (hideTotal || !estimate)) return null;
  return <section aria-label="Hạn mức nghỉ phép dự kiến" className="space-y-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm">
    {!hideTotal && estimate && <p className="font-semibold">Tính vào hạn mức: {days(estimate.total)}{showHours && assessment.scheduledMinutes > 0 ? ` · ${durationText(Math.round(assessment.scheduledMinutes))} theo lịch ca` : ''}</p>}
    {loading && !rows.length && <Skeleton className="h-5 w-full" />}
    {rows.length > 0 && <table className="w-full text-xs tabular-nums">
      <caption className="sr-only">Hạn mức nghỉ phép theo tháng và năm</caption>
      <thead className="text-slate-500"><tr><th scope="col" className="py-1 text-left font-medium">Kỳ</th>
        {['Hạn mức', 'Đã duyệt', 'Chờ duyệt', 'Còn lại'].map(label => <th key={label} scope="col" className="px-1 py-1 text-right font-medium">{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100 text-slate-700">{rows.map(row => <tr key={row.label}>
        <th scope="row" className="py-1 pr-2 text-left font-semibold text-slate-800">{row.label}</th>
        <td className="px-1 py-1 text-right">{days(row.limit!)}</td>
        <td className="px-1 py-1 text-right">{days(row.approved)}</td>
        <td className="px-1 py-1 text-right">{days(row.pending)}</td>
        <td className="px-1 py-1 text-right font-semibold text-slate-900">{row.remaining === null ? '—' : days(row.remaining)}</td>
      </tr>)}</tbody>
    </table>}
    {line}
  </section>;
}
