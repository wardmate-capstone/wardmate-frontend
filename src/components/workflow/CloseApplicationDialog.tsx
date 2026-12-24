import axios from 'axios';
import { ActionForm } from '@/components/staffing/shared';
import { toast } from '@/components/ui/Toast';
import { workflowApi, workflowError } from '@/lib/api/workflow';

/** Trạng thái Quản lý được đóng hồ sơ (WARD-LIFECYCLE-1223). Giấy tờ sẵn sàng trở đi không đóng được. */
export const CLOSABLE_STATUSES = new Set(['SUBMITTED', 'UNDER_REVIEW', 'NEED_REVISION']);
export const canCloseApplication = (status: string | null | undefined) => CLOSABLE_STATUSES.has((status ?? '').toUpperCase());

export type ClosableApplication = { id: string; applicationCode?: string | null; procedureTitle?: string | null; assignmentVersion?: number | null };

function errorCode(error: unknown): string | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  const data = error.response?.data as { code?: string; extensions?: { code?: string } } | undefined;
  return data?.code ?? data?.extensions?.code;
}

/**
 * Quản lý đóng hồ sơ tiền kiểm của phường. Dùng chữ "Đóng hồ sơ", không dùng "Từ chối":
 * đây là kết thúc tiền kiểm, không phải quyết định hành chính. Lý do được gửi cho công dân.
 */
export function CloseApplicationDialog({ application, onClose, onClosed }: { application: ClosableApplication; onClose: () => void; onClosed?: () => void }) {
  const code = application.applicationCode || `HS-${application.id.slice(0, 8).toUpperCase()}`;
  return (
    <ActionForm
      title="Đóng hồ sơ"
      description={`Hồ sơ ${code}${application.procedureTitle ? ` · ${application.procedureTitle}` : ''}`}
      onClose={onClose}
      fields={[{ name: 'reason', label: 'Lý do gửi công dân', type: 'textarea', max: 500, placeholder: 'Ví dụ: Công dân không bổ sung giấy tờ sau nhiều lần nhắc.' }]}
      submitLabel="Đóng hồ sơ"
      successMessage={false}
      validate={(v) => {
        const length = v.reason.trim().length;
        return length < 5 || length > 500 ? 'Lý do cần từ 5 đến 500 ký tự.' : undefined;
      }}
      describeError={(e) => {
        const c = errorCode(e);
        if (c === 'invalid_input') return 'Lý do cần từ 5 đến 500 ký tự.';
        if (c === 'application.invalid_status') return 'Hồ sơ không còn đóng được (đã đổi trạng thái). Đóng hộp thoại và tải lại danh sách.';
        if (c === 'application.version_conflict') return 'Phân công hồ sơ vừa thay đổi. Đóng hộp thoại, tải lại rồi thử lại.';
        if (axios.isAxiosError(e) && e.response?.status === 403) return 'Bạn không có quyền đóng hồ sơ này. Nếu vừa được cấp quyền, hãy đăng nhập lại.';
        return workflowError(e);
      }}
      submit={async (v) => {
        await workflowApi.managerCancelApplication(application.id, { reason: v.reason, expectedAssignmentVersion: application.assignmentVersion });
        toast.success(`Đã đóng hồ sơ ${code}.`);
        onClosed?.();
      }}
    >
      <div role="note" className="grid gap-0.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <p>Lý do sẽ gửi cho công dân, không ghi nội dung nội bộ.</p>
        <p>Hồ sơ đã đóng không mở lại được.</p>
      </div>
    </ActionForm>
  );
}
