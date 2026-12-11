/**
 * Tìm vị trí các thay đổi của tờ khai Word (API /file-versions/diff) trong một bản tờ khai (bản cũ hoặc bản mới).
 *
 * BE đánh số đoạn theo `body.Descendants<Paragraph>()` của OpenXML, bỏ đoạn rỗng: `/docx/{mục}/p/{n}` là đoạn n của
 * bản mới (sửa / thêm), `/docx/{mục}/p-old/{n}` là đoạn n của bản cũ (đã xóa). Khóa khác là ô điền của tờ khai trực tuyến.
 *
 * Hai nguồn đoạn văn:
 * - `docxBodyParagraphs`: đọc thẳng tệp Word, đếm giống hệt BE (dùng cho trình soạn thảo trực tuyến);
 * - thẻ <p> của docx-preview (bản xem trước): Tab hiện thành khoảng trắng (BE bỏ hẳn), ký hiệu ☐ (w:sym) chỉ có
 *   ở bản dựng, ngắt trang có thể tách một đoạn làm hai thẻ.
 * Vì vậy so theo chữ (bỏ khoảng trắng / ký hiệu) rồi chọn đoạn gần số thứ tự BE nhất; không chắc thì bỏ qua,
 * tuyệt đối không tô nhầm chỗ.
 */

export type DocxChangeKind = 'modified' | 'added' | 'removed';
export type DocxSide = 'old' | 'new';

export type DocxChangeInput = {
  fieldKey: string;
  oldValue?: string | null;
  newValue?: string | null;
  oldExists: boolean;
  newExists: boolean;
};

export function docxChangeKind(change: DocxChangeInput): DocxChangeKind {
  if (!change.newExists) return 'removed';
  if (!change.oldExists) return 'added';
  return 'modified';
}

/** Bỏ mọi khoảng trắng (tab, xuống dòng, khoảng trắng em của docx-preview). */
const compact = (text: string) => text.replace(/\s+/gu, '');
/** Chỉ giữ chữ và số: bỏ dấu câu, dấu chấm điền, ký hiệu ô chọn. */
const lettersOnly = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, '').toLocaleLowerCase('vi');

type Paragraph = { compact: string; letters: string };

/** Số thứ tự đoạn (từ 0) trong khóa của BE; đoạn sửa chỉ có số ở bản mới nên bên cũ dùng làm gợi ý gần đúng. */
function paragraphIndex(fieldKey: string) {
  const match = /\/p(?:-old)?\/(\d+)$/.exec(fieldKey);
  return match ? Number(match[1]) - 1 : undefined;
}

function locateParagraph(list: Paragraph[], index: number, text: string, used: Set<number>): number[] {
  const wantCompact = compact(text);
  const wantLetters = lettersOnly(text);
  if (!wantCompact) return [];
  // Ứng viên: trùng chữ (bỏ khoảng trắng); trùng phần chữ/số (bỏ ký hiệu ☐, dấu chấm điền);
  // hoặc đoạn bị ngắt trang tách làm hai thẻ liền nhau. Chọn đoạn gần số thứ tự BE nhất,
  // mức khớp chỉ để phân xử khi cách đều (nếu ưu tiên mức khớp trước, hai đoạn cùng chữ dễ bị gán chéo).
  let best: { at: number; size: number; score: number } | undefined;
  const consider = (at: number, size: number, penalty: number) => {
    const score = Math.abs(at - index) + penalty;
    if (!best || score < best.score) best = { at, size, score };
  };
  list.forEach((p, i) => {
    if (used.has(i)) return;
    if (p.compact === wantCompact) consider(i, 1, 0);
    else if (wantLetters && p.letters === wantLetters) consider(i, 1, 0.25);
    else if (wantLetters && p.letters && i + 1 < list.length && !used.has(i + 1) && p.letters + list[i + 1].letters === wantLetters) consider(i, 2, 0.5);
  });
  const hit = best as { at: number; size: number } | undefined;
  return hit ? Array.from({ length: hit.size }, (_, k) => hit.at + k) : [];
}

