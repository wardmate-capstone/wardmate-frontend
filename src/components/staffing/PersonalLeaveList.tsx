import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import type { Leave } from '@/lib/api/staffing';
import type { LeaveDraft } from '@/lib/api/workSchedules';
import { describeLeavePeriod, leavePeriodDetail, leavePeriodHeadline } from '@/lib/leavePeriod';
import { dateText, StaffStatus } from './shared';

/**
 * Toolbar của danh sách: trái là bộ chuyển Đơn đang soạn / Đơn đã gửi (nếu có), phải là Mẫu đơn và Tải lại.
 * Khi có bộ chuyển, tiêu đề danh sách chỉ dành cho trình đọc màn hình để không lặp chữ với tab đang chọn.
 */
export function PersonalLeaveListToolbar({ title, switcher, templateAction, fetching, refreshDisabled, onRefresh }: {
  title: string;
  switcher?: ReactNode;
  templateAction?: ReactNode;
  fetching: boolean;
  refreshDisabled?: boolean;
  onRefresh: () => void;
}) {
  return <div className="flex flex-wrap items-center justify-between gap-3">
    {switcher ? <><h2 className="sr-only">{title}</h2>{switcher}</> : <h2 className="text-base font-semibold text-slate-950">{title}</h2>}
    <div className="flex flex-wrap items-center gap-2">
      {templateAction}
      <Button variant="ghost" size="small" className="size-11 border border-slate-200 bg-white p-0 hover:text-slate-900"
        title="Tải lại danh sách" aria-label="Tải lại danh sách" aria-busy={fetching} disabled={fetching || refreshDisabled} onClick={onRefresh}>
        <RefreshCw size={16} className={fetching ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />
      </Button>
    </div>
  </div>;
}

/** Khoảng nghỉ dạng 2 dòng: ngày/khoảng ngày và "Trọn ngày" / số ngày lịch / giờ thực tế (theo [start, end) của BE). */
export function LeavePeriodSummary({ start, end }: { start: string; end: string }) {
  const period = describeLeavePeriod(start, end);
  if (!period) return <span className="text-slate-500">Không có thông tin</span>;
  return <time dateTime={`${start}/${end}`} className="block tabular-nums">
    <span className="block font-medium text-slate-900">{leavePeriodHeadline(period)}</span>
    {leavePeriodDetail(period) && <span className="block text-xs text-slate-500">{leavePeriodDetail(period)}</span>}
  </time>;
}

type PersonalLeaveTableProps = ({ kind: 'drafts'; items: LeaveDraft[] } | { kind: 'submitted'; items: Leave[] }) & {
  onSelect: (id: string) => void;
};

export function PersonalLeaveTable({ kind, items, onSelect }: PersonalLeaveTableProps) {
  const drafts = kind === 'drafts';
  const label = drafts ? 'Đơn đang soạn' : 'Đơn đã gửi';
  const columns = [
    ['Thời gian nghỉ', 'w-[23%]'],
    ['Lý do nghỉ', 'w-[22%]'],
    [drafts ? 'Cập nhật lần cuối' : 'Ngày tạo', 'w-[17%]'],
    ['Trạng thái', 'w-[16%]'],
    ['Thao tác', 'w-[22%]'],
  ];

  return <div role="region" aria-label={`Bảng ${label.toLowerCase()}`} className="overflow-clip rounded-lg border border-slate-200">
    <table className="w-full table-fixed text-left text-sm">
      <thead className="bg-slate-50 text-slate-700">
        <tr>{columns.map(([column, width]) => <th key={column} scope="col" className={`${width} px-4 py-3 text-xs font-semibold`}>{column}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {items.map(item => {
          const timestamp = 'updatedAtUtc' in item ? item.updatedAtUtc : item.createdAtUtc;
          return <tr key={item.id} className="hover:bg-slate-50">
            <td className="px-4 py-3"><LeavePeriodSummary start={item.startsAtUtc} end={item.endsAtUtc} /></td>
            <td className="px-4 py-3"><p title={item.reason} className="line-clamp-2 [overflow-wrap:anywhere] md:truncate">{item.reason}</p></td>
            <td className="px-4 py-3 tabular-nums">{timestamp ? <time dateTime={timestamp}>{dateText(timestamp)}</time> : '—'}</td>
            <td className="px-4 py-3">{'status' in item
              ? <StaffStatus value={item.status} label={item.status === 'REJECTED' ? 'Đã từ chối' : undefined} />
              : <Badge variant="neutral">Đang soạn</Badge>}</td>
            <td className="px-4 py-3">
              <Button size="small" variant="ghost" className="max-w-full border border-slate-200 bg-white text-left hover:text-slate-900" onClick={() => onSelect(item.id)}>
                {drafts ? 'Tiếp tục soạn đơn' : 'Xem chi tiết'}
              </Button>
            </td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}
