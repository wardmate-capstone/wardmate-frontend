import { useState } from 'react';
import axios from 'axios';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, EmptyState, ErrorAlert, Pagination, RefreshButton, StatGridSkeleton } from '@/components/ui';
import { CalendarDays, ClipboardCheck, Clock3 } from 'lucide-react';
import { ChartDataTable, ChartTooltip, StatTile, axisTick, chartColors } from '@/components/analytics/chartKit';
import { staffingApi, type LeaveStatisticsTotals } from '@/lib/api/staffing';
import { staffingError } from '@/lib/api/staffingError';
import { vietnamLocal } from '@/lib/staffingValidation';
import { fieldClass, StaffHeading, useStaffAccess, useStaffDirectory, useStaffQuery } from './shared';
import { LeaveDaysTable, loadLeaveDays } from './LeaveDaysTable';
import { useClientPagination } from '@/hooks/useClientPagination';

// Các thẻ và biểu đồ dùng nguyên số tổng hợp của GET /api/v1/staffing/leaves/statistics.
const amount = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

function statisticsError(error: unknown): string {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status === 400) return 'Kỳ thống kê không hợp lệ. Chọn năm từ 2000 đến 2100 và tháng từ 1 đến 12.';
  if (status === 403) return 'Bạn không có quyền xem thống kê nghỉ phép này.';
  if (status === 404) return 'Không tìm thấy cán bộ thuộc phường. Chọn lại cán bộ hoặc xem tất cả cán bộ.';
  if (status === 503) return 'Tạm thời không thể tải dữ liệu cán bộ. Vui lòng thử lại.';
  return staffingError(error);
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
  const refresh = () => void Promise.all([query.refetch(), daysQuery.refetch()]);
  const name = (id: string, fullName?: string | null) => {
    const person = directory.data?.find(o => o.id.toLowerCase() === id.toLowerCase());
    return fullName?.trim() || person?.fullName?.trim() || person?.username || id;
  };
  const years = [...new Set([currentYear - 2, currentYear - 1, currentYear, currentYear + 1, year])].filter(y => y >= 2000 && y <= 2100).sort((a, b) => a - b);
  const data = query.data;
  const period = month ? `tháng ${month}/${year}` : `năm ${year}`;
  const months = [...(data?.monthlyBreakdown ?? [])].sort((a, b) => a.month - b.month);
  const officerPager = useClientPagination(data?.byOfficer ?? [], 10, scope.join(':'));
  const metricLabel = metric === 'approvedHours' ? 'Giờ nghỉ đã duyệt' : 'Ngày nghỉ đã duyệt';

  if (!canRead) return <p role="alert">Bạn không có quyền xem thống kê nghỉ phép.</p>;
  return <div className={officer ? 'min-w-0 space-y-6' : 'space-y-5'}>
    {officer ? <div>
      <h1 className="text-2xl font-semibold text-slate-950">Thống kê nghỉ phép</h1>
      <p className="mt-1 text-sm text-slate-600">Số liệu gồm đơn nghỉ phép và yêu cầu nghỉ theo ca, tính theo giờ Việt Nam.</p>
    </div> : <StaffHeading title="Thống kê nghỉ phép" description="Theo dõi và tổng hợp tình hình nghỉ phép theo tháng và năm. Số liệu gồm cả đơn nghỉ phép và yêu cầu nghỉ theo ca, tính theo giờ Việt Nam." />}
    <div className="staff-filter"><div className={officer ? 'staff-filter-fields gap-3' : 'staff-filter-fields'}>
      <label>Năm<select className={fieldClass} value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
      <label>Kỳ thống kê<select className={fieldClass} value={month ?? ''} onChange={e => setMonth(e.target.value ? Number(e.target.value) : undefined)}><option value="">Cả năm</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Tháng {i + 1}</option>)}</select></label>
      {manager && <label>Cán bộ<select className={fieldClass} value={officerId} disabled={directory.isPending && !directory.isError} onChange={e => setOfficerId(e.target.value)}><option value="">Tất cả cán bộ</option>{officers.map(o => <option key={o.id} value={o.id}>{o.fullName || o.username}{o.isActive ? '' : ' (ngừng hoạt động)'}</option>)}</select></label>}
      <RefreshButton label="Làm mới thống kê" loading={query.isFetching || daysQuery.isFetching} onClick={refresh} />
    </div>{manager && directory.isError && <p className="staff-hint">Chưa tải được danh bạ cán bộ; vẫn xem được thống kê tất cả cán bộ.</p>}</div>

    {query.isPending ? <StatGridSkeleton count={officer ? 3 : 4} />
      : query.isError ? <ErrorAlert onRetry={() => void query.refetch()}>{statisticsError(query.error)}</ErrorAlert>
      : data && <div className={`space-y-5 transition-opacity ${query.isFetching ? 'opacity-60' : ''}`} aria-busy={query.isFetching}>
        <section aria-label={`Tổng hợp nghỉ phép ${period}`} className="space-y-3">
          <dl className={officer ? 'grid gap-3 min-[480px]:grid-cols-2 md:grid-cols-3' : 'grid gap-4 sm:grid-cols-2 xl:grid-cols-4'}>
            {!officer && <StatTile label="Tổng số yêu cầu" value={amount(data.totals.totalRequests)} hint={period} />}
            <StatTile label="Đơn đã duyệt" value={amount(data.totals.approvedRequests)} tone="green" icon={officer && <ClipboardCheck size={19} />} />
            <StatTile label="Ngày nghỉ đã duyệt" value={amount(data.totals.approvedDays)} hint="ngày" icon={officer && <CalendarDays size={19} />} />
            <StatTile label="Giờ nghỉ đã duyệt" value={amount(data.totals.approvedHours)} hint="giờ" icon={officer && <Clock3 size={19} />} />
          </dl>
          <SecondaryCounts totals={data.totals} personal={officer} />
        </section>
        <LeaveDaysTable key={scope.join('/')} query={daysQuery} period={period} approvedDays={data.totals.approvedDays}
          officerName={manager && !target ? id => name(id, data.byOfficer.find(person => person.officerId.toLowerCase() === id)?.fullName) : undefined} />
        {!data.totals.totalRequests && (!officer || !query.isFetching) && <EmptyState title={`Chưa có đơn nghỉ trong ${period}.`}
          description={officer ? 'Chọn kỳ khác để xem thống kê.' : 'Chọn kỳ hoặc cán bộ khác để xem thống kê.'} />}

        {(!officer || month === undefined) && data.month === null && months.length > 0 && data.totals.totalRequests > 0 && <section className="admin-card min-w-0 space-y-3 p-4 sm:p-5" aria-labelledby="leave-stats-chart">
          <div className="flex flex-wrap items-center justify-between gap-3"><h3 id="leave-stats-chart" className="font-bold">{metricLabel} theo tháng năm {year}</h3>
            <div className={officer ? 'flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1' : 'flex gap-2'} role="group" aria-label="Chỉ số biểu đồ">{([['approvedHours', 'Giờ nghỉ'], ['approvedDays', 'Ngày nghỉ']] as const).map(([value, label]) => <Button key={value} size="small" variant={officer ? 'ghost' : metric === value ? 'primary' : 'outline'}
              className={officer ? 'font-medium hover:text-slate-900 aria-pressed:bg-white aria-pressed:font-semibold aria-pressed:text-slate-950' : undefined}
              aria-pressed={metric === value} onClick={() => setMetric(value)}>{label}</Button>)}</div></div>
          <div className="h-64 min-w-0" role="img" aria-label={`Biểu đồ cột ${metricLabel.toLowerCase()} từ tháng 1 đến tháng 12 năm ${year}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months.map(m => ({ name: `T${m.month}`, month: m.month, value: m[metric] }))} margin={{ top: 8, right: 8, left: 0, bottom: 4 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke={chartColors.grid} />
                <XAxis dataKey="name" tick={axisTick} tickLine={false} axisLine={{ stroke: chartColors.axis }} />
                <YAxis allowDecimals width={40} tick={axisTick} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} content={<ChartTooltip labelFormatter={label => `Tháng ${label.slice(1)}/${year}`} valueSuffix={metric === 'approvedHours' ? ' giờ' : ' ngày'} />} />
                <Bar dataKey="value" name={metricLabel} fill={chartColors.series1} maxBarSize={32} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ChartDataTable caption={`Thống kê nghỉ phép theo tháng năm ${year}`} columns={['Tháng', 'Tổng đơn', 'Đã duyệt', 'Chờ duyệt', 'Từ chối', 'Đã hủy', 'Ngày nghỉ', 'Giờ nghỉ']}
            rows={months.map(m => [`Tháng ${m.month}`, m.totalRequests, m.approvedRequests, m.pendingRequests, m.rejectedRequests, m.cancelledRequests, amount(m.approvedDays), amount(m.approvedHours)])} />
        </section>}

        {manager && !target && <section className="admin-card overflow-hidden" aria-labelledby="leave-stats-officers">
          <h3 id="leave-stats-officers" className="border-b border-slate-100 px-4 py-3 font-bold sm:px-5">Chi tiết theo cán bộ · {period}</h3>
          {data.byOfficer.length ? <div className="overflow-x-auto" role="region" aria-label="Bảng thống kê theo cán bộ, cuộn ngang trên màn hình nhỏ" tabIndex={0}>
            <table className="w-full min-w-[56rem] text-left text-sm">
              <caption className="sr-only">Thống kê nghỉ phép theo cán bộ {period}</caption>
              <thead className="bg-slate-50 text-xs text-slate-500"><tr>{['STT', 'Họ và tên', 'Tổng số đơn', 'Chờ duyệt', 'Đã duyệt', 'Từ chối', 'Đã hủy', 'Ngày nghỉ đã duyệt', 'Giờ nghỉ đã duyệt'].map((label, i) => <th key={label} scope="col" className={`px-4 py-2.5 font-semibold ${i > 1 ? 'text-right' : ''}`}>{label}</th>)}</tr></thead>
              <tbody>{officerPager.pageItems.map((row, i) => <tr key={row.officerId} className="border-t border-slate-100">
                <td className="px-4 py-2.5 tabular-nums text-slate-500">{officerPager.offset + i + 1}</td>
                <th scope="row" className="px-4 py-2.5 font-semibold text-slate-900"><span className="break-all">{name(row.officerId, row.fullName)}</span></th>
                {[row.totalRequests, row.pendingRequests, row.approvedRequests, row.rejectedRequests, row.cancelledRequests, row.approvedDays, row.approvedHours].map((value, j) => <td key={j} className="px-4 py-2.5 text-right tabular-nums">{amount(value)}</td>)}
              </tr>)}</tbody>
            </table>
          </div> : <p className="px-4 py-6 text-sm text-slate-500 sm:px-5">Chưa có cán bộ trong phường để thống kê.</p>}
          {officerPager.paged && <div className="border-t border-slate-100 px-4 py-3"><Pagination page={officerPager.page} total={officerPager.total} pageSize={officerPager.pageSize} onPageChange={officerPager.setPage} unit="cán bộ" label="Phân trang thống kê theo cán bộ" /></div>}
        </section>}
      </div>}
  </div>;
}

function SecondaryCounts({ totals, personal }: { totals: LeaveStatisticsTotals; personal: boolean }) {
  return <dl className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
    {personal && <div className="flex items-baseline gap-2"><dt className="text-slate-500">Tổng số yêu cầu</dt><dd className="font-semibold tabular-nums text-slate-900">{amount(totals.totalRequests)}</dd></div>}
    {([['Đang chờ duyệt', totals.pendingRequests], ['Đã từ chối', totals.rejectedRequests], ['Đã hủy', totals.cancelledRequests]] as const).map(([label, value]) =>
      <div key={label} className="flex items-baseline gap-2"><dt className="text-slate-500">{label}</dt><dd className="font-semibold tabular-nums text-slate-900">{amount(value)}</dd></div>)}
  </dl>;
}
