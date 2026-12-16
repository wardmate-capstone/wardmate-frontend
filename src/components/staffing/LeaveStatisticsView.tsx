import { useState } from 'react';
import axios from 'axios';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, EmptyState, ErrorAlert, Pagination, RefreshButton, StatGridSkeleton } from '@/components/ui';
import { CalendarDays, ClipboardCheck, Clock3 } from 'lucide-react';
import { ChartDataTable, ChartTooltip, StatTile, axisTick, chartColors } from '@/components/analytics/chartKit';
import { staffingApi } from '@/lib/api/staffing';
import { leaveQuotasApi, type OfficerQuotaBalance } from '@/lib/api/leaveQuotas';
import { vietnamLocal } from '@/lib/staffingValidation';
import { fieldClass, StaffHeading, useStaffAccess, useStaffDirectory, useStaffQuery } from './shared';
import { LeaveDaysTable, loadLeaveDays, sumLeaveHours } from './LeaveDaysTable';
import { useClientPagination } from '@/hooks/useClientPagination';

const amount = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

function statisticsError(error: unknown): string {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status === 400) return 'Kỳ thống kê không hợp lệ. Chọn năm từ 2000 đến 2100 và tháng từ 1 đến 12.';
  if (status === 403) return 'Bạn không có quyền xem thống kê nghỉ phép này.';
  if (status === 404) return 'Không tìm thấy cán bộ thuộc phường. Chọn lại cán bộ hoặc xem tất cả cán bộ.';
  if (status === 503) return 'Tạm thời không thể tải dữ liệu cán bộ. Vui lòng thử lại.';
  return 'Chưa tải được thống kê nghỉ phép. Vui lòng thử lại.';
}

