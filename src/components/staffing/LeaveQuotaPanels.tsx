import { useState } from 'react';
import { Info, Warning } from '@phosphor-icons/react';
import { Badge, RefreshButton, Skeleton, ErrorAlert } from '@/components/ui';
import { staffingApi } from '@/lib/api/staffing';
import { staffingError } from '@/lib/api/staffingError';
import { formatDays, leaveQuotasApi, type OfficerQuotaBalance } from '@/lib/api/leaveQuotas';
import { addCalendarDays } from '@/lib/calendarRules';
import { estimateLeaveDays } from '@/lib/leaveDayEstimate';
import { calendarDate, scheduleDay } from '@/lib/scheduleCalendar';
import { vietnamLocal } from '@/lib/staffingValidation';
import { fieldClass, useStaffAccess, useStaffQuery } from './shared';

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

/** Thanh tiến độ: đã duyệt | đang chờ | còn lại, trên nền hạn mức hiệu lực. */
export function QuotaMeter({ title, limit, approved, pending, remaining }: { title: string; limit: number | null; approved: number; pending: number; remaining: number | null }) {
  const tone = quotaTone(limit, remaining);
  const used = approved + pending;
  const scale = Math.max(limit ?? 0, used, 0.0001);
  const pct = (value: number) => `${Math.min(100, (value / scale) * 100)}%`;
  return <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-slate-900">{title}</h4><Badge variant={tone.variant}>{tone.label}</Badge></div>
    <p className="text-2xl font-bold tabular-nums text-slate-950">{remaining === null ? '—' : days(remaining)}<span className="ml-1 text-sm font-normal text-slate-500">còn lại{limit !== null ? ` / ${days(limit)}` : ''}</span></p>
    {limit !== null && <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`Đã duyệt ${days(approved)}, đang chờ duyệt ${days(pending)}, hạn mức ${days(limit)}`}>
      <span className="h-full bg-blue-700" style={{ width: pct(approved) }} />
      <span className="h-full bg-amber-400" style={{ width: pct(pending) }} />
    </div>}
    <dl className="grid grid-cols-3 gap-2 text-xs">
      <div><dt className="flex items-center gap-1 text-slate-500"><span aria-hidden="true" className="size-2 rounded-full bg-blue-700" />Đã duyệt</dt><dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{days(approved)}</dd></div>
      <div><dt className="flex items-center gap-1 text-slate-500"><span aria-hidden="true" className="size-2 rounded-full bg-amber-400" />Đang chờ</dt><dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{days(pending)}</dd></div>
      <div><dt className="flex items-center gap-1 text-slate-500"><span aria-hidden="true" className="size-2 rounded-full bg-slate-300" />Còn lại</dt><dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{remaining === null ? '—' : days(remaining)}</dd></div>
    </dl>
  </div>;
}

export function QuotaMeters({ balance }: { balance: OfficerQuotaBalance }) {
  return <div className="grid gap-3 md:grid-cols-2">
    <QuotaMeter title={`Tháng ${balance.month}/${balance.year}`} limit={balance.maxMonthlyDays} approved={balance.monthlyApprovedDays} pending={balance.monthlyPendingDays} remaining={balance.monthlyRemainingDays} />
    <QuotaMeter title={`Năm ${balance.year}`} limit={balance.maxYearlyDays} approved={balance.yearlyApprovedDays} pending={balance.yearlyPendingDays} remaining={balance.yearlyRemainingDays} />
  </div>;
}

