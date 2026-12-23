import { useMemo, useState } from 'react';
import { RefreshButton, ErrorAlert, HelpTip } from '@/components/ui';
import { aiError, type AiUsageDay } from '@/lib/api/aiOcr';
import { useAiUsage } from '@/hooks/useAiKnowledge';
import { formatDateTime } from '@/lib/dateFormat';
import { AiUsageSummaryView } from './AiUsageSummaryView';
import { aiOperationLabel } from '@/lib/aiUsageLabels';
import { addCalendarDays, vietnamToday } from '@/lib/calendarRules';

// Hai thao tác chuẩn bị dữ liệu được ghi lại nhưng không tính vào hạn mức ngày
const UNLIMITED = new Set(['EMBED_QUERY', 'EMBED_DOCUMENTS']);

const RANGES = [
  { label: 'Hôm nay', days: 1 },
  { label: '7 ngày', days: 7 },
  { label: '30 ngày', days: 30 },
  { label: '90 ngày', days: 90 },
] as const;

const num = (value: number) => value.toLocaleString('vi-VN');
const dayLabel = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

type Totals = { success: number; failed: number; rejected: number; totalTokens: number };
const emptyTotals = (): Totals => ({ success: 0, failed: 0, rejected: 0, totalTokens: 0 });
function add(target: Totals, row: AiUsageDay) {
  target.success += row.success;
  target.failed += row.failed;
  target.rejected += row.rejected;
  target.totalTokens += row.totalTokens;
}

/** Mức dùng trong ngày so với hạn mức BE trả về; thanh chỉ đổi đỏ khi đã dùng hết. */
function QuotaMeter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-0.5 text-3xl font-bold tabular-nums text-slate-950">{num(used)}<span className="text-base font-medium text-slate-500"> / {num(limit)} lượt</span></p>
      <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${num(used)} trên ${num(limit)} lượt`}>
        <div className={`h-full rounded-full ${limit > 0 && used >= limit ? 'bg-red-600' : 'bg-blue-600'}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function TotalsCells({ t }: { t: Totals }) {
  return (
    <>
      <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">{num(t.success)}</td>
      <td className="px-4 py-2.5 text-right tabular-nums text-red-700">{num(t.failed)}</td>
      <td className="px-4 py-2.5 text-right tabular-nums text-amber-700">{num(t.rejected)}</td>
      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{num(t.totalTokens)}</td>
    </>
  );
}

const headCells = (
  <>
    <th scope="col" className="px-4 py-2.5 text-right">Thành công</th>
    <th scope="col" className="px-4 py-2.5 text-right">Lỗi</th>
    <th scope="col" className="px-4 py-2.5 text-right" title="Bị chặn do hết lượt trong ngày">Bị từ chối</th>
    <th scope="col" className="px-4 py-2.5 text-right">Token</th>
  </>
);