/** Ô điền của tờ khai trực tuyến: chỉ tô khi giá trị (≥3 chữ/số) nằm trong đúng một đoạn; giá trị ngắn/lặp lại thì bỏ qua. */
function locateValue(list: Paragraph[], value: string, nested: (outer: number, inner: number) => boolean): number[] {
  const want = lettersOnly(value);
  if (want.length < 3) return [];
  const hits = list.flatMap((p, i) => p.letters.includes(want) ? [i] : []);
  // Đoạn lồng nhau (khung chữ trong đoạn) chứa cùng chữ: giữ đoạn trong cùng
  const innermost = hits.filter(i => !hits.some(j => j !== i && nested(i, j)));
  return innermost.length === 1 ? innermost : [];
}

/**
 * Vị trí (chỉ số trong `texts`) của từng thay đổi ở một bên, theo `fieldKey`.
 * Bên mới: đoạn sửa + thêm (đoạn xóa không có). Bên cũ: đoạn sửa + xóa (đoạn thêm không có).
 * `texts` là chữ của các đoạn có chữ, theo thứ tự trong tài liệu.
 */
export function locateDocxChanges(
  texts: string[],
  changes: DocxChangeInput[],
  side: DocxSide,
  nested: (outer: number, inner: number) => boolean = () => false,
): Map<string, number[]> {
  const list = texts.map(text => ({ compact: compact(text), letters: lettersOnly(text) }));
  const result = new Map<string, number[]>();
  const used = new Set<number>();
  for (const change of changes) {
    const kind = docxChangeKind(change);
    const value = side === 'new' ? change.newValue : change.oldValue;
    let found: number[] = [];
    if (value && !(side === 'new' && kind === 'removed') && !(side === 'old' && kind === 'added')) {
      const index = paragraphIndex(change.fieldKey);
      found = index === undefined ? locateValue(list, value, nested) : locateParagraph(list, index, value, used);
    }
    // Hai thay đổi không chỉ chung một đoạn: đoạn đã dùng thì thay đổi sau không tô (đoạn tìm theo số thứ tự đã tự tránh)
    if (found.some(i => used.has(i))) found = [];
    found.forEach(i => used.add(i));
    result.set(change.fieldKey, found);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Đọc đoạn văn thẳng từ tệp Word, đếm giống BE
// ---------------------------------------------------------------------------

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
// Phần chữ mà OpenXML InnerText gộp lại (Tab, ngắt dòng, ký hiệu không có chữ)
const TEXT_TAGS = new Set(['t', 'delText', 'instrText', 'delInstrText']);

export type DocxBodyParagraph = {
  /** Chữ đã gộp khoảng trắng như BE (`string.Join(' ', InnerText.Split(...))`) */
  text: string;
  /** Chữ của từng đoạn chạy (w:t) của đoạn, để tìm trong trình soạn thảo */
  runs: string[];
  /** Thứ tự đoạn trong phần thân (gồm đoạn rỗng, đoạn trong bảng; không gồm khung chữ), như `TextMatch.paragraphIndex` */
  ordinal: number | undefined;
};

const inTextBox = (el: Element) => {
  for (let node = el.parentElement; node; node = node.parentElement) if (node.localName === 'txbxContent') return true;
  return false;
};

/** Các đoạn có chữ trong phần thân tệp Word, theo đúng thứ tự BE đánh số. */
export async function docxBodyParagraphs(data: Uint8Array | ArrayBuffer): Promise<DocxBodyParagraph[]> {
  const { default: Zip } = await import('jszip');
  const zip = await Zip.loadAsync(data);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) return [];
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  if (!body) return [];
  const result: DocxBodyParagraph[] = [];
  let ordinal = 0;
  for (const p of Array.from(body.getElementsByTagNameNS(W, 'p'))) {
    const boxed = inTextBox(p);
    const own = boxed ? undefined : ordinal++;
    const parts: string[] = [];
    const runs: string[] = [];
    for (const el of Array.from(p.getElementsByTagNameNS(W, '*'))) {
      if (!TEXT_TAGS.has(el.localName)) continue;
      parts.push(el.textContent ?? '');
      // Chữ của khung chữ lồng trong đoạn thuộc đoạn khác trong trình soạn thảo
      if (el.localName === 't' && el.textContent?.trim() && (boxed || !inTextBox(el))) runs.push(el.textContent);
    }
    const text = parts.join('').split(/\s+/u).filter(Boolean).join(' ');
    if (text) result.push({ text, runs, ordinal: own });
  }
  return result;
}
