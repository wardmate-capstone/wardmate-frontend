import { useState } from 'react';
import axios from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { Badge, Button, ErrorAlert, Modal, formSelectClass, toast } from '@/components/ui';
import { calendarClosuresApi, type NationalYearOptions } from '@/lib/api/calendarClosures';
import { staffingError } from '@/lib/api/staffingError';
import { calendarDateText, vietnamToday } from '@/lib/calendarRules';
import { useAuthStore } from '@/stores/authStore';

const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'short', timeZone: 'UTC' });

/** Lỗi 400 của đồng bộ cả năm: tiêu đề BE đã ghi rõ năm được phép; các lỗi khác dùng thông báo chung. */
function syncError(error: unknown) {
  const data = axios.isAxiosError(error) ? error.response?.data : undefined;
  const title = axios.isAxiosError(error) && error.response?.status === 400 && data && typeof data === 'object' && typeof data.title === 'string' ? data.title.trim() : '';
  return title || staffingError(error);
}

/**
 * CALENDAR-YEARLY-1210: IT Admin tạo lịch nghỉ lễ Việt Nam cả năm bằng bộ sinh ngày lễ của BE.
 * GET .../national/yearly/preview để xem trước (không ghi), POST .../national/yearly để thêm.
 * BE giữ nguyên ngày đã có (kể cả ngày thêm tay), bỏ qua ngày đã qua; chỉ cho năm hiện tại hoặc năm sau.
 */
export function NationalYearHolidaysDialog({ currentYear, onClose, onSaved }: { currentYear: number; onClose: () => void; onSaved: (year: number) => void }) {
  const user = useAuthStore(s => s.user);
  const client = useQueryClient();
  // Từ tháng 10, ngày lễ năm hiện tại gần như đã qua: mặc định chọn năm sau.
  const [options, setOptions] = useState<NationalYearOptions>(() => ({ year: Number(vietnamToday().slice(5, 7)) >= 10 ? currentYear + 1 : currentYear, includeSubstituteDays: true, nationalDayAdjacentBefore: false }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const preview = useQuery({
    queryKey: ['staffing', user?.id, 'national-year-preview', options],
    queryFn: ({ signal }) => calendarClosuresApi.previewNationalYear(options, signal),
    retry: false, refetchOnWindowFocus: false,
  });
  const change = (next: Partial<NationalYearOptions>) => { setError(''); setOptions(prev => ({ ...prev, ...next })); };
  const data = preview.data;

  const save = async () => {
    if (busy || !data?.newCount) return;
    setBusy(true); setError('');
    try {
      const result = await calendarClosuresApi.syncNationalYear(options);
      await Promise.all(['staffing', 'workflow', 'analytics'].map(key => client.invalidateQueries({ queryKey: [key] })));
      toast.success(`Đã thêm ${result.addedCount} ngày lễ năm ${result.year}; ${result.rescheduledApplications} hồ sơ được cập nhật hạn tiền kiểm.`);
      onSaved(result.year);
      onClose();
    } catch (e) {
      setError(syncError(e));
      // Lỗi mạng/5xx có thể xảy ra sau khi BE đã lưu: đọc lại để không thêm trùng.
      void preview.refetch();
    } finally { setBusy(false); }
  };

  const status = (item: NonNullable<typeof data>['items'][number]) => item.alreadyExists
    ? <span className="text-xs text-slate-500">Đã có</span>
    : item.isPast ? <span className="text-xs text-slate-500">Đã qua</span>
    : <Badge variant="success" className="px-2 py-0.5 text-xs font-medium">Sẽ thêm</Badge>;

  return <Modal open title="Tạo lịch nghỉ lễ cả năm" description="Thêm ngày lễ theo quy định vào lịch toàn quốc. Ngày đã có được giữ nguyên."
    className="sm:max-h-[88dvh] sm:max-w-[680px]" headerClassName="px-5 py-4 pr-16 sm:px-6" bodyClassName="space-y-4 p-5 sm:px-6" footerClassName="gap-2 px-5 py-3 sm:px-6"
    onOpenChange={v => { if (!v && !busy) onClose(); }}
    footer={<>
      <Button variant="outline" size="small" disabled={busy} onClick={onClose}>Đóng</Button>
      <Button size="small" loading={busy} disabled={busy || preview.isFetching || !data?.newCount} onClick={() => void save()}>{data?.newCount ? `Thêm ${data.newCount} ngày lễ` : 'Thêm ngày lễ'}</Button>
    </>}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800">Năm
        <select className={formSelectClass} value={options.year} disabled={busy} onChange={e => change({ year: Number(e.target.value) })}>
          {[currentYear, currentYear + 1].map(y => <option key={y} value={y}>Năm {y}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800">Nghỉ liền kề Quốc khánh
        <select className={formSelectClass} value={options.nationalDayAdjacentBefore ? 'before' : 'after'} disabled={busy} onChange={e => change({ nationalDayAdjacentBefore: e.target.value === 'before' })}>
          <option value="after">03/09 (sau ngày 02/09)</option><option value="before">01/09 (trước ngày 02/09)</option>
        </select>
      </label>
    </div>
    <label className="flex w-fit items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="size-4 shrink-0 accent-red-700" checked={options.includeSubstituteDays} disabled={busy} onChange={e => change({ includeSubstituteDays: e.target.checked })} />Nghỉ bù khi ngày lễ trùng Thứ Bảy, Chủ nhật</label>

    {preview.isPending ? <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><ArrowsClockwise size={18} className="motion-safe:animate-spin" aria-hidden="true" />Đang lấy danh sách ngày lễ năm {options.year}…</p>
      : preview.isError ? <ErrorAlert onRetry={() => void preview.refetch()}>{staffingError(preview.error)}</ErrorAlert>
      : data && <section aria-labelledby="national-year-summary" className="space-y-2">
        <p id="national-year-summary" aria-live="polite" className="text-sm font-semibold text-slate-900">
          {data.newCount ? `${data.newCount} ngày sẽ thêm` : 'Không có ngày cần thêm'}<span className="font-normal text-slate-500"> · {data.existingCount} đã có · {data.pastCount} đã qua · Năm {data.year}</span>
        </p>
        <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <caption className="sr-only">Ngày lễ năm {data.year}</caption>
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr>
              <th scope="col" className="w-40 px-3 py-1.5 text-left font-semibold">Ngày</th>
              <th scope="col" className="px-3 py-1.5 text-left font-semibold">Ngày lễ</th>
              <th scope="col" className="w-24 px-3 py-1.5 text-right font-semibold">Trạng thái</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">{data.items.map(item => <tr key={item.date} className={item.alreadyExists || item.isPast ? 'text-slate-500' : ''}>
              <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{calendarDateText(item.date)} <span className="text-xs text-slate-500">{weekday.format(new Date(`${item.date}T00:00:00Z`))}</span></td>
              <td className="px-3 py-1.5">{item.reason}</td>
              <td className="px-3 py-1.5 text-right">{status(item)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>}
    {error && <ErrorAlert>{error}</ErrorAlert>}
  </Modal>;
}
