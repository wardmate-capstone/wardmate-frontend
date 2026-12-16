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
  return [`"${name}"`, `“${name}”`, `'${name}'`, `‘${name}’`].reduce((result, quoted) => result.split(quoted).join('mục này'), text)
    .replace(/(^|[^\p{L}])mục mục này/giu, '$1mục này')
    .replace(/^mục này/, 'Mục này');
}

const QUOTED = /"[^"\n]+"|“[^”\n]+”|‘[^’\n]+’|(?<![\p{L}\p{N}])'[^'\n]+'(?![\p{L}\p{N}])/gu;
// Dấu chấm sau số thứ tự hoặc chữ viết tắt (TP., Q., 1.) không phải hết câu.
const NOT_SENTENCE_END = /(?:^|[\s(])(?:\d{1,2}|\p{Lu}{1,2}|Th[sS]|[Tt]r)\.$/u;

/** Tách câu trả lời của AI thành từng ý. Không cắt giữa tên mục trong ngoặc, số thứ tự và chữ viết tắt. */
export function splitSentences(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:[-–•*]|\d{1,2}[.)])\s+/, '');
    if (!line) continue;
    const quotes = [...line.matchAll(QUOTED)].map(match => [match.index, match.index + match[0].length]);
    let start = 0;
    for (const match of line.matchAll(/[.!?;]\s+(?=["“'‘(]?\p{Lu})/gu)) {
      const end = match.index + 1;
      if (quotes.some(([from, to]) => match.index > from && match.index < to - 1) || NOT_SENTENCE_END.test(line.slice(start, end))) continue;
      lines.push(line.slice(start, end).trim());
      start = match.index + match[0].length;
    }
    lines.push(line.slice(start).trim());
  }
  return lines;
}

/** Tách phần trong ngoặc kép/đơn (thường là tên mục, tên tệp) để in đậm. */
export function splitQuoted(text: string): { text: string; quoted: boolean }[] {
  const parts: { text: string; quoted: boolean }[] = [];
  let start = 0;
  for (const match of text.matchAll(QUOTED)) {
    if (match.index > start) parts.push({ text: text.slice(start, match.index), quoted: false });
    parts.push({ text: match[0].slice(1, -1), quoted: true });
    start = match.index + match[0].length;
  }
  if (start < text.length) parts.push({ text: text.slice(start), quoted: false });
  return parts;
}

/** Gom các điểm cùng một mục, giữ thứ tự AI trả; điểm chung cho cả hồ sơ xếp cuối. */
export function groupByItem<T extends { checklistId?: string; where?: string }>(points: T[]) {
  const groups = new Map<string, { title: string; checklistId?: string; points: T[] }>();
  for (const point of points) {
    const title = point.where ? cleanTitle(point.where) : '';
    const key = point.checklistId ?? normalize(title);
    const group = groups.get(key);
    if (group) group.points.push(point);
    else groups.set(key, { title, checklistId: point.checklistId, points: [point] });
  }
  return [...groups.values()].sort((a, b) => Number(!a.title) - Number(!b.title));
}
