import React, { useState, useMemo } from 'react';
import { formatDate } from '@/lib/dateFormat';
import {
  Funnel,
  Eye,
} from '@phosphor-icons/react';
import { Button, RefreshButton, TableSkeletonRows, SearchInput, Select, Pagination, EmptyState, ErrorAlert, DateField } from '@/components/ui';
import { ApplicationStatusBadge } from '@/components/workflow/ApplicationStatusBadge';
import { DEADLINE_FILTER_OPTIONS, DeadlineOutcomeBadge } from '@/components/workflow/DeadlineOutcomeBadge';
import type { OfficerApplication, ApplicationStatus, OfficerSection } from '@/types/officer';
import { matchesSearch } from '@/lib/utils';

export interface PaginationConfig {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPrevPage: () => void;
  onNextPage: () => void;
  isFetching?: boolean;
}

interface OfficerApplicationListViewProps {
  /** Lỗi tải danh sách (vd. 503 khi dịch vụ đang khởi động): hiện ngay trong bảng kèm nút Thử lại. */
  errorMessage?: string;
  applications: OfficerApplication[];
  activeSection: OfficerSection;
  onSelectSection: (section: OfficerSection) => void;
  onOpenReviewWorkspace: (app: OfficerApplication) => void;
  onTakeApplication: (appId: string) => void;
  onQuickPreview: (app: OfficerApplication) => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  isLoading?: boolean;
  pagination?: PaginationConfig;
  currentUserId?: string;
  submittedRange?: { from: string; to: string };
  onSubmittedRangeChange?: (range: { from: string; to: string }) => void;
  queueTab?: QueueTab;
  onQueueTabChange?: (tab: QueueTab) => void;
  /** Lĩnh vực được gán cho cán bộ đang đăng nhập; rỗng = mọi lĩnh vực. */
  myCategoryIds?: number[];
  categories?: { id: number; categoryName: string }[];
  categoryId?: number | null;
  onCategoryChange?: (id: number | null) => void;
  /** DEADLINE-OUTCOME-01: '' | OVERDUE | LATE,OVERDUE | LATE. */
  deadlineFilter?: string;
  onDeadlineFilterChange?: (value: string) => void;
}

export type QueueTab = 'my-categories' | 'mine' | 'ward';

const QUEUE_TABS: { id: QueueTab; label: string }[] = [
  // Thứ tự cố định: hồ sơ mình đang xử lý trước, rồi lĩnh vực của tôi, rồi toàn phường.
  { id: 'mine', label: 'Đang xử lý của tôi' },
  { id: 'my-categories', label: 'Lĩnh vực của tôi' },
  { id: 'ward', label: 'Toàn phường' },
];

function submittedTime(app: OfficerApplication): number {
  const time = app.submittedAtUtc ? Date.parse(app.submittedAtUtc) : Number.NaN;
  return Number.isNaN(time) ? 0 : time;
}

