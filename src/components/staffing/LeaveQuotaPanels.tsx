import { Warning } from '@phosphor-icons/react';
import { useState } from 'react';
import { Button, Skeleton } from '@/components/ui';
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
  const rows = ready ? balances.data?.flatMap((balance, index) => balance ? [{ key: months[index], balance }] : []) ?? [] : [];
  const monthly = rows.filter(row => row.balance.isQuotaConfigured).map(({ key, balance }) => ({
    label: 'Tháng ' + balance.month + '/' + balance.year,
    limit: balance.maxMonthlyDays, approved: balance.monthlyApprovedDays, pending: balance.monthlyPendingDays,
    remaining: balance.monthlyRemainingDays, requested: estimate?.byMonth[key] ?? 0,
  }));
  const yearly = [...new Map(rows.filter(row => row.balance.isQuotaConfigured).map(({ balance }) => [balance.year, balance])).values()]
    .map(balance => ({
      label: 'Năm ' + balance.year,
      limit: balance.maxYearlyDays, approved: balance.yearlyApprovedDays, pending: balance.yearlyPendingDays,
      remaining: balance.yearlyRemainingDays,
      requested: Object.entries(estimate?.byMonth ?? {}).reduce((sum, [key, value]) => sum + (Number(key.slice(0, 4)) === balance.year ? value : 0), 0),
    }));
  const exceeds = (row: (typeof monthly)[number]) => row.limit !== null
    && row.approved + (approval ? 0 : row.pending) + row.requested > row.limit;
  const missing = requireActiveShift && scheduleReady && schedule.data
    ? estimateLeaveDays(new Date(start).toISOString(), new Date(end).toISOString(), schedule.data.activeShifts).days.find(day => day.covered === 0)
    : undefined;
  const warning = missing ? `Ngày ${calendarDate(missing.date)} chưa có ca làm trong khoảng nghỉ.`
    : yearly.some(exceeds) ? 'Không đủ hạn mức nghỉ phép trong năm.'
    : monthly.some(exceeds) ? 'Không đủ hạn mức nghỉ phép trong tháng.' : undefined;
  const scheduledMinutes = scheduleReady && schedule.data ? schedule.data.shifts.reduce((sum, shift) =>
    sum + Math.max(0, Math.min(end, Date.parse(shift.endsAt)) - Math.max(start, Date.parse(shift.startsAt))) / 60000, 0) : 0;
  const reserved = !warning && approval && [...monthly, ...yearly].some(row =>
    row.limit !== null && row.remaining === 0 && row.pending > 0);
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

export function LeaveQuotaPreview({ assessment, serverWarning, onQuotaReload, showHours = false }: {
  assessment: ReturnType<typeof useLeaveQuotaAssessment>; serverWarning?: string; onQuotaReload?: () => void; showHours?: boolean;
}) {
  const [reloadFailed, setReloadFailed] = useState(false);
  if (!assessment.valid) return null;
  const { estimate, monthly, yearly, warning, reserved, loading, unavailable } = assessment;
  const message = serverWarning || warning;
  return <section aria-label="Hạn mức nghỉ phép dự kiến" className="space-y-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm">
    {estimate && <p className="font-semibold">Tính vào hạn mức: {days(estimate.total)}{showHours && assessment.scheduledMinutes > 0 ? ` · ${durationText(Math.round(assessment.scheduledMinutes))} theo lịch ca` : ''}</p>}
    {loading && <Skeleton className="h-5 w-full" />}
    {unavailable && <p role="status" className="text-slate-600">Chưa kiểm tra được hạn mức.</p>}
    {[...monthly, ...yearly].filter(row => row.limit !== null).map(row => <div key={row.label} className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-slate-600">
      <span className="font-semibold text-slate-800">{row.label}</span><span>Hạn mức {days(row.limit!)}</span>
      <span>Đã duyệt {days(row.approved)}</span><span>Chờ {days(row.pending)}</span>
      {row.remaining !== null && <span className="font-medium text-slate-800">{assessment.approval ? `Còn ${days(row.remaining)}` : `Bạn còn ${days(row.remaining)} phép trong ${row.label.startsWith('Tháng') ? 'tháng' : 'năm'}.`}</span>}
    </div>)}
    {reserved && !message && <p className="text-slate-600">Phần đang chờ chưa trừ vào hạn mức khi duyệt đơn này.</p>}
    {message && <p role="alert" className="flex items-center gap-2 text-red-800"><Warning size={16} className="shrink-0" aria-hidden="true" />{message}</p>}
    {message && onQuotaReload && <Button type="button" size="small" variant="outline" disabled={loading}
      onClick={() => void assessment.refresh().then(ok => { setReloadFailed(!ok); if (ok) onQuotaReload(); })}>Kiểm tra lại hạn mức</Button>}
    {reloadFailed && !loading && <p role="status" className="text-slate-600">Chưa tải lại được hạn mức.</p>}
  </section>;
}

