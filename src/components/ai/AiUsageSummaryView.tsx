import { useId, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Info } from '@phosphor-icons/react';
import type { AiUsageSummary } from '@/lib/api/aiOcr';
import { addCalendarDays } from '@/lib/calendarRules';
import { formatDateTime } from '@/lib/dateFormat';
import { ChartDataTable, ChartTooltip, LegendKeys, axisTick, chartColors, compactVi } from '@/components/analytics/chartKit';

/**
 * AI-USAGE-STATS-1213: tách rõ "tổng lượt" và "số người dùng duy nhất" để không đọc nhầm lượt thành người.
 * Số người dùng duy nhất KHÔNG cộng dồn theo ngày/chức năng: dòng tổng lấy thẳng `summary.uniqueUsers`.
 */
const num = (value: number) => value.toLocaleString('vi-VN');
const fullDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function UsageTile({ label, value, hint, meaning }: { label: string; value: number; hint?: string; meaning?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <dt className="text-xs font-medium text-slate-600">{label}</dt>
        {meaning && (
          <button type="button" aria-label={`Giải thích: ${label}`} aria-expanded={open} aria-controls={id} title={meaning}
            onClick={() => setOpen(value => !value)}
            className="-m-1.5 grid size-8 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700">
            <Info size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-950">{num(value)}</dd>
      {hint && <dd className="mt-0.5 text-xs text-slate-500">{hint}</dd>}
      {meaning && open && <dd id={id} className="mt-2 rounded-lg bg-slate-50 p-2 text-xs leading-5 text-slate-600">{meaning}</dd>}
    </div>
  );
}

export function AiUsageSummaryView({ summary }: { summary: AiUsageSummary }) {
  const meaning = (field: string) => summary.definitions.find(item => item.field === field)?.meaning;
  // Ngày không có lượt nào BE không trả dòng; điền 0 cho đủ kỳ để biểu đồ không nối liền qua ngày trống.
  const byDate = new Map(summary.byDate.map(row => [row.date, row]));
  const points: { date: string; requests: number; users: number }[] = [];
  for (let date = summary.from; date <= summary.to && points.length < 400; date = addCalendarDays(date, 1)) {
    const row = byDate.get(date);
    points.push({ date, requests: row?.requests ?? 0, users: row?.uniqueUsers ?? 0 });
  }
  const series = [
    { key: 'requests', label: 'Lượt', color: chartColors.series1 },
    { key: 'users', label: 'Người dùng', color: chartColors.series2 },
  ] as const;

  return (
    <div className="mt-4 space-y-5">
      <p className="text-sm text-slate-700">
        Kỳ thống kê: <strong>{fullDate(summary.from)} – {fullDate(summary.to)}</strong> ({num(summary.days)} ngày, giờ Việt Nam)
      </p>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <UsageTile label="Tổng lượt sử dụng" value={summary.totalRequests} hint={`Thành công ${num(summary.success)} · Lỗi ${num(summary.failed)}`} meaning={meaning('totalRequests')} />
        <UsageTile label="Số người dùng duy nhất" value={summary.uniqueUsers} hint="Tài khoản đã đăng nhập" meaning={meaning('uniqueUsers')} />
        <UsageTile label="Lượt của khách chưa đăng nhập" value={summary.guestRequests} hint="Không đếm được số khách" meaning={meaning('guestRequests')} />
        <UsageTile label="Lượt bị từ chối do hết hạn mức" value={summary.rejected} meaning={meaning('rejected')} />
      </dl>

      {summary.byOperation.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
          Chưa có lượt dùng AI nào từ {fullDate(summary.from)} đến {fullDate(summary.to)}.
        </p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <section className="space-y-2" aria-labelledby="ai-usage-by-operation">
            <h3 id="ai-usage-by-operation" className="text-sm font-bold text-slate-900">Theo chức năng</h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[520px] text-sm">
                <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                  <th scope="col" className="px-4 py-2.5 text-left">Chức năng</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Lượt</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Người dùng duy nhất</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Lỗi</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Bị từ chối</th>
                </tr></thead>
                <tbody>
                  {summary.byOperation.map(row => (
                    <tr key={row.operation} className="border-b border-slate-100 last:border-0">
                      <th scope="row" className="px-4 py-2.5 text-left font-medium text-slate-900">{row.label}</th>
                      <td className="px-4 py-2.5 text-right tabular-nums">{num(row.requests)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{num(row.uniqueUsers)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-red-700">{num(row.failed)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-amber-700">{num(row.rejected)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <th scope="row" className="px-4 py-2.5 text-left text-slate-900">Cả kỳ</th>
                  <td className="px-4 py-2.5 text-right tabular-nums">{num(summary.totalRequests)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{num(summary.uniqueUsers)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-red-700">{num(summary.failed)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-amber-700">{num(summary.rejected)}</td>
                </tr></tfoot>
              </table>
            </div>
            <p className="text-xs text-slate-500">Một người dùng nhiều chức năng được tính ở từng dòng, nên cột "Người dùng duy nhất" không cộng lại được; dòng "Cả kỳ" là số người thật của cả kỳ.</p>
          </section>

          <section className="space-y-2" aria-labelledby="ai-usage-by-date">
            <h3 id="ai-usage-by-date" className="text-sm font-bold text-slate-900">Theo ngày</h3>
            <LegendKeys items={series.map(item => ({ label: item.label, color: item.color }))} />
            <div className="h-64 min-w-0" role="img" aria-label="Biểu đồ lượt dùng AI và số người dùng theo ngày">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={chartColors.grid} />
                  <XAxis dataKey="date" tickFormatter={dayMonth} tick={axisTick} tickLine={false} axisLine={{ stroke: chartColors.axis }} minTickGap={24} />
                  <YAxis allowDecimals={false} tickFormatter={compactVi} tick={axisTick} tickLine={false} axisLine={false} width={40} />
                  <Tooltip cursor={{ stroke: chartColors.axis, strokeWidth: 1 }} content={<ChartTooltip labelFormatter={fullDate} />} />
                  {series.map(item => (
                    <Line key={item.key} type="monotone" dataKey={item.key} name={item.label} stroke={item.color} strokeWidth={2}
                      dot={points.length <= 1} activeDot={{ r: 4.5, strokeWidth: 2, stroke: '#ffffff', fill: item.color }} isAnimationActive={false} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-slate-500">Số người mỗi ngày không cộng dồn được: một người dùng 3 ngày được tính ở cả 3 ngày nhưng chỉ là 1 người của cả kỳ.</p>
            <ChartDataTable caption="Lượt dùng AI theo ngày" columns={['Ngày', 'Lượt', 'Người dùng']}
              rows={points.map(row => [fullDate(row.date), row.requests, row.users])} />
          </section>
        </div>
      )}

      <p className="border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">
        Nguồn dữ liệu: {summary.dataSource} Cập nhật lúc {formatDateTime(summary.generatedAtUtc)}.
      </p>
    </div>
  );
}
