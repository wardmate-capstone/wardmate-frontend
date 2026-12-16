import type { SystemSetting } from '@/lib/api/systemAdministration';

/**
 * SYS-SETTINGS-1212: ô nhập thân thiện cho từng loại khóa.
 * Giá trị gửi BE luôn là số nguyên; FE chỉ đổi cách hiển thị/nhập (giờ, HH:mm, ngày trong tuần, Có/Không…).
 */
export type FieldKind = 'hours' | 'time' | 'weekdays' | 'toggle' | 'temperature' | 'percent' | 'number';

const KINDS: Record<string, FieldKind> = {
  'deadline.workingMinutes': 'hours',
  'deadline.dayStartMinute': 'time',
  'deadline.dayEndMinute': 'time',
  'deadline.workingDaysMask': 'weekdays',
  'deadline.pauseOnRevision': 'toggle',
  'ai.reviewTemperaturePercent': 'temperature',
  'ai.ragMinScorePercent': 'percent',
};
export const fieldKind = (key: string): FieldKind => KINDS[key] ?? 'number';

export const WEEKDAYS = [
  { bit: 1, name: 'Thứ Hai' }, { bit: 2, name: 'Thứ Ba' }, { bit: 4, name: 'Thứ Tư' }, { bit: 8, name: 'Thứ Năm' },
  { bit: 16, name: 'Thứ Sáu' }, { bit: 32, name: 'Thứ Bảy' }, { bit: 64, name: 'Chủ nhật' },
] as const;

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
export const fmt = (value: number) => number.format(value);

export function minutesToTime(value: number) {
  return String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
}

/** Gộp các ngày liền nhau: 31 → "Thứ Hai đến Thứ Sáu", 127 → "Cả tuần". */
export function weekdayText(mask: number) {
  if ((mask & 127) === 127) return 'Cả tuần';
  const runs: string[] = [];
  let index = 0;
  while (index < WEEKDAYS.length) {
    if (!(mask & WEEKDAYS[index].bit)) { index++; continue; }
    let end = index;
    while (end + 1 < WEEKDAYS.length && mask & WEEKDAYS[end + 1].bit) end++;
    runs.push(end - index >= 2 ? `${WEEKDAYS[index].name} đến ${WEEKDAYS[end].name}` : WEEKDAYS.slice(index, end + 1).map(day => day.name).join(', '));
    index = end + 1;
  }
  return runs.join(', ') || 'Chưa chọn ngày nào';
}

/** Giá trị dễ đọc, ví dụ 2700 → "45 giờ làm việc", 450 → "07:30". */
export function formatSettingValue(setting: Pick<SystemSetting, 'key' | 'unit'>, value: number) {
  switch (fieldKind(setting.key)) {
    case 'hours': return `${fmt(value / 60)} giờ làm việc`;
    case 'time': return minutesToTime(value);
    case 'weekdays': return weekdayText(value);
    case 'toggle': return value === 1 ? 'Có' : 'Không';
    case 'temperature': return value < 0 ? 'Mặc định của Gemini' : fmt(value / 100);
    case 'percent': return `${fmt(value)}%`;
    default: return setting.unit ? `${fmt(value)} ${setting.unit}` : fmt(value);
  }
}

const hourBounds = (setting: SystemSetting) => ({
  min: setting.min == null ? undefined : Math.ceil(setting.min / 30) / 2,
  max: setting.max == null ? undefined : Math.floor(setting.max / 30) / 2,
});

/** Khoảng cho phép theo đơn vị người dùng nhập. */
export function rangeText(setting: SystemSetting): string | null {
  switch (fieldKind(setting.key)) {
    case 'hours': {
      const { min, max } = hourBounds(setting);
      return min != null && max != null ? `Từ ${fmt(min)} đến ${fmt(max)} giờ, lẻ được 0,5 giờ` : null;
    }
    case 'time': return 'Giờ bắt đầu phải trước giờ kết thúc';
    case 'weekdays': return 'Chọn ít nhất 1 ngày';
    case 'toggle': return null;
    case 'temperature': return 'Từ 0 đến 2, hoặc dùng mặc định của Gemini';
    default: return setting.min != null && setting.max != null ? `Từ ${fmt(setting.min)} đến ${formatSettingValue(setting, setting.max)}` : null;
  }
}

