/**
 * Xử lý hiển thị cho kết quả "AI hỗ trợ rà soát" (người dân và cán bộ). Chỉ đổi cách trình bày, không đổi ý của AI.
 */

/** Bỏ gạch đầu dòng và dấu ";" thừa của tên mục lấy từ văn bản thủ tục. */
export const cleanTitle = (title: string) => title.trim().replace(/^[-–•]\s*/, '').replace(/[;,.]\s*$/, '');

const normalize = (text: string) => cleanTitle(text).toLocaleLowerCase('vi');
export const sameName = (a: string, b: string) => normalize(a) === normalize(b);

/**
 * AI hay chép lại nguyên tên mục trong ngoặc kép (có khi cả đoạn quy định), trùng với dòng tên mục hiển thị phía trên.
 * Chỉ thay đúng đoạn trích tên mục bằng "mục này"; phần còn lại của câu giữ nguyên.
 */
export function shortenQuotedTitle(text: string, title?: string) {
  if (!title?.trim()) return text;
  const name = title.trim();
  return text.split(`"${name}"`).join('mục này').split(`“${name}”`).join('mục này');
}