/** "Hạn mức nghỉ phép của tôi" — cán bộ và Manager (GET /leave-quotas/my). */
export function MyLeaveQuotaCard() {
  const { can } = useStaffAccess();
  const now = vietnamPeriodNow();
  const [year, setYear] = useState(now.year);
  const [month, setMonth] = useState(now.month);
  const query = useStaffQuery(['leave-quota', 'my', year, month], signal => leaveQuotasApi.my({ year, month }, signal), can('workflow.staffing.read'));
  const data = query.data;
  return <section className="admin-card min-w-0 space-y-4 p-4 sm:p-5" aria-labelledby="my-leave-quota-heading" aria-busy={query.isFetching}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0"><h2 id="my-leave-quota-heading" className="text-base font-semibold text-slate-950">Hạn mức nghỉ phép của tôi</h2>
        <p className="mt-1 text-sm text-slate-600">Số ngày tính theo ca thực tế: ngày có 2 ca nghỉ 1 ca là 0,5 ngày; nghỉ cả 2 ca hoặc ngày chỉ có 1 ca là 1 ngày. Đơn đang chờ duyệt đã được trừ vào số còn lại.</p></div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="staff-field w-32">Tháng<select className={fieldClass} value={month} onChange={e => setMonth(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Tháng {i + 1}</option>)}</select></label>
        <label className="staff-field w-28">Năm<select className={fieldClass} value={year} onChange={e => setYear(Number(e.target.value))}>{quotaYears(year).map(y => <option key={y} value={y}>{y}</option>)}</select></label>
        <RefreshButton label="Làm mới hạn mức" loading={query.isFetching} onClick={() => void query.refetch()} />
      </div>
    </div>
    {query.isPending ? <div aria-busy="true" aria-label="Đang tải hạn mức" className="grid gap-3 md:grid-cols-2"><Skeleton className="h-36 rounded-xl" /><Skeleton className="h-36 rounded-xl" /></div>
      : query.isError ? <ErrorAlert onRetry={() => void query.refetch()}>{staffingError(query.error)}</ErrorAlert>
      : data && (data.isQuotaConfigured ? <QuotaMeters balance={data} />
        : <p className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"><Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />Năm {data.year} chưa áp dụng hạn mức nghỉ phép. Đã duyệt {days(data.yearlyApprovedDays)}, đang chờ duyệt {days(data.yearlyPendingDays)} trong năm.</p>)}
  </section>;
}

/**
 * Khung "trước khi gửi" trong các form xin nghỉ của cán bộ: số ngày dự kiến theo lịch làm thực tế,
 * hạn mức còn lại từng tháng/năm (BE) và cảnh báo khả năng vượt. Không chặn gửi; BE quyết định.
 */
export function LeaveQuotaPreview({ startsAt, endsAt }: { startsAt?: string; endsAt?: string }) {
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
  if (shifts.isPending || balances.isPending) return <div aria-busy="true" aria-label="Đang tính hạn mức nghỉ phép" className="space-y-2 rounded-xl border border-slate-200 p-3"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>;
  if (shifts.isError || balances.isError) return <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">Chưa tải được hạn mức hoặc lịch làm để ước tính số ngày nghỉ. Bạn vẫn có thể gửi; hệ thống sẽ kiểm tra hạn mức khi nhận đơn.</p>;
  const own = (shifts.data ?? []).filter(s => !s.cancelledAtUtc && s.officerId.toLowerCase() === user?.id.toLowerCase()).map(s => ({ startsAt: s.startsAtUtc, endsAt: s.endsAtUtc }));
  const estimate = estimateLeaveDays(new Date(start).toISOString(), new Date(end).toISOString(), own);
  const rows = balances.data ?? [];
  const configured = rows.filter(b => b.isQuotaConfigured);
  const monthOver = configured.filter(b => b.monthlyRemainingDays !== null && (estimate.byMonth[`${b.year}-${String(b.month).padStart(2, '0')}`] ?? 0) > b.monthlyRemainingDays);
  const yearTotals = new Map<number, number>();
  Object.entries(estimate.byMonth).forEach(([key, value]) => yearTotals.set(Number(key.slice(0, 4)), (yearTotals.get(Number(key.slice(0, 4))) ?? 0) + value));
  const yearOver = [...new Map(configured.map(b => [b.year, b])).values()].filter(b => b.yearlyRemainingDays !== null && (yearTotals.get(b.year) ?? 0) > b.yearlyRemainingDays);
  const over = monthOver.length > 0 || yearOver.length > 0;
  return <section aria-label="Hạn mức nghỉ phép dự kiến" className={`space-y-3 rounded-xl border p-3 text-sm sm:p-4 ${over ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
    <p className="font-semibold text-slate-900">Số ngày nghỉ dự kiến tính vào hạn mức: <span className="tabular-nums">{days(estimate.total)}</span></p>
    {estimate.days.length > 0 && <details className="text-xs text-slate-600"><summary className="cursor-pointer font-medium text-slate-700">Cách tính theo từng ngày</summary>
      <ul className="mt-2 space-y-1">{estimate.days.map(d => <li key={d.date} className="tabular-nums">{calendarDate(d.date)}: {d.shifts ? `${d.shifts} ca làm, nghỉ ${d.covered} ca` : 'chưa có ca làm'} → {days(d.weight)}</li>)}</ul>
    </details>}
    {configured.length > 0 ? <ul className="space-y-1 text-slate-700">{configured.map(b => <li key={`${b.year}-${b.month}`} className="tabular-nums">
      Còn lại tháng {b.month}/{b.year}: <strong>{b.monthlyRemainingDays === null ? '—' : days(b.monthlyRemainingDays)}</strong> · năm {b.year}: <strong>{b.yearlyRemainingDays === null ? '—' : days(b.yearlyRemainingDays)}</strong>
      <span className="text-slate-500"> (đã duyệt {days(b.monthlyApprovedDays)}, đang chờ {days(b.monthlyPendingDays)} trong tháng)</span></li>)}</ul>
      : <p className="text-slate-600">Kỳ nghỉ này chưa áp dụng hạn mức nghỉ phép.</p>}
    {over && <p role="alert" className="flex gap-2 font-medium text-amber-950"><Warning size={18} className="mt-0.5 shrink-0" aria-hidden="true" />Đơn này có thể vượt hạn mức {[...monthOver.map(b => `tháng ${b.month}/${b.year}`), ...yearOver.map(b => `năm ${b.year}`)].join(', ')}. Hệ thống sẽ từ chối nếu tổng ngày nghỉ (đã duyệt + đang chờ + đơn này) vượt hạn mức.</p>}
    {estimate.unscheduled.length > 0 && <p className="flex gap-2 text-amber-950"><Warning size={18} className="mt-0.5 shrink-0" aria-hidden="true" />Chưa có ca làm ngày {estimate.unscheduled.map(calendarDate).join(', ')}. Hệ thống chỉ nhận đơn nghỉ vào ngày đã có lịch làm.</p>}
    <p className="text-xs text-slate-500">Số liệu dự kiến theo lịch làm hiện tại. Hệ thống tính chính thức khi bạn gửi đơn.</p>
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
