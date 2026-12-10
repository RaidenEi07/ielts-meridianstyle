"use client";

import { useEffect, useRef } from "react";
import { stripInlineTextColors } from "@/lib/sanitizeHtml";

/**
 * Render HTML bằng tay (không dùng dangerouslySetInnerHTML) để nội dung KHÔNG
 * bị React dựng lại khi component cha re-render vì lý do khác (vd mở popup
 * highlight/ghi chú) — nếu không, highlight/mark chèn thủ công vào DOM sẽ mất.
 */
export function useImperativeHtml(html: string) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const temp = document.createElement("div");
    // Xóa sẵn color tuyệt đối dán kèm từ Google Docs để không gặp lỗi "chữ vô
    // hình" nếu dùng hook này ngoài .exam-mode.
    temp.innerHTML = stripInlineTextColors(html);
    container.replaceChildren(...temp.childNodes);
  }, [html]);
  return ref;
}

/** Gỡ 1 thẻ <mark> (highlight/ghi chú) khỏi DOM, giữ lại phần chữ bên trong. */
export function unwrapMark(mark: Element) {
  const parent = mark.parentNode;
  if (!parent) return;
  while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
  parent.removeChild(mark);
}

/** Nháy viền 1 phần tử trong giây lát — dùng khi nhảy tới vị trí ghi chú. */
export function flashMark(el: HTMLElement) {
  const prevShadow = el.style.boxShadow;
  const prevTransition = el.style.transition;
  el.style.transition = "box-shadow 0.2s ease";
  el.style.boxShadow = "0 0 0 1.5px var(--accent)";
  setTimeout(() => {
    el.style.boxShadow = prevShadow;
    el.style.transition = prevTransition;
  }, 1600);
}
