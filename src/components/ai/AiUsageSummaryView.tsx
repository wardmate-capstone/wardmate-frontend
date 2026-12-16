import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { HelpTip } from '@/components/ui';
import type { AiUsageSummary } from '@/lib/api/aiOcr';
import { aiOperationLabel } from '@/lib/aiUsageLabels';
import { addCalendarDays } from '@/lib/calendarRules';
import { ChartDataTable, ChartTooltip, axisTick, chartColors, compactVi } from '@/components/analytics/chartKit';

/**
 * AI-USAGE-STATS-1213: tách rõ "tổng lượt" và "số người dùng duy nhất" để không đọc nhầm lượt thành người.
 * Số người dùng duy nhất KHÔNG cộng dồn theo ngày/chức năng: dòng tổng lấy thẳng `summary.uniqueUsers`.
 * Lời giải thích nằm sau dấu hỏi cạnh từng mục, viết lại từ `definitions` của BE bằng lời dễ hiểu (bản BE có từ kỹ thuật).
 */
const num = (value: number) => value.toLocaleString('vi-VN');
const fullDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const METRICS = [
  { key: 'requests', label: 'Số lượt', color: chartColors.series1 },
  { key: 'users', label: 'Số người', color: chartColors.series2 },
] as const;

/** Số cần chú ý: bằng 0 thì chữ mờ, lớn hơn 0 thì nổi lên để quét mắt là thấy. */
function IssueCount({ value, tone }: { value: number; tone: 'red' | 'amber' }) {
  if (!value) return <span className="inline-block min-w-7 px-2 text-center text-slate-400">0</span>;
  return <span className={`inline-block min-w-7 rounded-md px-2 py-0.5 text-center font-semibold ${tone === 'red' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>{num(value)}</span>;
}

export function AiUsageSummaryView({ summary }: { summary: AiUsageSummary }) {
  const [metricKey, setMetricKey] = useState<(typeof METRICS)[number]['key']>('requests');
  const metric = METRICS.find(item => item.key === metricKey)!;
  // Ngày không có lượt nào BE không trả dòng; điền 0 cho đủ kỳ để thấy rõ ngày trống.
  const byDate = new Map(summary.byDate.map(row => [row.date, row]));
  const points: { date: string; requests: number; users: number }[] = [];
  for (let date = summary.from; date <= summary.to && points.length < 400; date = addCalendarDays(date, 1)) {
    const row = byDate.get(date);
    points.push({ date, requests: row?.requests ?? 0, users: row?.uniqueUsers ?? 0 });
  }
  const operations = [...summary.byOperation].sort((a, b) => b.requests - a.requests);
  const maxRequests = Math.max(1, ...operations.map(row => row.requests));
  // Mỗi số một ô riêng, không gộp số phụ vào dưới số khác.
  const stats = [
    { label: 'Số lượt dùng AI', value: summary.totalRequests, color: 'text-slate-950',
      help: <p>Mỗi lần có người bấm dùng AI được tính 1 lượt. Một người hỏi 5 lần là 5 lượt. Số này gồm cả lượt thành công và lượt lỗi.</p> },
    { label: 'Thành công', value: summary.success, color: 'text-emerald-700',
      help: <p>Số lượt AI đã trả lời được.</p> },
    { label: 'Lỗi', value: summary.failed, color: summary.failed ? 'text-red-700' : 'text-slate-950',
      help: <p>Số lượt AI không trả lời được, ví dụ do AI đang quá tải.</p> },
    { label: 'Số lượt bị chặn', value: summary.rejected, color: summary.rejected ? 'text-amber-700' : 'text-slate-950',
      help: <p>Người dùng bấm nhưng AI không chạy vì đã hết lượt trong ngày. Các lượt này không nằm trong "Số lượt dùng AI".</p> },
    { label: 'Số người đã dùng', value: summary.uniqueUsers, color: 'text-slate-950',
      help: <p>Số tài khoản khác nhau đã dùng AI. Một người dùng nhiều lần vẫn chỉ tính là 1 người. Không gồm khách chưa đăng nhập.</p> },
    { label: 'Số lượt của khách', value: summary.guestRequests, color: 'text-slate-950',
      help: <p>Số lượt dùng AI của khách chưa đăng nhập. Chỉ đếm được số lượt, không đếm được số người.</p> },
  ];

  return (
    <>
      <dl className="grid grid-cols-2 gap-px border-b border-slate-100 bg-slate-100 sm:grid-cols-3 xl:grid-cols-6">
        {stats.map(item => (
          <div key={item.label} className="bg-white px-5 py-4">
            <dt className="flex items-center text-xs text-slate-500">{item.label}<HelpTip label={item.label}>{item.help}</HelpTip></dt>
            <dd className={`mt-0.5 text-3xl font-bold tabular-nums ${item.color}`}>{num(item.value)}</dd>
          </div>
        ))}
      </dl>

      {operations.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">
          Chưa có ai dùng AI từ {fullDate(summary.from)} đến {fullDate(summary.to)}.
        </p>
      ) : (
        <>
          {/* Kỳ một ngày chỉ có một cột, không có xu hướng để xem nên bỏ biểu đồ. */}
          {points.length > 1 && (
            <section className="space-y-3 border-b border-slate-100 p-5" aria-labelledby="ai-usage-by-date">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center">
                  <h3 id="ai-usage-by-date">Theo ngày</h3>
                  <HelpTip label="Theo ngày"><p>Một người dùng AI trong 3 ngày sẽ có mặt ở cả 3 ngày. Vì vậy cộng số người của các ngày lại sẽ lớn hơn số người thật.</p></HelpTip>
                </div>
                <div role="group" aria-label="Chỉ số biểu đồ" className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  {METRICS.map(item => (
                    <button key={item.key} type="button" aria-pressed={metricKey === item.key} onClick={() => setMetricKey(item.key)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition ${metricKey === item.key ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                      <span aria-hidden="true" className="size-2 rounded-sm" style={{ backgroundColor: item.color }} />
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-56 min-w-0" role="img" aria-label={`Biểu đồ cột ${metricKey === 'requests' ? 'lượt dùng AI' : 'số người dùng AI'} theo ngày`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={points} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barCategoryGap="20%">
                    <CartesianGrid vertical={false} stroke={chartColors.grid} />
                    <XAxis dataKey="date" tickFormatter={dayMonth} tick={axisTick} tickLine={false} axisLine={{ stroke: chartColors.axis }} minTickGap={24} />
                    <YAxis allowDecimals={false} tickFormatter={compactVi} tick={axisTick} tickLine={false} axisLine={false} width={40} />
                    {/* Rê chuột vào một ngày luôn thấy cả lượt và người dùng, dù biểu đồ đang vẽ chỉ số nào. */}
                    <Tooltip cursor={{ fill: '#f1f5f9' }} content={({ active, label, payload }) => {
                      const point = payload?.[0]?.payload as (typeof points)[number] | undefined;
                      return <ChartTooltip active={active} label={label as string} labelFormatter={fullDate}
                        payload={point && METRICS.map(item => ({ name: item.label, value: point[item.key], color: item.color }))} />;
                    }} />
                    <Bar dataKey={metric.key} name={metric.label} fill={metric.color} maxBarSize={36} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ChartDataTable caption="Lượt dùng AI theo ngày" columns={['Ngày', 'Số lượt', 'Số người']}
                rows={points.map(row => [fullDate(row.date), row.requests, row.users])} />
            </section>
          )}

          <section aria-labelledby="ai-usage-by-operation">
            <div className="flex items-center px-5 pb-3 pt-5">
              <h3 id="ai-usage-by-operation">Theo chức năng</h3>
              <HelpTip label="Theo chức năng"><p>Một người dùng 2 chức năng sẽ có mặt ở cả 2 dòng. Số người thật nằm ở dòng "Tổng cộng".</p><p>"Bị chặn" là lượt không chạy vì đã hết lượt trong ngày.</p></HelpTip>
            </div>
            <div className="overflow-x-auto">
              <table className="no-stack w-full min-w-[640px] text-sm" aria-labelledby="ai-usage-by-operation">
                <thead><tr>
                  <th scope="col" className="text-left">Chức năng</th>
                  <th scope="col" className="w-2/5 text-left">Số lượt</th>
                  <th scope="col" className="!text-right">Số người</th>
                  <th scope="col" className="!text-right">Lỗi</th>
                  <th scope="col" className="!text-right">Bị chặn</th>
                </tr></thead>
                <tbody>
                  {operations.map(row => (
                    <tr key={row.operation} className="border-b border-slate-100 last:border-0">
                      <th scope="row" className="!border-b-0 !bg-transparent text-left !font-medium !text-slate-900">{aiOperationLabel(row.operation, row.label)}</th>
                      <td>
                        <div className="flex items-center gap-3">
                          <span className="w-12 shrink-0 text-right font-semibold tabular-nums text-slate-900">{num(row.requests)}</span>
                          <span className="h-2 min-w-0 flex-1" aria-hidden="true">
                            <span className="block h-full rounded-r" style={{ width: `${(row.requests / maxRequests) * 100}%`, backgroundColor: chartColors.series1 }} />
                          </span>
                        </div>
                      </td>
                      <td className="text-right tabular-nums">{num(row.uniqueUsers)}</td>
                      <td className="text-right tabular-nums"><IssueCount value={row.failed} tone="red" /></td>
                      <td className="text-right tabular-nums"><IssueCount value={row.rejected} tone="amber" /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <th scope="row" className="!border-b-0 text-left !font-semibold !text-slate-900">Tổng cộng</th>
                  <td><span className="inline-block w-12 text-right tabular-nums text-slate-900">{num(summary.totalRequests)}</span></td>
                  <td className="text-right tabular-nums">{num(summary.uniqueUsers)}</td>
                  <td className="text-right tabular-nums"><span className="inline-block min-w-7 px-2 text-center">{num(summary.failed)}</span></td>
                  <td className="text-right tabular-nums"><span className="inline-block min-w-7 px-2 text-center">{num(summary.rejected)}</span></td>
                </tr></tfoot>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