/** FE-10: Thống kê lượt dùng AI để theo dõi hạn mức Gemini miễn phí (chỉ PM/ADMIN) */
export function AiUsageCard() {
  const [days, setDays] = useState<number>(7);
  const to = vietnamToday();
  const from = addCalendarDays(to, -(days - 1));
  const usage = useAiUsage(from, to);
  const data = usage.data;

  const { byOperation, byDay, grand } = useMemo(() => {
    const ops = new Map<string, Totals>();
    const perDay = new Map<string, Totals>();
    const all = emptyTotals();
    for (const row of data?.days ?? []) {
      if (!ops.has(row.operation)) ops.set(row.operation, emptyTotals());
      if (!perDay.has(row.date)) perDay.set(row.date, emptyTotals());
      add(ops.get(row.operation)!, row);
      add(perDay.get(row.date)!, row);
      add(all, row);
    }
    return {
      byOperation: [...ops.entries()].sort((a, b) => b[1].success + b[1].failed - (a[1].success + a[1].failed)),
      byDay: [...perDay.entries()].sort((a, b) => b[0].localeCompare(a[0])),
      grand: all,
    };
  }, [data]);

  return (
    <div className="space-y-4">
      {/* Việc cần giám sát trước tiên: hôm nay còn cách hạn mức bao xa. Không phụ thuộc khoảng thời gian bên dưới. */}
      {data && (
        <section className="admin-card p-5" aria-labelledby="ai-quota-title">
          <h2 id="ai-quota-title">Hôm nay đã dùng</h2>
          <div className="mt-4 grid gap-x-10 gap-y-5 md:grid-cols-2">
            <QuotaMeter label="Tất cả mọi người" used={data.usedToday} limit={data.dailyRequestsTotal} />
            {data.dailyGuestRequestsTotal > 0 && (
              <QuotaMeter label="Khách chưa đăng nhập" used={data.guestUsedToday} limit={data.dailyGuestRequestsTotal} />
            )}
          </div>
        </section>
      )}

      <section className="admin-card overflow-hidden" aria-labelledby="ai-usage-title" aria-busy={usage.isFetching}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <div className="flex items-center">
              <h2 id="ai-usage-title">Lượt dùng AI</h2>
              {data?.summary && <HelpTip label="Lượt dùng AI"><p>Hệ thống tự đếm mỗi khi có người dùng AI. Ngày tính theo giờ Việt Nam.</p><p>Số liệu lấy lúc {formatDateTime(data.summary.generatedAtUtc)}.</p></HelpTip>}
            </div>
            {data && <p className="mt-0.5 text-xs text-slate-500">{dayLabel(data.from)} – {dayLabel(data.to)}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Khoảng thời gian" className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {RANGES.map(range => (
                <button
                  key={range.days}
                  type="button"
                  aria-pressed={days === range.days}
                  onClick={() => setDays(range.days)}
                  className={`h-8 rounded-md px-3 text-xs font-semibold transition ${days === range.days ? 'bg-white text-red-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  {range.label}
                </button>
              ))}
            </div>
            <RefreshButton label="Làm mới thống kê" loading={usage.isFetching} onClick={() => void usage.refetch()} />
          </div>
        </div>

        {usage.isPending ? (
          <p role="status" className="p-5 text-sm text-slate-600">Đang tải thống kê…</p>
        ) : usage.isError || !data ? (
          <ErrorAlert className="m-5" retrying={usage.isFetching} onRetry={() => void usage.refetch()}>{aiError(usage.error)}</ErrorAlert>
        ) : data.summary ? (
          // Đổi khoảng thời gian vẫn giữ số cũ (làm mờ) tới khi có số mới, để trang không nhảy.
          <div className={`transition-opacity ${usage.isPlaceholderData ? 'opacity-60' : ''}`}>
            <AiUsageSummaryView summary={data.summary} />
            <div className="border-t border-slate-200">
              {/* Token cộng dồn được (khác số người) nên giữ bảng tổng; thu gọn để không lấn số liệu chính. Gồm cả lượt chuẩn bị tài liệu vì vẫn tốn token. */}
              {byOperation.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer select-none px-5 py-3 text-xs font-medium text-slate-500 hover:text-red-800">Lượng token AI đã dùng</summary>
                <div className="overflow-x-auto border-t border-slate-100">
                  <table className="no-stack w-full text-sm">
                    <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                      <th scope="col" className="px-4 py-2.5 text-left">Chức năng</th>
                      <th scope="col" className="px-4 py-2.5 text-right"><span className="inline-flex items-center">Token<HelpTip label="Token"><p>Token là đơn vị AI dùng để đo độ dài chữ. Câu càng dài thì càng tốn nhiều token.</p></HelpTip></span></th>
                    </tr></thead>
                    <tbody>
                      {/* Lượt chuẩn bị/nạp tài liệu (không tính lượt dùng) chỉ hiện khi có token, tránh dòng 0 gây rối. */}
                      {byOperation.filter(([op, t]) => !UNLIMITED.has(op) || t.totalTokens > 0).map(([op, t]) => (
                        <tr key={op} className="border-b border-slate-100 last:border-0">
                          <th scope="row" className="!border-b-0 !bg-transparent text-left !font-medium !text-slate-900">
                            {aiOperationLabel(op)}
                            {UNLIMITED.has(op) && <span className="block text-xs font-normal text-slate-500">Không tính vào số lượt dùng</span>}
                          </th>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{num(t.totalTokens)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                      <th scope="row" className="px-4 py-2.5 text-left text-slate-900">Tổng cộng</th>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">{num(grand.totalTokens)}</td>
                    </tr></tfoot>
                  </table>
                </div>
              </details>
              )}
            </div>
          </div>
        ) : (
          /* AI-USAGE-STATS-1213: BE cũ chưa trả `summary` thì giữ cách tính cũ. */
          <div className="px-5 pb-5">
            {byOperation.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
                Chưa có lượt dùng AI nào từ {dayLabel(data.from)} đến {dayLabel(data.to)}.
              </p>
            ) : (
              <div className="mt-4 grid gap-4 xl:grid-cols-2">
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[480px] text-sm">
                    <caption className="sr-only">Lượt dùng AI theo loại thao tác</caption>
                    <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th scope="col" className="px-4 py-2.5 text-left">Thao tác</th>{headCells}
                    </tr></thead>
                    <tbody>
                      {byOperation.map(([op, t]) => (
                        <tr key={op} className="border-b border-slate-100 last:border-0">
                          <th scope="row" className="px-4 py-2.5 text-left font-medium text-slate-900">
                            {aiOperationLabel(op)}
                            {UNLIMITED.has(op) && <span className="block text-xs font-normal text-slate-500">Không tính vào hạn mức</span>}
                          </th>
                          <TotalsCells t={t} />
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                      <th scope="row" className="px-4 py-2.5 text-left text-slate-900">Tổng cộng</th>
                      <TotalsCells t={grand} />
                    </tr></tfoot>
                  </table>
                </div>
                <div className="max-h-80 overflow-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[440px] text-sm">
                    <caption className="sr-only">Lượt dùng AI theo ngày</caption>
                    <thead className="sticky top-0"><tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th scope="col" className="px-4 py-2.5 text-left">Ngày</th>{headCells}
                    </tr></thead>
                    <tbody>
                      {byDay.map(([date, t]) => (
                        <tr key={date} className="border-b border-slate-100 last:border-0">
                          <th scope="row" className="whitespace-nowrap px-4 py-2.5 text-left font-medium text-slate-900">{dayLabel(date)}</th>
                          <TotalsCells t={t} />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