export function LeaveStatisticsView() {
  const { manager, officer, can } = useStaffAccess();
  const now = vietnamLocal(new Date().toISOString());
  const currentYear = Number(now.slice(0, 4));
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState<number | undefined>(Number(now.slice(5, 7)));
  const [officerId, setOfficerId] = useState('');
  const [metric, setMetric] = useState<'approvedHours' | 'approvedDays'>('approvedHours');
  const directory = useStaffDirectory(manager);
  const officers = (directory.data ?? []).filter(o => o.roles.includes('FRONT_DESK_OFFICER') && !o.roles.includes('MANAGER'));
  // Cán bộ không bao giờ gửi officerId (BE tự giới hạn về chính mình); Manager bỏ trống = tất cả cán bộ.
  const target = manager && officerId ? officerId : undefined;
  const scope = [year, month ?? 'year', target ?? 'all'] as const;
  const canRead = can('workflow.staffing.read');
  const query = useStaffQuery(['leave-statistics', ...scope],
    signal => staffingApi.leaveStatistics({ year, month, officerId: target }, signal), canRead);
  const daysQuery = useStaffQuery(['leave-statistics-days', ...scope],
    signal => loadLeaveDays(year, month, target, signal), canRead);
  const quotaMonth = month ?? 1;
  // Quản lý: một lần gọi hạn mức phường cho cả bảng theo cán bộ và dải hạn mức của cán bộ đang chọn.
  const readWardQuota = manager && can('workflow.staffing.manage');
  const wardQuota = useStaffQuery(['leave-quota', 'ward', year, quotaMonth], signal => leaveQuotasApi.ward({ year, month: quotaMonth }, signal), readWardQuota);
  const myQuota = useStaffQuery(['leave-quota', 'my', year, quotaMonth], signal => leaveQuotasApi.my({ year, month: quotaMonth }, signal), officer && canRead);
  const refresh = () => void Promise.all([query.refetch(), daysQuery.refetch(), readWardQuota ? wardQuota.refetch() : undefined, officer ? myQuota.refetch() : undefined]);
  const quotaValues = (row?: OfficerQuotaBalance) => row ? (month
    ? [row.maxMonthlyDays, row.monthlyApprovedDays, row.monthlyPendingDays, row.monthlyRemainingDays]
    : [row.maxYearlyDays, row.yearlyApprovedDays, row.yearlyPendingDays, row.yearlyRemainingDays]) : [null, null, null, null];
  const quotaByOfficer = new Map((wardQuota.isError ? [] : wardQuota.data?.officers ?? []).map(row => [row.officerId.toLowerCase(), row]));
  const name = (id: string, fullName?: string | null) => {
    const person = directory.data?.find(o => o.id.toLowerCase() === id.toLowerCase());
    return fullName?.trim() || person?.fullName?.trim() || person?.username || id;
  };
  const years = [...new Set([currentYear - 2, currentYear - 1, currentYear, currentYear + 1, year])].filter(y => y >= 2000 && y <= 2100).sort((a, b) => a - b);
  const data = query.data;
  const period = month ? `tháng ${month}/${year}` : `năm ${year}`;
  const details = daysQuery.isError ? undefined : daysQuery.data;
  const rows = details?.rows;
  const totals = data?.totals;
  const hours = rows && (rows.length || !totals?.approvedRequests) ? sumLeaveHours(rows) : undefined;
  // Chỉ giữ "Ngày còn lại" của hạn mức, gộp vào hàng tổng hợp phía trên (cán bộ tự xem hoặc Manager chọn một cán bộ).
  const showRemaining = officer || Boolean(target);
  const remaining = showRemaining ? quotaValues(officer ? (myQuota.isError ? undefined : myQuota.data) : quotaByOfficer.get(target!.toLowerCase()))[3] : undefined;
  const months = data?.monthlyBreakdown.map(item => {
    const monthRows = rows?.filter(row => Number(row.date.slice(5, 7)) === item.month);
    return { ...item, approvedHours: monthRows && (monthRows.length || !item.approvedRequests) ? sumLeaveHours(monthRows) : null };
  }).sort((a, b) => a.month - b.month) ?? [];
  // Bảng theo cán bộ: mọi số ngày lấy từ cùng một nguồn (hạn mức phường của BE) để các cột khớp nhau.
  const quotaRows = wardQuota.data && !wardQuota.isError ? wardQuota.data.officers.map(row => {
    const [limit, approved, pending, remaining] = quotaValues(row);
    return { id: row.officerId, name: name(row.officerId, row.fullName), limit, approved, pending, remaining };
  }) : data?.byOfficer.map(row => ({ id: row.officerId, name: name(row.officerId, row.fullName), limit: null, approved: row.approvedDays, pending: null, remaining: null }));
  const officerRows = manager && !target ? [...(quotaRows ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'vi')) : [];
  const officerPager = useClientPagination(officerRows, 10, scope.join('/'));
  const selectOfficer = (id: string) => setOfficerId(officers.find(o => o.id.toLowerCase() === id.toLowerCase())?.id ?? id);
  const metricLabel = metric === 'approvedHours' ? 'Giờ nghỉ đã duyệt' : 'Ngày nghỉ đã duyệt';

  if (!canRead) return <p role="alert">Bạn không có quyền xem thống kê nghỉ phép.</p>;
  return <div className={officer ? 'min-w-0 space-y-6' : 'space-y-5'}>
    {officer ? <div>
      <h1 className="text-2xl font-semibold text-slate-950">Thống kê nghỉ phép</h1>
    </div> : <StaffHeading title="Thống kê nghỉ phép" description="Ngày nghỉ và hạn mức theo từng cán bộ." />}
    <div className="staff-filter"><div className={officer ? 'staff-filter-fields gap-3' : 'staff-filter-fields'}>
      <label>Năm<select className={fieldClass} value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
      <label>Kỳ thống kê<select className={fieldClass} value={month ?? ''} onChange={e => setMonth(e.target.value ? Number(e.target.value) : undefined)}><option value="">Cả năm</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Tháng {i + 1}</option>)}</select></label>
      {manager && <label>Cán bộ<select className={fieldClass} value={officerId} disabled={directory.isPending && !directory.isError} onChange={e => setOfficerId(e.target.value)}><option value="">Tất cả cán bộ</option>{officerId && !officers.some(o => o.id === officerId) && <option value={officerId}>{name(officerId, data?.byOfficer.find(row => row.officerId.toLowerCase() === officerId.toLowerCase())?.fullName)}</option>}{officers.map(o => <option key={o.id} value={o.id}>{o.fullName || o.username}{o.isActive ? '' : ' (ngừng hoạt động)'}</option>)}</select></label>}
      <RefreshButton label="Làm mới thống kê" loading={query.isFetching || daysQuery.isFetching || wardQuota.isFetching || myQuota.isFetching} onClick={refresh} />
    </div>{manager && directory.isError && <p className="staff-hint">Chưa tải được danh bạ cán bộ; vẫn xem được thống kê tất cả cán bộ.</p>}</div>

    {query.isPending ? <StatGridSkeleton count={officer ? 3 : 4} />
      : query.isError ? <ErrorAlert onRetry={() => void query.refetch()}>{statisticsError(query.error)}</ErrorAlert>
      : data && <div className={`space-y-5 transition-opacity ${query.isFetching ? 'opacity-60' : ''}`} aria-busy={query.isFetching || daysQuery.isFetching}>
        <section aria-label={`Tổng hợp nghỉ phép ${period}`} className="space-y-3">
          <dl className={officer ? `grid gap-3 min-[480px]:grid-cols-2 ${showRemaining ? 'md:grid-cols-4' : 'md:grid-cols-3'}` : `grid gap-4 sm:grid-cols-2 ${showRemaining ? 'lg:grid-cols-3 xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
            {!officer && <StatTile label="Tổng số đơn nghỉ" value={totals ? amount(totals.totalRequests) : '—'} hint={period} />}
            <StatTile label="Đơn đã duyệt" value={totals ? amount(totals.approvedRequests) : '—'} tone="green" icon={officer && <ClipboardCheck size={19} />} />
            <StatTile label="Ngày nghỉ đã duyệt" value={totals ? amount(totals.approvedDays) : '—'} hint="ngày" icon={officer && <CalendarDays size={19} />} />
            <StatTile label="Giờ nghỉ đã duyệt" value={hours === undefined ? '—' : amount(hours)} hint="giờ" icon={officer && <Clock3 size={19} />} />
            {showRemaining && <StatTile label="Ngày còn lại" value={remaining == null ? '—' : amount(remaining)} hint="ngày trong hạn mức" icon={officer && <CalendarDays size={19} />} />}
          </dl>
          {officer && !!details?.cancelledShiftLeaves && <p className="staff-hint">{details.cancelledShiftLeaves} yêu cầu nghỉ theo ca đã duyệt có đơn nghỉ liên kết đã hủy.</p>}
          {!!details?.unverifiedShiftLeaves && <p className="staff-hint">Chưa xác minh được đơn nghỉ liên kết của {details.unverifiedShiftLeaves} yêu cầu nghỉ theo ca. Các đơn này chưa được tính.</p>}
          {rows?.some(row => row.missingSchedule) && <p className="staff-hint">Tổng giờ chưa gồm những ngày nghỉ trọn ngày thiếu lịch ca.</p>}
        </section>
        {manager && !target && officerRows.length > 0 && <section className="admin-card min-w-0 overflow-hidden" aria-labelledby="leave-officer-heading">
          <h2 id="leave-officer-heading" className="px-4 pt-4 text-base font-semibold text-slate-950 sm:px-5">Theo cán bộ</h2>
          <div className="mt-3 overflow-x-auto" role="region" aria-label="Hạn mức và ngày nghỉ theo cán bộ" tabIndex={0}>
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">Hạn mức và ngày nghỉ theo cán bộ, {period}</caption>
              <thead className="bg-slate-50 text-xs text-slate-600"><tr>
                {['Cán bộ', 'Hạn mức', 'Đã nghỉ', 'Chờ duyệt', 'Còn lại', 'Thao tác'].map((label, i) => <th key={label} scope="col" className={`px-4 py-3 font-semibold ${i > 0 && i < 5 ? 'text-right' : ''}`}>{label}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">{officerPager.pageItems.map(row => <tr key={row.id} className="hover:bg-slate-50">
                <th scope="row" className="max-w-56 break-words px-4 py-3 font-semibold">{row.name}</th>
                {[row.limit, row.approved, row.pending, row.remaining].map((value, i) => <td key={i} className={`px-4 py-3 text-right ${i === 3 ? 'font-semibold' : ''}`}>{value === null ? '—' : amount(value)}</td>)}
                <td className="px-4 py-3"><Button size="small" variant="outline" aria-label={`Xem ngày nghỉ của ${row.name}`} onClick={() => selectOfficer(row.id)}>Xem ngày nghỉ</Button></td>
              </tr>)}</tbody>
            </table>
          </div>
          {officerPager.paged && <Pagination className="border-t border-slate-100 px-4 py-3" page={officerPager.page} total={officerPager.total} pageSize={officerPager.pageSize} onPageChange={officerPager.setPage} unit="cán bộ" label="Phân trang thống kê theo cán bộ" />}
        </section>}
        {!(manager && !target && officerRows.length > 0) && <LeaveDaysTable key={scope.join('/')} query={daysQuery} period={period} showSummary={!officer} approvedDays={totals?.approvedDays}
          officerName={manager && !target ? id => name(id, data.byOfficer.find(person => person.officerId.toLowerCase() === id)?.fullName) : undefined} />}
        {totals?.totalRequests === 0 && !details?.unverifiedShiftLeaves && (!officer || !query.isFetching) && <EmptyState title={`Chưa có đơn nghỉ trong ${period}.`}
          description={officer ? 'Chọn kỳ khác để xem thống kê.' : 'Chọn kỳ hoặc cán bộ khác để xem thống kê.'} />}

        {data.month === null && months.length > 0 && totals && totals.totalRequests > 0 && <section className="admin-card min-w-0 space-y-3 p-4 sm:p-5" aria-labelledby="leave-stats-chart">
          <div className="flex flex-wrap items-center justify-between gap-3"><h3 id="leave-stats-chart" className="font-bold">{metricLabel} theo tháng năm {year}</h3>
            <div className={officer ? 'flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1' : 'flex gap-2'} role="group" aria-label="Chỉ số biểu đồ">{([['approvedHours', 'Giờ nghỉ'], ['approvedDays', 'Ngày nghỉ']] as const).map(([value, label]) => <Button key={value} size="small" variant={officer ? 'ghost' : metric === value ? 'primary' : 'outline'}
              className={officer ? 'font-medium hover:text-slate-900 aria-pressed:bg-white aria-pressed:font-semibold aria-pressed:text-slate-950' : undefined}
              aria-pressed={metric === value} onClick={() => setMetric(value)}>{label}</Button>)}</div></div>
          <div className="h-64 min-w-0" role="img" aria-label={`Biểu đồ cột ${metricLabel.toLowerCase()} từ tháng 1 đến tháng 12 năm ${year}`}>
            {metric === 'approvedHours' && !rows ? <p className="text-sm text-slate-600">Chưa có dữ liệu giờ nghỉ.</p> : <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months.map(m => ({ name: `T${m.month}`, month: m.month, value: m[metric] }))} margin={{ top: 8, right: 8, left: 0, bottom: 4 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke={chartColors.grid} />
                <XAxis dataKey="name" tick={axisTick} tickLine={false} axisLine={{ stroke: chartColors.axis }} />
                <YAxis allowDecimals width={40} tick={axisTick} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} content={<ChartTooltip labelFormatter={label => `Tháng ${label.slice(1)}/${year}`} valueSuffix={metric === 'approvedHours' ? ' giờ' : ' ngày'} />} />
                <Bar dataKey="value" name={metricLabel} fill={chartColors.series1} maxBarSize={32} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>}
          </div>
          <ChartDataTable caption={`Thống kê nghỉ phép theo tháng năm ${year}`} columns={['Tháng', 'Tổng đơn', 'Đã duyệt', 'Chờ duyệt', 'Từ chối', 'Đã hủy', 'Ngày nghỉ', 'Giờ nghỉ']}
            rows={months.map(m => [`Tháng ${m.month}`, m.totalRequests, m.approvedRequests, m.pendingRequests, m.rejectedRequests, m.cancelledRequests, amount(m.approvedDays), m.approvedHours === null ? '—' : amount(m.approvedHours)])} />
        </section>}

      </div>}
  </div>;
}