/** Tên dễ hiểu hơn nhãn của BE (tránh từ "IP"); khóa không có ở đây dùng nhãn BE. */
const LABELS: Record<string, string> = { 'ai.dailyGuestRequestsPerIp': 'Lượt hỏi AI mỗi ngày của khách chưa đăng nhập (tính theo từng Wi-Fi)' };
export const settingLabel = (setting: SystemSetting) => LABELS[setting.key] ?? (setting.label || setting.key);
const DESCRIPTIONS: Record<string, string> = { 'ai.dailyGuestRequestsPerIp': 'Những khách dùng chung một Wi-Fi (hoặc một mạng internet) sẽ dùng chung số lượt này. Ví dụ đặt 10: cả nhóm cộng lại hỏi được 10 câu mỗi ngày.' };
export const settingDescription = (setting: SystemSetting) => DESCRIPTIONS[setting.key] ?? setting.description ?? undefined;

/** Cảnh báo theo khóa (mục 3 của bàn giao BE). */
export function settingNotes(key: string): string[] {
  const notes: string[] = [];
  if (key === 'auth.accessTokenMinutes' || key === 'auth.refreshTokenDays') notes.push('Chỉ áp dụng cho lần đăng nhập/làm mới phiên sau lúc lưu.');
  if (key === 'ai.dailyRequestsTotal' || key === 'ai.maxOutputTokens') notes.push('Tăng có thể vượt hạn mức miễn phí của Gemini.');
  return notes;
}

export const GROUP_TABS = [
  { id: 'AI', label: 'AI' },
  { id: 'DEADLINE', label: 'Tiền kiểm và giờ làm' },
  { id: 'SYSTEM', label: 'Hệ thống' },
] as const;
export type GroupTab = typeof GROUP_TABS[number]['id'];
export const DEADLINE_NOTE = 'Chỉ áp dụng cho hồ sơ gửi sau khi lưu. Hồ sơ đang xử lý giữ hạn cũ.';
export const settingGroup = (setting: SystemSetting): GroupTab =>
  setting.group === 'AI' || setting.group === 'DEADLINE' ? setting.group : 'SYSTEM';

/** Chỉ hiện các mục quản trị viên thật sự cần; tham số kỹ thuật còn lại giữ mặc định của BE. */
const VISIBLE_KEYS = new Set([
  'ai.dailyCitizenAssistPerUser', 'ai.dailyFormLineAssistPerUser', 'ai.dailyRequestsPerUser', 'ai.dailyGuestRequestsPerIp', 'ai.dailyRequestsTotal',
  'deadline.workingMinutes', 'deadline.dayStartMinute', 'deadline.dayEndMinute', 'deadline.workingDaysMask',
  'file.supportingDocumentMaxMb', 'login.maxFailures', 'login.windowMinutes', 'system.backupRetentionDays',
]);
/** Mục ẩn nhưng đã bị đổi khỏi mặc định vẫn hiện để còn xem và trả về mặc định. */
export const isSettingVisible = (setting: SystemSetting) => VISIBLE_KEYS.has(setting.key) || !setting.isDefault;

/** Chia nhỏ trong tab cho dễ tìm; chỉ là cách trình bày, không đổi dữ liệu. */
export function settingSection(key: string): string | null {
  if (key.startsWith('ai.daily') || key.startsWith('ai.guest')) return 'Hạn mức lượt dùng';
  if (key.startsWith('ai.')) return 'AI trả lời và kho kiến thức';
  if (key.startsWith('file.')) return 'Dung lượng tệp';
  if (key.startsWith('login.') || key.startsWith('auth.')) return 'Đăng nhập';
  if (key.startsWith('public.')) return 'Trang công khai';
  if (key === 'system.backupRetentionDays') return 'Sao lưu';
  if (key.startsWith('analytics.') || key.startsWith('system.')) return 'Thống kê và giám sát';
  return null;
}

/** Bản nháp trong hộp sửa: text cho ô số/giờ, mask cho ngày trong tuần, flag cho Có/Không hoặc "mặc định Gemini". */
export type SettingDraft = { text: string; mask: number; flag: boolean };

