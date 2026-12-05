/**
 * PROC-NAME-1205: tên thủ tục trên Cổng DVC có thể dài 200–400 ký tự và nhiều thủ tục trùng phần đầu.
 * Ở danh sách, bảng, thẻ, thông báo: rút gọn theo ranh giới từ và giữ tên đầy đủ trong tooltip (`title`).
 * Trang chi tiết thủ tục/hồ sơ vẫn hiện tên đầy đủ.
 */
export const PROCEDURE_NAME_MAX = { list: 110, compact: 80, chip: 60 } as const;

export function shortProcedureName(name: string | null | undefined, max: number = PROCEDURE_NAME_MAX.list) {
  const text = (name ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  // Cắt ở dấu cách gần nhất (không quá xa) để không cụt giữa từ; bỏ dấu câu cuối trước dấu "…".
  const head = (space > max * 0.6 ? cut.slice(0, space) : text.slice(0, max)).replace(/[\s,;:.\-–(]+$/, '');
  return `${head}…`;
}
