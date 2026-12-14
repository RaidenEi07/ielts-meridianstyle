/**
 * Matching Headings kiểu thi thật: ô chọn tiêu đề nằm NGAY ĐẦU từng đoạn A, B, C… trong bài đọc, thay vì
 * nằm ở khung câu hỏi bên phải.
 *
 * Dữ liệu không đổi: câu vẫn là DRAG_DROP_TEXT với template dạng "Paragraph A [[5]] Paragraph B [[4]] …"
 * (mỗi marker [[n]] là 1 ô, đáp án vẫn lưu ở placements {itemId: "n"}, chấm điểm y nguyên). Ở đây chỉ dò
 * xem bài đọc có các chữ cái đoạn A/B/C… đứng riêng không, rồi chèn marker [[n]] ngay sau chữ cái đó để
 * ReadingLayout hiện ô chọn tại chỗ. Không khớp được đủ mọi đoạn → trả null, câu hiện như cũ bên phải.
 */

/** Chữ cái đoạn → nhãn marker, đọc từ template "Paragraph A [[5]]". Cần ít nhất 2 đoạn. */
export function headingParagraphMap(template: string | null | undefined): Map<string, string> | null {
  if (!template) return null;
  const text = template.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  const map = new Map<string, string>();
  const re = /\b(?:paragraph|passage|section|đoạn)\s+([A-Z])\b\s*[:.\-–]?\s*\[\[(\d+)\]\]/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const letter = m[1].toUpperCase();
    if (!map.has(letter)) map.set(letter, m[2]);
  }
  // Template còn marker nào không gắn với "Paragraph X" → không phải dạng Matching Headings thuần, bỏ qua.
  const allMarkers = text.match(/\[\[\d+\]\]/g) ?? [];
  if (map.size < 2 || allMarkers.length !== map.size) return null;
  return map;
}

const BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6, div, li, td, strong, b, span";

function normalizedText(el: Element): string {
  return (el.textContent ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Chèn " [[n]]" ngay sau chữ cái đoạn (phần tử chỉ chứa "A", "A.", "Paragraph A"…) trong HTML bài đọc.
 * Trả null nếu thiếu dù chỉ 1 đoạn — tránh đặt ô sai chỗ.
 */
export function injectHeadingMarkers(passageHtml: string, map: Map<string, string>): string | null {
  if (typeof DOMParser === "undefined" || !passageHtml || /\[\[\d+\]\]/.test(passageHtml)) return null;
  const doc = new DOMParser().parseFromString(`<div id="__root">${passageHtml}</div>`, "text/html");
  const root = doc.getElementById("__root");
  if (!root) return null;
  const elements = Array.from(root.querySelectorAll(BLOCK_SELECTOR));
  const used = new Set<Element>();
  for (const [letter, label] of map) {
    // Chữ cái phân biệt hoa/thường (không bắt nhầm chữ "a" đứng riêng trong câu).
    const re = new RegExp(`^(?:[Pp]aragraph\\s+|[Pp]assage\\s+|[Ss]ection\\s+)?${letter}\\s*[.:)\\-–—]?$`);
    // Phần tử NGOÀI CÙNG khớp (vd <p><strong>A</strong></p> → lấy <p>) để ô chọn nằm cùng dòng với chữ cái.
    const el = elements.find((e) => !used.has(e) && re.test(normalizedText(e)) && !Array.from(used).some((u) => u.contains(e)));
    if (!el) return null;
    used.add(el);
    el.appendChild(doc.createTextNode(` [[${label}]]`));
  }
  return root.innerHTML;
}
