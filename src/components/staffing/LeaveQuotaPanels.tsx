import { Warning } from '@phosphor-icons/react';
import { Badge, Skeleton } from '@/components/ui';
import { staffingApi } from '@/lib/api/staffing';
import { staffingError } from '@/lib/api/staffingError';
import { formatDays, leaveQuotasApi } from '@/lib/api/leaveQuotas';
import { addCalendarDays } from '@/lib/calendarRules';
import { estimateLeaveDays } from '@/lib/leaveDayEstimate';
import { calendarDate, scheduleDay } from '@/lib/scheduleCalendar';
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

/**
 * Khung "trước khi gửi" trong các form xin nghỉ của cán bộ: số ngày dự kiến theo lịch làm thực tế,
 * hạn mức còn lại từng tháng/năm (BE) và cảnh báo khả năng vượt. Không chặn gửi; BE quyết định.
 */
export function LeaveQuotaPreview({ startsAt, endsAt, serverWarning }: { startsAt?: string; endsAt?: string; serverWarning?: string }) {
  const { user } = useStaffAccess();
  const start = startsAt ? Date.parse(startsAt) : NaN, end = endsAt ? Date.parse(endsAt) : NaN;
  const valid = Number.isFinite(start) && Number.isFinite(end) && end > start && end - start <= 93 * 86400000;
  const firstDay = valid ? scheduleDay(new Date(start).toISOString()) : '';
  const lastDay = valid ? scheduleDay(new Date(end - 1).toISOString()) : '';
  const from = valid ? new Date(Date.parse(`${firstDay}T00:00:00+07:00`)).toISOString() : '';
  const to = valid ? new Date(Date.parse(`${addCalendarDays(lastDay, 1)}T00:00:00+07:00`)).toISOString() : '';
  const shifts = useStaffQuery(['leave-quota-preview', 'shifts', from, to], signal => staffingApi.shifts(from, to, signal), valid);
  const months: string[] = [];
  if (valid) for (let day = firstDay; day <= lastDay; day = addCalendarDays(day, 1)) if (!months.includes(day.slice(0, 7))) months.push(day.slice(0, 7));
  const balances = useStaffQuery(['leave-quota', 'my-months', months.join(',')],
    signal => Promise.all(months.map(m => leaveQuotasApi.my({ year: Number(m.slice(0, 4)), month: Number(m.slice(5, 7)) }, signal))), valid && months.length > 0);
  if (!valid) return null;
  const own = shifts.data?.filter(s => !s.cancelledAtUtc && s.officerId.toLowerCase() === user?.id.toLowerCase())
    .map(s => ({ startsAt: s.startsAtUtc, endsAt: s.endsAtUtc }));
  const estimate = own ? estimateLeaveDays(new Date(start).toISOString(), new Date(end).toISOString(), own) : undefined;
  const configured = balances.data?.filter(b => b.isQuotaConfigured) ?? [];
  const yearTotals = new Map<number, number>();
  for (const [key, value] of Object.entries(estimate?.byMonth ?? {})) {
    const year = Number(key.slice(0, 4));
    yearTotals.set(year, (yearTotals.get(year) ?? 0) + value);
  }

  let warning = serverWarning;
  let remaining: string | undefined;
  if (!warning && estimate && !balances.isError) {
    for (const balance of configured) {
      const { year, month, yearlyRemainingDays, monthlyRemainingDays } = balance;
      const requested = estimate.byMonth[`${year}-${String(month).padStart(2, '0')}`] ?? 0;
      if (yearlyRemainingDays !== null && (yearTotals.get(year) ?? 0) > yearlyRemainingDays) {
        warning = `Số ngày xin nghỉ vượt hạn mức còn lại của năm ${year}.`;
        break;
      }
      if (monthlyRemainingDays !== null && requested > monthlyRemainingDays) {
        warning = monthlyRemainingDays <= 0
          ? `Bạn đã hết hạn mức nghỉ phép tháng ${month}/${year}.`
          : `Bạn xin nghỉ ${days(requested)} nhưng chỉ còn ${days(monthlyRemainingDays)} phép trong tháng ${month}/${year}.`;
        break;
      }
    }
    const monthly = configured[0]?.monthlyRemainingDays;
    if (months.length === 1 && monthly != null) remaining = `Còn ${days(monthly)} phép trong tháng.`;
  }

  const balanceText = remaining ?? (configured.length === 0 ? 'Kỳ nghỉ này chưa áp dụng hạn mức.' : undefined);
  return <section aria-label="Hạn mức nghỉ phép dự kiến" className={`space-y-1 rounded-lg border px-3 py-2.5 text-sm ${warning ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
    <div role="status">
      {estimate ? <p className="font-semibold text-slate-900">Số ngày nghỉ dự kiến tính vào hạn mức: <span className="tabular-nums">{days(estimate.total)}</span></p>
        : shifts.isPending ? <p className="text-slate-600">Đang tính số ngày nghỉ…</p> : null}
      {shifts.isError || balances.isError ? <p className="text-slate-600">Chưa tải đủ dữ liệu hạn mức. Hệ thống sẽ kiểm tra khi nhận đơn.</p>
        : balances.isPending && estimate ? <p className="text-slate-600">Đang tải hạn mức…</p>
        : !warning && estimate && balanceText && <p className="text-slate-600">{balanceText}</p>}
    </div>
    {warning && <p role="alert" className="flex items-start gap-2 text-amber-950"><Warning size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{warning}</p>}
    {estimate && estimate.unscheduled.length > 0 && <p className="text-xs text-slate-700">Chưa có ca làm ngày {calendarDate(estimate.unscheduled[0])}{estimate.unscheduled.length > 1 ? ' và ' + (estimate.unscheduled.length - 1) + ' ngày khác' : ''}.</p>}
  </section>;
}

/** Manager xem nhanh hạn mức của cán bộ khi duyệt đơn (dùng chung dữ liệu GET /leave-quotas/ward). */
export function OfficerQuotaInline({ officerId, at, period }: { officerId: string; at: string; period?: { startsAt: string; endsAt: string } }) {
  const { manager, can } = useStaffAccess();
  const day = Number.isFinite(Date.parse(at)) ? scheduleDay(at) : '';
  const year = Number(day.slice(0, 4)), month = Number(day.slice(5, 7));
  const enabled = manager && can('workflow.staffing.manage') && Boolean(day);
  const query = useStaffQuery(['leave-quota', 'ward', year, month], signal => leaveQuotasApi.ward({ year, month }, signal), enabled);
  // Số ngày của đơn đang xem theo ca thực tế của cán bộ (Manager đọc được ca toàn phường).
  const start = period ? Date.parse(period.startsAt) : NaN, end = period ? Date.parse(period.endsAt) : NaN;
  const ranged = enabled && Number.isFinite(start) && Number.isFinite(end) && end > start && end - start <= 93 * 86400000;
  const from = ranged ? new Date(Date.parse(`${scheduleDay(new Date(start).toISOString())}T00:00:00+07:00`)).toISOString() : '';
  const to = ranged ? new Date(Date.parse(`${addCalendarDays(scheduleDay(new Date(end - 1).toISOString()), 1)}T00:00:00+07:00`)).toISOString() : '';
  const shifts = useStaffQuery(['leave-quota-preview', 'shifts', from, to], signal => staffingApi.shifts(from, to, signal), ranged);
  const estimate = ranged && shifts.data ? estimateLeaveDays(new Date(start).toISOString(), new Date(end).toISOString(),
    shifts.data.filter(s => !s.cancelledAtUtc && s.officerId.toLowerCase() === officerId.toLowerCase()).map(s => ({ startsAt: s.startsAtUtc, endsAt: s.endsAtUtc }))) : undefined;
  if (!enabled) return null;
  if (query.isPending) return <Skeleton className="h-16 rounded-xl" />;
  if (query.isError) return <p className="text-sm text-slate-600">Chưa tải được hạn mức nghỉ phép của cán bộ. {staffingError(query.error)}</p>;
  const row = query.data.officers.find(o => o.officerId.toLowerCase() === officerId.toLowerCase());
  if (!row || !row.isQuotaConfigured) return <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">Năm {year} chưa áp dụng hạn mức nghỉ phép cho cán bộ này.</p>;
  const monthTone = quotaTone(row.maxMonthlyDays, row.monthlyRemainingDays), yearTone = quotaTone(row.maxYearlyDays, row.yearlyRemainingDays);
  return <section aria-label="Hạn mức nghỉ phép của cán bộ" className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
    <h4 className="font-semibold text-slate-900">Hạn mức nghỉ phép của cán bộ</h4>
    {estimate && <p className="tabular-nums text-slate-800">Đơn này tính khoảng <strong>{days(estimate.total)}</strong> theo ca thực tế{estimate.days.some(d => d.weight === 0.5) ? ' (ngày có 2 ca, nghỉ 1 ca tính 0,5 ngày)' : ''}.</p>}
    {([[`Tháng ${month}/${year}`, row.maxMonthlyDays, row.monthlyApprovedDays, row.monthlyPendingDays, row.monthlyRemainingDays, monthTone], [`Năm ${year}`, row.maxYearlyDays, row.yearlyApprovedDays, row.yearlyPendingDays, row.yearlyRemainingDays, yearTone]] as const).map(([label, limit, approved, pending, remaining, tone]) =>
      <p key={label} className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums"><span className="font-medium text-slate-800">{label}</span><span>Hạn mức {limit === null ? '—' : days(limit)}</span><span>Đã duyệt {days(approved)}</span><span>Đang chờ {days(pending)}</span><span>Còn lại {remaining === null ? '—' : days(remaining)}</span><Badge variant={tone.variant}>{tone.label}</Badge></p>)}
    <p className="text-xs text-slate-500">Số đang chờ gồm cả đơn đang xem. Khi duyệt, hệ thống kiểm tra lại hạn mức.</p>
  </section>;
}
