import { Button } from '@/components/ui';
import { ProcedureFeedback } from '@/components/ui/ProcedureFeedback';
import type { Category } from '@/lib/api/procedures';
import type { ProcedureValidationError } from '@/lib/procedureValidation';
import { ProcedureApiEditor } from './ProcedureApiEditor';
import type { Row } from './ProcedureFieldInput';

/**
 * Trang Thêm thủ tục (thay Modal cũ). Chỉ là bố cục: dữ liệu, kiểm tra, lưu và hủy do ProcedureManagerPage giữ như trước.
 */
export function ProcedureCreatePage({
  value,
  onChange,
  categories,
  validationError,
  error,
  busy,
  confirmed,
  onConfirmedChange,
  onCancel,
  onSubmit,
}: {
  value: Row;
  onChange: (value: Row) => void;
  categories: Category[];
  validationError: ProcedureValidationError | null;
  error: string;
  busy: boolean;
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  /** Cơ chế hủy hiện có (hỏi trước khi bỏ thay đổi chưa lưu). */
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    // pm-create-shell: trên desktop chiếm hết chiều cao còn lại của vùng nội dung (xem workspace-ui.css)
    <div className="pm-create-shell space-y-4">
      {/* Header chính đã có "Quản lý thủ tục / Thêm thủ tục"; tiêu đề này chỉ cho trình đọc màn hình */}
      <h1 className="sr-only">Thêm thủ tục</h1>
      <ProcedureFeedback error={error} />
      <ProcedureApiEditor
        value={value}
        validationError={validationError}
        onChange={onChange}
        categories={categories}
        disabled={busy}
        pageFooter={{
          confirm: (
            // Quyết định công khai nằm cạnh nút lưu để luôn thấy
            <label className="flex min-h-11 min-w-0 cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-red-700"
                disabled={busy}
                checked={confirmed}
                onChange={(e) => onConfirmedChange(e.target.checked)}
              />
              <span className="min-w-0">
                <span className="font-semibold text-slate-900">Tôi đã kiểm tra thông tin và xác nhận công khai thủ tục này.</span>
                <span className="mt-0.5 hidden text-xs text-slate-500 sm:block">
                  {confirmed ? 'Người dân sẽ thấy thủ tục ngay sau khi lưu.' : 'Bỏ chọn để lưu ở trạng thái ẩn; bật công khai sau trong danh sách thủ tục.'}
                </span>
              </span>
            </label>
          ),
          cancel: (
            <Button variant="ghost" size="toolbar" disabled={busy} onClick={onCancel}>
              Hủy
            </Button>
          ),
          submit: (
            <Button size="toolbar" loading={busy} onClick={onSubmit}>
              {confirmed ? 'Tạo và công khai' : 'Lưu ở trạng thái ẩn'}
            </Button>
          ),
        }}
      />
    </div>
  );
}
