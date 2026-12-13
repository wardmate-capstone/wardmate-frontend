import type { NotificationDto } from '@/lib/api/notifications';
import type { OfficerNotificationCategory, OfficerNotificationPriority } from '@/types/officer';

/**
 * FE-OFFICER-NOTIFY-1213: phân loại thông báo của cán bộ Một cửa theo mức ưu tiên.
 *
 * BE (AnalyticsSystem `NotificationInboxWorker`) chỉ có 4 type và chưa có trường priority/category,
 * nên tạm dựa vào type + tiêu đề BE đang gửi. Khi BE bổ sung trường phân loại thì đổi sang dùng trường đó.
 *
 * - high   (Cần xử lý ngay): hồ sơ được giao/phân công cho bạn, công dân gửi lại hồ sơ, Manager giao tham vấn cần trả lời.
 * - normal (Việc chung của phường): có hồ sơ mới/được trả về hàng đợi chờ cán bộ nhận.
 * - low    (Thông tin): hồ sơ đã chuyển cho cán bộ khác, lịch ca/nghỉ phép/ngày lễ, kết quả tham vấn.
 */
export function classifyOfficerNotification(
  n: Pick<NotificationDto, 'type' | 'title' | 'content'>,
): { category: OfficerNotificationCategory; priority: OfficerNotificationPriority } {
  const title = n.title.trim();
  if (title === 'Hồ sơ đã chuyển cho cán bộ khác') return { category: 'system', priority: 'low' };
  if (n.type === 'ASSIGNED_OFFICER' || title === 'Hồ sơ được giao cho bạn' || title === 'Hồ sơ được phân công') {
    return { category: 'assigned', priority: 'high' };
  }
  if (title === 'Công dân đã gửi lại hồ sơ') return { category: 'resubmitted', priority: 'high' };
  if (title.includes('cần tiếp nhận')) return { category: 'new_pending', priority: 'normal' };
  if (n.type === 'SYSTEM_ALERT' && title === 'Tham vấn chuyên môn') {
    return { category: 'consultation', priority: n.content.includes('cần trả lời') ? 'high' : 'low' };
  }
  return { category: 'system', priority: 'low' };
}

export function isFrontDeskOfficer(roles?: readonly string[]) {
  return Boolean(roles?.includes('FRONT_DESK_OFFICER'));
}

/** Số hiển thị trên chuông/badge: quá 99 thì "99+". */
export function formatUnreadCount(count: number) {
  return count > 99 ? '99+' : String(count);
}
