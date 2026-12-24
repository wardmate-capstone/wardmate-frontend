import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getWardDirectory } from "@/lib/api";
import { Plus, Trash } from "@phosphor-icons/react";
import {
  Button,
  TableSkeletonRows,
  ConfirmDeleteModal,
  LIST_SEARCH_THRESHOLD,
  ListSelect,
  RefreshButton,
  SearchInput,
  Select,
} from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import { matchesSearch } from "@/lib/utils";
import { getInitials } from "@/hooks/useUserProfile";
import { toast } from "@/components/ui/Toast";
import { createFrontDeskAccount, authErrorMessage } from "@/lib/api";
import type { Category } from "@/lib/api/procedures";
import { ManagerProfileItem } from "../types";

interface ManagerProfilesViewProps {
  profiles: ManagerProfileItem[];
  total: number;
  page: number;
  pageSize: number;
  isLoading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onPageChange: (newPage: number) => void;
  search: string;
  onSearchChange: (value: string) => void;
  assignedCategory?: number;
  onAssignedCategoryChange: (value?: number) => void;
  categories: Category[];
  onAssignCategories: (
    profile: ManagerProfileItem,
    categories: number[],
  ) => Promise<void>;
  onSaveProfile: (
    profile: ManagerProfileItem,
  ) => Promise<boolean | void> | void;
  onDeleteProfile?: (userId: string) => Promise<boolean | void> | void;
  onToggleStatus?: (
    profile: ManagerProfileItem,
  ) => Promise<boolean | void> | void;
  onSelectProfile?: (profile: ManagerProfileItem) => void;
  onFrontDeskCreated?: () => void;
}

function formatCCCD(val?: string | null): string {
  if (!val) return "";
  const digits = val.replace(/\D/g, "").slice(0, 12);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  if (digits.length <= 9)
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
}

const VISIBLE_CATEGORIES = 2;

/** Chỉ hiện vài lĩnh vực đầu cho gọn bảng; bấm "+N lĩnh vực" để xem đủ. Lĩnh vực đang lọc luôn đứng đầu. */
function AssignedCategories({
  ids,
  categories,
  first,
}: {
  ids: number[];
  categories: Category[];
  first?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!ids.length)
    return (
      <span className="mt-1 block text-xs text-slate-500">
        Chưa phân công lĩnh vực
      </span>
    );
  const sorted =
    first !== undefined && ids.includes(first)
      ? [first, ...ids.filter((id) => id !== first)]
      : ids;
  const hidden = ids.length - VISIBLE_CATEGORIES;
  return (
    <div className="mt-1 flex max-w-sm flex-wrap items-center gap-1">
      {(expanded ? sorted : sorted.slice(0, VISIBLE_CATEGORIES)).map((id) => {
        const name =
          categories.find((category) => category.id === id)?.categoryName ||
          `#${id}`;
        return (
          <span
            key={id}
            title={name}
            className={`rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600 ${expanded ? "" : "max-w-[10rem] truncate"}`}
          >
            {name}
          </span>
        );
      })}
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="rounded-md px-1.5 py-0.5 text-xs font-semibold text-red-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800"
        >
          {expanded ? "Thu gọn" : `+${hidden} lĩnh vực`}
        </button>
      )}
    </div>
  );
}