export function initialDraft(setting: SystemSetting): SettingDraft {
  const value = setting.value;
  switch (fieldKind(setting.key)) {
    case 'hours': return { text: fmt(value / 60).replace(/\./g, ''), mask: 0, flag: false };
    case 'time': return { text: value >= 1440 ? '' : minutesToTime(value), mask: 0, flag: false };
    case 'weekdays': return { text: '', mask: value, flag: false };
    case 'toggle': return { text: '', mask: 0, flag: value === 1 };
    case 'temperature': return { text: value < 0 ? '' : fmt(value / 100), mask: 0, flag: value < 0 };
    default: return { text: String(value), mask: 0, flag: false };
  }
}

type Parsed = { value: number; error?: undefined; field?: undefined } | { value?: undefined; error: string; field: 'text' | 'mask' };
const fail = (error: string, field: 'text' | 'mask' = 'text'): Parsed => ({ error, field });

function inRange(setting: SystemSetting, value: number, message: string): Parsed {
  if ((setting.min != null && value < setting.min) || (setting.max != null && value > setting.max)) return fail(message);
  return { value };
}

/**
 * Đổi bản nháp thành số nguyên gửi BE và kiểm tra ngay trên FE (BE vẫn kiểm lại).
 * `others` là danh sách cấu hình hiện hành, dùng để so giờ bắt đầu < giờ kết thúc.
 */
export function parseDraft(setting: SystemSetting, draft: SettingDraft, others: SystemSetting[]): Parsed {
  const text = draft.text.trim();
  switch (fieldKind(setting.key)) {
    case 'hours': {
      const { min, max } = hourBounds(setting);
      const range = min != null && max != null ? `từ ${fmt(min)} đến ${fmt(max)} giờ` : 'hợp lệ';
      if (!/^\d+([.,]\d+)?$/.test(text)) return fail(`Nhập số giờ ${range}, ví dụ 45 hoặc 45,5.`);
      const hours = Number(text.replace(',', '.'));
      if (!Number.isInteger(hours * 2)) return fail('Số giờ chỉ được lẻ 0,5 (ví dụ 45 hoặc 45,5).');
      return inRange(setting, Math.round(hours * 60), `Nhập số giờ ${range}.`);
    }
    case 'time': {
      const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
      if (!match) return fail('Chọn giờ theo dạng giờ:phút, ví dụ 07:30.');
      const value = Number(match[1]) * 60 + Number(match[2]);
      const ranged = inRange(setting, value, 'Giờ này nằm ngoài khoảng cho phép.');
      if (ranged.error) return ranged;
      const isStart = setting.key === 'deadline.dayStartMinute';
      const other = others.find(item => item.key === (isStart ? 'deadline.dayEndMinute' : 'deadline.dayStartMinute'));
      if (other && (isStart ? value >= other.value : value <= other.value)) {
        return fail(isStart
          ? `Giờ bắt đầu phải trước giờ kết thúc (hiện là ${minutesToTime(other.value)}).`
          : `Giờ kết thúc phải sau giờ bắt đầu (hiện là ${minutesToTime(other.value)}).`);
      }
      return { value };
    }
    case 'weekdays':
      return draft.mask & 127 ? { value: draft.mask & 127 } : fail('Chọn ít nhất một ngày làm việc.', 'mask');
    case 'toggle':
      return { value: draft.flag ? 1 : 0 };
    case 'temperature': {
      if (draft.flag) return inRange(setting, -1, 'Máy chủ chưa cho phép dùng mặc định của Gemini.');
      if (!/^\d+([.,]\d{1,2})?$/.test(text)) return fail('Nhập số từ 0 đến 2, tối đa 2 chữ số sau dấu phẩy (ví dụ 0,2).');
      const value = Math.round(Number(text.replace(',', '.')) * 100);
      if (value < 0 || value > 200) return fail('Nhập số từ 0 đến 2.');
      return inRange(setting, value, 'Giá trị nằm ngoài khoảng cho phép.');
    }
    default: {
      const range = setting.min != null && setting.max != null ? ` từ ${fmt(setting.min)} đến ${fmt(setting.max)}` : '';
      if (!/^-?\d+$/.test(text)) return fail(`Nhập số nguyên${range}.`);
      return inRange(setting, Number(text), `Nhập số nguyên${range}.`);
    }
  }
}