/** Rút gọn chữ hiển thị trong ô chọn chuẩn (tối đa ~60 ký tự, cắt ở ranh giới từ) để danh sách không tràn màn hình. */
const OPTION_MAX = 60;
const CATEGORY_HINT_KEY = 'wardmate:officer-category-hint-dismissed';
function shortOptionLabel(text: string): string {
  if (text.length <= OPTION_MAX) return text;
  const cut = text.slice(0, OPTION_MAX);
  const space = cut.lastIndexOf(' ');
  return `${(space > OPTION_MAX * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export const OfficerApplicationListView: React.FC<OfficerApplicationListViewProps> = ({
  applications,
  activeSection,
  onOpenReviewWorkspace,
  onTakeApplication,
  onQuickPreview,
  onRefresh,
  isRefreshing = false,
  isLoading = false,
  errorMessage,
  pagination,
  submittedRange = { from: '', to: '' },
  onSubmittedRangeChange,
  currentUserId,
  queueTab,
  onQueueTabChange,
  myCategoryIds = [],
  categories = [],
  categoryId = null,
  onCategoryChange,
  deadlineFilter = '',
  onDeadlineFilterChange,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProcedure, setSelectedProcedure] = useState('ALL');
  const [selectedOfficer, setSelectedOfficer] = useState('ALL');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  // L-23: lời nhắc "chưa được gán lĩnh vực" chỉ cần đọc một lần mỗi phiên, không lặp ở mọi danh sách.
  const [categoryHintDismissed, setCategoryHintDismissed] = useState(() => {
    try { return window.sessionStorage.getItem(CATEGORY_HINT_KEY) === '1'; } catch { return false; }
  });
  const dismissCategoryHint = () => {
    setCategoryHintDismissed(true);
    try { window.sessionStorage.setItem(CATEGORY_HINT_KEY, '1'); } catch { /* Trình duyệt chặn lưu trữ: chỉ ẩn trong lần xem này. */ }
  };

  // Map active section to status filter
  const statusFilter: ApplicationStatus | 'ALL' = useMemo(() => {
    switch (activeSection) {
      case 'apps-pending':
        return 'SUBMITTED_FOR_REVIEW';
      case 'apps-reviewing':
        return 'UNDER_REVIEW';
      case 'apps-need-revision':
        return 'NEED_REVISION';
      case 'apps-resubmitted':
        return 'RESUBMITTED';
      case 'apps-approved':
        return 'DOCUMENTS_READY';
      case 'apps-received':
        return 'OFFICIALLY_RECEIVED';
      default:
        return 'ALL';
    }
  }, [activeSection]);

  // Ưu tiên mềm: chỉ đánh dấu, không ẩn hồ sơ ngoài lĩnh vực.
  const isOutside = (app: OfficerApplication) =>
    myCategoryIds.length > 0 && !(app.categoryId && myCategoryIds.includes(app.categoryId));

  // Unique procedures list
  const procedureOptions = useMemo(() => {
    const set = new Set<string>();
    applications.forEach((a) => set.add(a.procedureName));
    return Array.from(set);
  }, [applications]);

  // Unique assigned officers list
  const officerOptions = useMemo(() => {
    const set = new Set<string>();
    applications.forEach((a) => {
      if (a.assignedOfficer && a.assignedOfficer !== 'Chưa phân công') {
        set.add(a.assignedOfficer);
      }
    });
    return Array.from(set);
  }, [applications]);

  // Filtered applications
  const filteredApps = useMemo(() => {
    return applications
      .filter((app) => {
        // Status filter
        if (statusFilter !== 'ALL' && app.status !== statusFilter) {
          return false;
        }
        // Tìm theo mã hồ sơ và họ tên. Danh sách không chứa CCCD/SĐT (BE chỉ trả trong chi tiết hồ sơ).
        if (!matchesSearch(searchQuery, app.applicationNumber, app.citizen.fullName)) return false;
        // Procedure filter
        if (selectedProcedure !== 'ALL' && app.procedureName !== selectedProcedure) {
          return false;
        }
        // Officer filter
        if (selectedOfficer !== 'ALL' && app.assignedOfficer !== selectedOfficer) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (sortOrder === 'newest' ? submittedTime(b) - submittedTime(a) : submittedTime(a) - submittedTime(b)));
  }, [applications, statusFilter, searchQuery, selectedProcedure, selectedOfficer, sortOrder]);

  const hasFilters = Boolean(
    searchQuery || categoryId || deadlineFilter || selectedProcedure !== 'ALL' || selectedOfficer !== 'ALL' ||
    submittedRange.from || submittedRange.to
  );
  const invalidRange = Boolean(submittedRange.from && submittedRange.to && submittedRange.from > submittedRange.to);
  const clearFilters = () => {
    setSearchQuery('');
    onCategoryChange?.(null);
    onDeadlineFilterChange?.('');
    setSelectedProcedure('ALL');
    setSelectedOfficer('ALL');
    onSubmittedRangeChange?.({ from: '', to: '' });
  };


  // Nhãn trạng thái dùng chung (ApplicationStatusBadge); hồ sơ gửi lại giữ nhãn ưu tiên nếu có
  function renderStatusBadge(status: ApplicationStatus, priorityBadge?: string) {
    return <ApplicationStatusBadge status={status} label={status === 'RESUBMITTED' ? priorityBadge : undefined} />;
  }

  return (
    <section aria-label="Quản lý danh sách hồ sơ" className="space-y-5">

      {/* Phạm vi hàng đợi (ưu tiên mềm theo lĩnh vực) */}
      {queueTab && onQueueTabChange && (
        <div className="space-y-2">
          <div role="tablist" aria-label="Phạm vi hồ sơ" className="workspace-tabs">
            {QUEUE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={queueTab === tab.id}
                onClick={() => onQueueTabChange(tab.id)}
                className="workspace-tab"
              >
                {tab.label}
              </button>
            ))}
          </div>
          {queueTab === 'my-categories' && myCategoryIds.length === 0 && !categoryHintDismissed && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <p className="min-w-0 flex-1">
                Bạn chưa được gán lĩnh vực. Bạn vẫn tự nhận được hồ sơ, nhưng Quản lý chỉ phân công được hồ sơ thuộc lĩnh vực đã gán cho bạn; hãy đề nghị Quản lý gán lĩnh vực.
              </p>
              <button type="button" onClick={dismissCategoryHint} className="min-h-9 shrink-0 rounded-lg px-2.5 font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800">
                Đã hiểu
              </button>
            </div>
          )}
        </div>
      )}

      {/* Filter Toolbar — mọi ô có nhãn 12px (nhãn ngắn hiển thị, tên đầy đủ cho trình đọc màn hình qua aria-label),
          hai hàng thẳng; chân thanh lọc gồm số kết quả, Xóa bộ lọc và Làm mới. */}
      <div className="admin-card list-filter">
        <div className="list-filter-grid">
          <div className="f-search min-w-0">
            <label htmlFor="search-app-input" className="f-label">Tìm kiếm hồ sơ</label>
            <SearchInput
              id="search-app-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClear={() => setSearchQuery('')}
              placeholder="Mã hồ sơ, họ tên người dân..."
            />
          </div>

          {onSubmittedRangeChange && <fieldset className="f-dates min-w-0">
            <legend className="sr-only">Lọc theo ngày gửi</legend>
            <div className="min-w-0">
              <label htmlFor="filter-submitted-from" className="f-label">Gửi từ</label>
              <DateField
                id="filter-submitted-from"
               
                value={submittedRange.from}
                max={submittedRange.to || undefined}
                onChange={(e) => onSubmittedRangeChange({ ...submittedRange, from: e.target.value })}
                aria-invalid={invalidRange}
                aria-describedby={invalidRange ? 'filter-submitted-error' : undefined}
                className="w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 py-2 text-[13px] text-slate-800 focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="filter-submitted-to" className="f-label">Đến ngày</label>
              <DateField
                id="filter-submitted-to"
               
                value={submittedRange.to}
                min={submittedRange.from || undefined}
                onChange={(e) => onSubmittedRangeChange({ ...submittedRange, to: e.target.value })}
                aria-invalid={invalidRange}
                aria-describedby={invalidRange ? 'filter-submitted-error' : undefined}
                className="w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 py-2 text-[13px] text-slate-800 focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100"
              />
            </div>
          </fieldset>}

          <div className="f-sort min-w-0">
            <label htmlFor="filter-sort-select" className="f-label">Sắp xếp</label>
            <Select
              id="filter-sort-select"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
            >
              <option value="newest">Mới nhất trước</option>
              <option value="oldest">Cũ nhất trước</option>
            </Select>
          </div>

          {onDeadlineFilterChange && (
            <div className="f-overdue min-w-0">
              <label htmlFor="filter-deadline-select" className="f-label">Hạn tiền kiểm</label>
              <Select id="filter-deadline-select" value={deadlineFilter} onChange={(e) => onDeadlineFilterChange(e.target.value)}>
                {DEADLINE_FILTER_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </div>
          )}

          {invalidRange && (
            <p id="filter-submitted-error" role="alert" className="f-error">
              Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.
            </p>
          )}

          {/* Cùng loại ô chọn với Lĩnh vực (danh sách nổi của trình duyệt, không xô lệch bố cục khi mở) */}
          <div className="f-proc min-w-0">
            <label htmlFor="filter-proc-select" className="f-label">Thủ tục</label>
            <Select
              id="filter-proc-select"
              aria-label="Lọc theo thủ tục"
              value={selectedProcedure}
              onChange={(e) => setSelectedProcedure(e.target.value)}
            >
              <option value="ALL">Tất cả thủ tục ({procedureOptions.length})</option>
              {/* Danh sách của ô chọn chuẩn rộng theo tên dài nhất; tên thủ tục có thể > 150 ký tự nên rút gọn chữ hiển thị
                  (giá trị lọc vẫn là tên đầy đủ, rê chuột xem đủ qua title). */}
              {procedureOptions.map((proc) => (
                <option key={proc} value={proc} title={proc}>
                  {shortOptionLabel(proc)}
                </option>
              ))}
            </Select>
          </div>

          <div className="f-cat min-w-0">
            <span className="f-label" aria-hidden="true">Lĩnh vực</span>
            <Select
              id="filter-category-select"
              aria-label="Lọc theo lĩnh vực"
              value={categoryId ?? ''}
              disabled={!onCategoryChange}
              onChange={(e) => onCategoryChange?.(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Tất cả lĩnh vực</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.categoryName}
                </option>
              ))}
            </Select>
          </div>

          <div className="f-officer min-w-0">
            <label htmlFor="filter-officer-select" className="f-label">Cán bộ phụ trách</label>
            <Select
              id="filter-officer-select"
              value={selectedOfficer}
              onChange={(e) => setSelectedOfficer(e.target.value)}
            >
              <option value="ALL">Mọi cán bộ</option>
              {officerOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              <option value="Chưa phân công">Chưa phân công</option>
            </Select>
          </div>
        </div>

        <div className="list-filter-foot">
          <div className="flex items-center gap-3">
            <span aria-live="polite">
              {isLoading ? 'Đang tải danh sách hồ sơ…' : errorMessage ? 'Chưa tải được danh sách hồ sơ' : <>Tìm thấy <strong>{filteredApps.length}</strong> hồ sơ phù hợp</>}
            </span>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="font-semibold text-red-700 hover:underline"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>

          {onRefresh && (
            <RefreshButton onClick={onRefresh} loading={Boolean(isRefreshing || isLoading)} />
          )}
        </div>
      </div>

{/* Semantic Application Table */}
      <div className="admin-card overflow-hidden">
        <div className="admin-table-wrap">
          <table className="min-w-[820px]" aria-label="Bảng danh sách hồ sơ hành chính">
            <thead>
              <tr>
                {/* Màn 1366px: mã hồ sơ, tên, ngày và trạng thái không xuống dòng (L24). */}
                <th scope="col" className="whitespace-nowrap">Mã hồ sơ</th>
                <th scope="col" className="whitespace-nowrap">Người dân</th>
                <th scope="col">Thủ tục</th>
                <th scope="col" className="whitespace-nowrap">Ngày gửi</th>
                <th scope="col" className="whitespace-nowrap">Cán bộ</th>
                <th scope="col" className="whitespace-nowrap">Trạng thái</th>
                <th scope="col" className="sticky right-0 z-10 bg-slate-50 text-right shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.35)]">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <TableSkeletonRows
                  columns={7}
                  rows={6}
                  cellClassName="px-4 py-3.5 first:pl-5 last:pr-5"
                  columnWidths={['w-28 font-mono', 'w-32', 'w-56', 'w-24', 'w-28', 'w-28', 'ml-auto w-24']}
                  lastCellClassName="sticky right-0 z-10 bg-white text-right shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.35)]"
                />
              ) : errorMessage ? (
                <tr>
                  <td colSpan={7} className="p-4">
                    <ErrorAlert retrying={isRefreshing} onRetry={onRefresh}>{errorMessage}</ErrorAlert>
                  </td>
                </tr>
              ) : filteredApps.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    {hasFilters ? (
                      <EmptyState
                        icon={Funnel}
                        title="Không có hồ sơ phù hợp với bộ lọc."
                        description="Thử bỏ bớt điều kiện lọc để xem thêm hồ sơ."
                        action={<Button size="toolbar" variant="outline" onClick={clearFilters}>Xóa bộ lọc</Button>}
                      />
                    ) : queueTab === 'my-categories' && onQueueTabChange ? (
                      <EmptyState
                        title="Không có hồ sơ mới trong lĩnh vực của bạn."
                        description="Bạn vẫn có thể hỗ trợ xử lý hồ sơ thuộc lĩnh vực khác trong phường."
                        action={<Button size="toolbar" onClick={() => onQueueTabChange('ward')}>Xem hồ sơ toàn phường</Button>}
                      />
                    ) : queueTab === 'mine' && onQueueTabChange ? (
                      <EmptyState
                        title="Bạn chưa phụ trách hồ sơ nào ở mục này."
                        description="Nhận hồ sơ mới từ hàng đợi để bắt đầu kiểm tra."
                        action={<Button size="toolbar" onClick={() => onQueueTabChange('my-categories')}>Mở hàng đợi lĩnh vực của tôi</Button>}
                      />
                    ) : (
                      <EmptyState title="Chưa có hồ sơ nào." description="Hồ sơ công dân gửi tiền kiểm sẽ xuất hiện tại đây." />
                    )}
                  </td>
                </tr>
              ) : (
                filteredApps.map((app) => (
                  <tr
                    key={app.id}
                    className="hover:bg-slate-50/80 transition-colors group"
                  >
                    {/* Mã HS */}
                    <td className="whitespace-nowrap font-mono text-xs font-semibold text-slate-950">
                      <div className="flex items-center gap-1.5">
                        <span>{app.applicationNumber}</span>
                        {app.currentVersion > 1 && (
                          <span className="rounded px-1.5 py-0.5 text-[11px] font-semibold bg-purple-100 text-purple-800">
                            V{app.currentVersion}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Người dân */}
                    <td className="min-w-32">
                      <strong className="block font-semibold text-slate-900">{app.citizen.fullName}</strong>
                      {app.citizen.citizenId !== '—' && (
                        <span className="block text-[11px] text-slate-500 font-mono">{app.citizen.citizenId}</span>
                      )}
                    </td>

                    {/* Thủ tục */}
                    <td>
                      {/* FE-18: giới hạn bề rộng ở phần tử bên trong (bảng tự giãn bỏ qua max-width của ô), tên dài cắt 2 dòng. */}
                      <span className="line-clamp-2 max-w-[14rem] break-words font-medium text-slate-900 2xl:max-w-xs" title={app.procedureName}>
                        {app.procedureName}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                        <span>{app.procedureCategory}</span>
                        {isOutside(app) && (
                          <span className="rounded px-1.5 py-0.5 font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                            Ngoài lĩnh vực
                          </span>
                        )}
                      </span>
                    </td>

                    {/* Ngày gửi */}
                    <td className="text-slate-600 whitespace-nowrap">
                      {/* Ngày và giờ hai dòng để bảng vừa màn 1366px, nhãn trạng thái không bị cột Thao tác che (L24). */}
                      <div>{app.submittedAt.split(' ')[0]}</div>
                      {app.submittedAt.includes(' ') && <div className="text-xs text-slate-500">{app.submittedAt.split(' ').slice(1).join(' ')}</div>}
                      {/* DEADLINE-OUTCOME-01: BE tính sẵn kết quả hạn, kể cả hồ sơ đã xong nhưng trễ; BE cũ chưa trả thì tự tính như trước. */}
                      {app.deadlineOutcome ? (
                        <div className="mt-1"><DeadlineOutcomeBadge outcome={app.deadlineOutcome} dueAtUtc={app.dueAtUtc} /></div>
                      ) : app.dueAtUtc && app.status !== 'DOCUMENTS_READY' && app.status !== 'OFFICIALLY_RECEIVED' && app.status !== 'REJECTED' && app.status !== 'CANCELLED' && (
                        <div className="mt-1">
                          {app.urgency === 'overdue' ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-red-100 text-red-800 border border-red-200">
                              Quá hạn
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              Hạn: {formatDate(app.dueAtUtc)}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Cán bộ */}
                    <td className="max-w-[9rem] text-slate-600">
                      {app.assignedOfficer === 'Chưa phân công' ? (
                        <span className="text-slate-400 italic">—</span>
                      ) : (
                        <span className="font-semibold text-slate-800">{app.assignedOfficer}</span>
                      )}
                    </td>

                    {/* Trạng thái */}
                    <td className="whitespace-nowrap">
                      {renderStatusBadge(app.status, app.priorityBadge)}
                    </td>

                    {/* Actions */}
                    {/* Ghim cột thao tác bên phải để không phải cuộn ngang mới thấy nút Nhận xử lý */}
                    <td className="sticky right-0 z-10 bg-white text-right whitespace-nowrap shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.35)] group-hover:bg-slate-50">
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Quick Preview button */}
                        <button
                          type="button"
                          onClick={() => onQuickPreview(app)}
                          className="ws-row-btn gap-1"
                          title="Xem trước thông tin tóm tắt"
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>Xem</span>
                        </button>

                        {/* Primary Contextual Action */}
                        {app.status === 'SUBMITTED_FOR_REVIEW' && (
                          <button
                            type="button"
                            onClick={() => onTakeApplication(app.id)}
                            className="ws-row-btn is-primary"
                          >
                            <span>Nhận xử lý</span>
                          </button>
                        )}

                        {app.status === 'UNDER_REVIEW' && (
                          <button
                            type="button"
                            onClick={() => onOpenReviewWorkspace(app)}
                            className="ws-row-btn is-primary"
                          >
                            <span>Tiếp tục</span>
                          </button>
                        )}

                        {app.status === 'RESUBMITTED' && (
                          currentUserId && app.assignedOfficerId?.toLowerCase() === currentUserId.toLowerCase() ? (
                            <button
                              type="button"
                              onClick={() => onTakeApplication(app.id)}
                              className="ws-row-btn is-primary"
                            >
                              <span>Xem lại</span>
                            </button>
                          ) : (
                            <span className="text-xs text-slate-500">Chờ cán bộ phụ trách</span>
                          )
                        )}

                        {(app.status === 'DOCUMENTS_READY' || app.status === 'APPROVED' || app.status === 'READY_TO_SUBMIT' || app.status === 'NEED_REVISION' || app.status === 'OFFICIALLY_RECEIVED') && (
                          <button
                            type="button"
                            onClick={() => onOpenReviewWorkspace(app)}
                            className="ws-row-btn"
                          >
                            <span>Chi tiết</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Pagination Footer */}
        {pagination && (
          <Pagination
            className="border-t border-slate-100 px-4 py-3"
            label="Phân trang hàng đợi"
            page={pagination.currentPage}
            total={pagination.totalItems}
            pageSize={pagination.pageSize}
            unit="hồ sơ trong hàng đợi"
            disabled={pagination.isFetching}
            onPageChange={(next) => (next < pagination.currentPage ? pagination.onPrevPage() : pagination.onNextPage())}
          />
        )}
      </div>
    </section>
  );
};