export const ManagerProfilesView: React.FC<ManagerProfilesViewProps> = ({
  profiles,
  total,
  page,
  pageSize,
  isLoading = false,
  error = null,
  onRefresh,
  onPageChange,
  search,
  onSearchChange,
  assignedCategory,
  onAssignedCategoryChange,
  categories,
  onAssignCategories,
  onDeleteProfile,
  onToggleStatus,
  onSelectProfile,
  onFrontDeskCreated,
}) => {
  const wards = useQuery({
    queryKey: ["wards", "directory"],
    queryFn: getWardDirectory,
  });
  const [query, setQuery] = useState(search);
  const [statusFilter, setStatusFilter] = useState<string>("ACTIVE"); // Mặc định lọc cán bộ Đang hoạt động
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [categoryProfile, setCategoryProfile] = useState<ManagerProfileItem>();
  const [selectedCategories, setSelectedCategories] = useState<number[]>([]);
  const [categorySearch, setCategorySearch] = useState("");
  const shownCategories = categories.filter((category) =>
    matchesSearch(categorySearch, category.categoryName),
  );
  const [categorySubmitting, setCategorySubmitting] = useState(false);
  const [accountToToggle, setAccountToToggle] =
    useState<ManagerProfileItem | null>(null);
  const [togglingBusy, setTogglingBusy] = useState(false);

  // Modal tạo cán bộ Một cửa (API 55)
  const [fdModalOpen, setFdModalOpen] = useState(false);
  const [fdSubmitting, setFdSubmitting] = useState(false);
  const [fdData, setFdData] = useState({
    username: "",
    email: "",
    password: "",
    fullName: "",
  });

  async function handleCreateFrontDesk(e: React.FormEvent) {
    e.preventDefault();
    if (
      !fdData.username.trim() ||
      !fdData.email.trim() ||
      !fdData.password.trim() ||
      !fdData.fullName.trim()
    ) {
      toast.error("Vui lòng điền đầy đủ các thông tin bắt buộc.");
      return;
    }
    setFdSubmitting(true);
    try {
      await createFrontDeskAccount({
        username: fdData.username.trim(),
        email: fdData.email.trim(),
        password: fdData.password,
        fullName: fdData.fullName.trim(),
        wardId: null, // Manager không cần truyền wardId, Backend tự lấy wardId của Manager
      });
      toast.success(`Đã tạo tài khoản cán bộ Một cửa cho ${fdData.fullName}.`);
      setFdModalOpen(false);
      setFdData({ username: "", email: "", password: "", fullName: "" });
      if (onFrontDeskCreated) onFrontDeskCreated();
      else if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(authErrorMessage(err));
    } finally {
      setFdSubmitting(false);
    }
  }

  const [itemToDelete, setItemToDelete] = useState<ManagerProfileItem | null>(
    null,
  );

  async function handleConfirmDelete() {
    if (!itemToDelete?.userId || !onDeleteProfile) return;
    try {
      setDeletingId(itemToDelete.userId);
      await onDeleteProfile(itemToDelete.userId);
      setItemToDelete(null);
    } catch {
      // Handled in parent
    } finally {
      setDeletingId(null);
    }
  }

  const filteredProfiles = profiles.filter((p) => {
    if (statusFilter === "ACTIVE" && p.isActive === false) return false;
    if (statusFilter === "LOCKED" && p.isActive !== false) return false;
    return true;
  });

  return (
    <section className="admin-card admin-table-card admin-content-card">
      {/* Toolbar */}
      <div className="admin-toolbar flex flex-wrap items-center justify-between gap-3 p-4 border-b border-slate-100">
        <form
          className="relative w-full min-w-0 flex-1 sm:w-auto sm:min-w-[280px]"
          onSubmit={(event) => {
            event.preventDefault();
            onSearchChange(query.trim());
          }}
        >
          <SearchInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => {
              setQuery("");
              onSearchChange("");
            }}
            placeholder="Tìm họ tên, email hoặc số CCCD..."
          />
          <button type="submit" className="sr-only">
            Tìm kiếm
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <ListSelect
              id="profile-filter-category"
              ariaLabel="Lọc theo lĩnh vực phụ trách"
              floating
              value={assignedCategory ? String(assignedCategory) : ""}
              onChange={(value) =>
                onAssignedCategoryChange(value ? Number(value) : undefined)
              }
              placeholder="Tất cả lĩnh vực"
              searchable={categories.length > LIST_SEARCH_THRESHOLD}
              searchPlaceholder="Tìm lĩnh vực…"
              className="min-h-11 rounded-lg border-slate-200 py-2 text-xs font-semibold text-slate-700 [&>span]:truncate"
              options={[
                { value: "", label: "Tất cả lĩnh vực" },
                ...categories.map((category) => ({
                  value: String(category.id),
                  label: category.categoryName,
                })),
              ]}
            />
          </div>

          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Lọc theo trạng thái tài khoản"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="LOCKED">Đang tạm khóa</option>
          </Select>

          {onRefresh && (
            <RefreshButton onClick={onRefresh} loading={isLoading} />
          )}

          <button
            type="button"
            className="admin-primary-action"
            onClick={() => setFdModalOpen(true)}
          >
            <Plus size={16} weight="bold" />
            <span>Thêm Cán bộ Một cửa</span>
          </button>
        </div>
      </div>

      {/* Error notification if any */}
      {error && (
        <div className="p-4 mx-4 my-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <strong className="block font-bold mb-0.5 text-amber-950">
              {error.includes("quyền") ||
              error.includes("403") ||
              error.includes("forbidden")
                ? "Chưa phân bổ Phường công tác"
                : "Thông báo từ hệ thống"}
            </strong>
            <p>
              {error.includes("quyền") ||
              error.includes("403") ||
              error.includes("forbidden")
                ? "Tài khoản Quản lý cán bộ của bạn chưa được phân bổ Phường công tác trong hệ thống. Vui lòng liên hệ Quản trị viên hệ thống để gán Phường trước khi quản lý cán bộ Một cửa."
                : error}
            </p>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="font-bold underline shrink-0 hover:text-amber-950"
            >
              Thử lại
            </button>
          )}
        </div>
      )}

      {/* Table */}
      {wards.isError && (
        <p
          role="alert"
          className="flex flex-wrap items-center gap-2 text-sm text-amber-800"
        >
          Chưa tải được danh mục tên phường.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void wards.refetch()}
          >
            Thử tải lại tên phường
          </button>
        </p>
      )}
      <div className="admin-table-wrap">
        <table className="mgr-stack min-w-[720px]">
          <thead>
            <tr>
              <th className="min-w-[210px] whitespace-nowrap">Cán bộ</th>
              <th className="min-w-[220px] whitespace-nowrap">
                Đơn vị & lĩnh vực
              </th>
              <th className="min-w-[100px] whitespace-nowrap">Trạng thái</th>
              <th className="min-w-[240px] whitespace-nowrap text-right">
                Thao tác
              </th>
            </tr>
          </thead>
          <tbody>
            {isLoading && filteredProfiles.length === 0 ? (
              <TableSkeletonRows
                columns={4}
                rows={5}
                columnWidths={["w-44", "w-48", "w-24", "ml-auto w-36"]}
                lastCellClassName="text-right"
              />
            ) : (
              filteredProfiles.map((item) => (
                <tr key={item.userId || item.identityNumber}>
                  <td>
                    <div className="admin-person flex items-center gap-3">
                      <span className="size-9 rounded-full bg-red-100 text-red-900 font-bold text-xs flex items-center justify-center shrink-0">
                        {getInitials(item.fullName)}
                      </span>
                      <p>
                        <strong className="block text-[13px] font-semibold text-slate-900">
                          {item.fullName}
                        </strong>
                        <span className="block text-xs text-slate-500">
                          {item.email || `@${item.username}`}
                        </span>
                        {item.identityNumber && (
                          <span className="block font-mono text-xs text-slate-500">
                            CCCD: {formatCCCD(item.identityNumber)}
                          </span>
                        )}
                      </p>
                    </div>
                  </td>
                  <td data-label="Đơn vị & lĩnh vực">
                    <strong className="block text-[13px] font-medium text-slate-800">
                      {!item.wardCode
                        ? "Chưa gán phường"
                        : wards.data?.find(
                            (ward) =>
                              ward.code.toLowerCase() ===
                              item.wardCode?.toLowerCase(),
                          )?.name ||
                          (wards.isPending
                            ? "Đang tải tên phường…"
                            : "Chưa lấy được tên phường")}
                    </strong>
                    <AssignedCategories
                      ids={item.assignedCategories ?? []}
                      categories={categories}
                      first={assignedCategory}
                    />
                  </td>
                  <td data-label="Trạng thái">
                    <span
                      className={`admin-status-badge ${
                        item.isActive !== false ? "is-success" : "is-warning"
                      }`}
                    >
                      {item.isActive !== false ? "Hoạt động" : "Tạm khóa"}
                    </span>
                  </td>
                  <td className="mgr-stack-actions text-right" data-label="">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-red-900 transition-colors"
                        onClick={() => {
                          setCategorySearch("");
                          setCategoryProfile(item);
                          setSelectedCategories(item.assignedCategories ?? []);
                        }}
                      >
                        Phân công lĩnh vực
                      </button>
                      <button
                        type="button"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-red-900 transition-colors"
                        onClick={() => {
                          if (onSelectProfile) {
                            onSelectProfile(item);
                          }
                        }}
                      >
                        Xem chi tiết
                      </button>
                      {onToggleStatus && item.userId && (
                        <button
                          type="button"
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                            item.isActive !== false
                              ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                              : "border-green-300 bg-green-50 text-green-800 hover:bg-green-100"
                          }`}
                          title={
                            item.isActive !== false
                              ? "Tạm khóa tài khoản cán bộ"
                              : "Kích hoạt tài khoản cán bộ"
                          }
                          onClick={() => setAccountToToggle(item)}
                        >
                          {item.isActive !== false ? "Tạm khóa" : "Kích hoạt"}
                        </button>
                      )}
                      {onDeleteProfile && item.userId && (
                        <button
                          type="button"
                          aria-label={`Xóa hồ sơ cá nhân của ${item.fullName}`}
                          title={
                            item.hasProfile === false
                              ? "Cán bộ chưa có dữ liệu hồ sơ cá nhân để xóa"
                              : "Xóa dữ liệu hồ sơ cá nhân của cán bộ"
                          }
                          disabled={
                            deletingId === item.userId ||
                            item.hasProfile === false
                          }
                          className="rounded-lg border border-red-200 bg-white p-1.5 text-xs text-red-600 hover:bg-red-50 hover:text-red-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                          onClick={() => setItemToDelete(item)}
                        >
                          <Trash size={16} />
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

      {!isLoading && filteredProfiles.length === 0 && (
        <p className="admin-empty p-8 text-center text-xs text-slate-500">
          {query || assignedCategory || statusFilter !== "ALL"
            ? "Không tìm thấy cán bộ nào phù hợp với bộ lọc tìm kiếm, lĩnh vực hoặc trạng thái."
            : "Chưa có cán bộ nào trong danh sách quản lý."}
        </p>
      )}

      <Modal
        open={!!categoryProfile}
        onOpenChange={(open) => {
          if (!open && !categorySubmitting) setCategoryProfile(undefined);
        }}
        title="Phân công lĩnh vực phụ trách"
        footer={
          <>
            <Button
              variant="outline"
              disabled={categorySubmitting}
              onClick={() => setCategoryProfile(undefined)}
            >
              Hủy
            </Button>
            <button
              type="button"
              disabled={categorySubmitting}
              className="admin-primary-action"
              onClick={async () => {
                if (!categoryProfile) return;
                setCategorySubmitting(true);
                try {
                  await onAssignCategories(categoryProfile, selectedCategories);
                  setCategoryProfile(undefined);
                } finally {
                  setCategorySubmitting(false);
                }
              }}
            >
              {categorySubmitting ? "Đang lưu..." : "Lưu phân công"}
            </button>
          </>
        }
      >
        {categories.length > LIST_SEARCH_THRESHOLD && (
          <SearchInput
            containerClassName="mb-3"
            aria-label="Tìm lĩnh vực"
            placeholder="Tìm lĩnh vực…"
            value={categorySearch}
            onChange={(event) => setCategorySearch(event.target.value)}
            onClear={() => setCategorySearch("")}
          />
        )}
        {categories.length > 0 &&
          (() => {
            // Chọn tất cả áp dụng cho các lĩnh vực đang hiện (theo ô tìm kiếm); bấm lại để bỏ chọn.
            const shownIds = shownCategories.map((category) => category.id);
            const allShownSelected =
              shownIds.length > 0 &&
              shownIds.every((id) => selectedCategories.includes(id));
            return (
              <div className="mb-2 flex items-center justify-between gap-3">
                <p
                  className="text-xs font-medium text-slate-600"
                  aria-live="polite"
                >
                  Đã chọn {selectedCategories.length}/{categories.length} lĩnh
                  vực
                </p>
                {shownIds.length > 0 && (
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={allShownSelected}
                      disabled={categorySubmitting}
                      onChange={(event) =>
                        setSelectedCategories((current) =>
                          event.target.checked
                            ? [...new Set([...current, ...shownIds])]
                            : current.filter((id) => !shownIds.includes(id)),
                        )
                      }
                    />
                    Chọn tất cả
                  </label>
                )}
              </div>
            );
          })()}
        {categories.length > 0 && !shownCategories.length && (
          <p className="text-sm text-slate-500">
            Không tìm thấy lĩnh vực phù hợp.
          </p>
        )}
        <div className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
          {shownCategories.map((category) => (
            <label
              key={category.id}
              className="flex min-h-11 items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <input
                type="checkbox"
                checked={selectedCategories.includes(category.id)}
                disabled={categorySubmitting}
                onChange={(event) =>
                  setSelectedCategories((current) =>
                    event.target.checked
                      ? [...current, category.id]
                      : current.filter((id) => id !== category.id),
                  )
                }
              />
              <span>{category.categoryName}</span>
            </label>
          ))}
          {!categories.length && (
            <p className="text-sm text-slate-500">
              Chưa có danh mục thủ tục để phân công.
            </p>
          )}
        </div>
      </Modal>

      {/* Pagination */}
      {!isLoading && Math.ceil(total / pageSize) > 1 && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 p-4 text-xs text-slate-600">
          <span>
            Trang {page} / {Math.ceil(total / pageSize)} · Tổng cộng {total} cán
            bộ
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ‹ Trước
            </button>
            <button
              type="button"
              disabled={page >= Math.ceil(total / pageSize)}
              onClick={() => onPageChange(page + 1)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Sau ›
            </button>
          </div>
        </div>
      )}

      {/* Modal Xem chi tiết hồ sơ công dân */}

      {/* Modal tạo tài khoản cán bộ Một cửa (API 55) */}
      {fdModalOpen && (
        <Modal
          open={fdModalOpen}
          onOpenChange={setFdModalOpen}
          title="Tạo tài khoản cán bộ Một cửa"
        >
          <form onSubmit={handleCreateFrontDesk} className="space-y-4 py-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Họ và tên cán bộ *
              </label>
              <input
                type="text"
                required
                placeholder="Ví dụ: Trần Minh Hoàng"
                value={fdData.fullName}
                onChange={(e) =>
                  setFdData({ ...fdData, fullName: e.target.value })
                }
                className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Tên đăng nhập *
              </label>
              <input
                type="text"
                required
                placeholder="Ví dụ: hoang.tm"
                value={fdData.username}
                onChange={(e) =>
                  setFdData({ ...fdData, username: e.target.value })
                }
                className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Email công vụ *
              </label>
              <input
                type="email"
                required
                placeholder="hoang.tm@phuong.gov.vn"
                value={fdData.email}
                onChange={(e) =>
                  setFdData({ ...fdData, email: e.target.value })
                }
                className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Mật khẩu khởi tạo * (ít nhất 8 ký tự, có chữ hoa & ký tự đặc
                biệt)
              </label>
              <input
                type="password"
                required
                placeholder="••••••••"
                value={fdData.password}
                onChange={(e) =>
                  setFdData({ ...fdData, password: e.target.value })
                }
                className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setFdModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 rounded-lg border border-slate-200 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={fdSubmitting}
                className="admin-primary-action"
              >
                {fdSubmitting ? "Đang tạo..." : "Tạo tài khoản"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal xác nhận xóa hồ sơ cá nhân */}
      <ConfirmDeleteModal
        open={Boolean(itemToDelete)}
        onOpenChange={(open) => {
          if (!open) setItemToDelete(null);
        }}
        title="Xác nhận xóa dữ liệu hồ sơ cá nhân"
        description={`Bạn có chắc chắn muốn xóa thông tin hồ sơ cá nhân (CCCD, họ tên khai sinh, ngày sinh, địa chỉ) của cán bộ ${itemToDelete?.fullName ?? ""}? Tài khoản đăng nhập của cán bộ vẫn được giữ lại trong hệ thống.`}
        confirmLabel="Xóa dữ liệu hồ sơ"
        loading={Boolean(deletingId)}
        onConfirm={handleConfirmDelete}
      />

      {/* Modal xác nhận Tạm khóa / Kích hoạt tài khoản cán bộ */}
      {accountToToggle && (
        <Modal
          open={Boolean(accountToToggle)}
          onOpenChange={(open) => {
            if (!open) setAccountToToggle(null);
          }}
          title={
            accountToToggle.isActive !== false
              ? "Xác nhận tạm khóa tài khoản"
              : "Xác nhận kích hoạt tài khoản"
          }
        >
          <div className="space-y-4 py-2">
            <p className="text-xs sm:text-sm text-slate-600">
              {accountToToggle.isActive !== false ? (
                <>
                  Bạn có chắc chắn muốn <strong>tạm khóa</strong> tài khoản của
                  cán bộ{" "}
                  <strong className="text-slate-900">
                    {accountToToggle.fullName}
                  </strong>
                  {accountToToggle.email ? ` (${accountToToggle.email})` : ""}?
                  Cán bộ sẽ không thể đăng nhập vào hệ thống khi tài khoản bị
                  khóa.
                </>
              ) : (
                <>
                  Bạn có chắc chắn muốn <strong>kích hoạt lại</strong> tài khoản
                  của cán bộ{" "}
                  <strong className="text-slate-900">
                    {accountToToggle.fullName}
                  </strong>
                  {accountToToggle.email ? ` (${accountToToggle.email})` : ""}?
                </>
              )}
            </p>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAccountToToggle(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={togglingBusy}
                onClick={async () => {
                  if (!onToggleStatus || !accountToToggle) return;
                  setTogglingBusy(true);
                  try {
                    await onToggleStatus(accountToToggle);
                    setAccountToToggle(null);
                  } finally {
                    setTogglingBusy(false);
                  }
                }}
                className={`px-4 py-2 text-xs font-bold rounded-lg text-white transition-colors disabled:opacity-50 ${
                  accountToToggle.isActive !== false
                    ? "bg-amber-700 hover:bg-amber-800"
                    : "bg-emerald-700 hover:bg-emerald-800"
                }`}
              >
                {togglingBusy
                  ? "Đang xử lý..."
                  : accountToToggle.isActive !== false
                    ? "Tạm khóa tài khoản"
                    : "Kích hoạt tài khoản"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
};
