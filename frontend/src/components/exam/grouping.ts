/**
 * Hàm trợ giúp THUẦN (không JSX, không DOM) dùng chung cho giao diện thi: chia
 * câu hỏi thành "slot" đánh số IELTS, gộp bảng lưới / nhóm theo đoạn hướng dẫn,
 * tính nhãn số trên thẻ và dải số của Part.
 *
 * Tách ra từ quiz/[attemptId]/page.tsx để lớp giao diện mới (components/exam/*)
 * và trang làm bài thật dùng CHUNG một nguồn — không chép đôi, không lệch số.
 * Giữ nguyên hành vi: chỉ là di chuyển, không đổi logic đánh số/chấm điểm.
 */

import type { ExamPage, PlayerQuestion } from "@/lib/types";
import { isTfngOptionSet } from "@/lib/tfngOptionSet";

/** Tròn 2 số lẻ để khớp cách backend hiện điểm khi xem lại (getResult). */
export function round2(n: number | null | undefined): number {
  if (n == null) return 0;
  return Math.round(n * 100) / 100;
}

/**
 * Một "slot" đánh số trong navigator: hầu hết câu hỏi = 1 slot, nhưng CLOZE có
 * nhiều chỗ trống thì mỗi chỗ trống là 1 slot riêng (đúng quy ước IELTS thật,
 * vd "Questions 4-9" = 6 chỗ trống được đánh số độc lập, không phải 1 câu).
 */
export interface Slot {
  key: string;
  quizQuestionId: number;
  subIndex?: number;
  /** Nhãn vị trí thả (marker "1"/"2".../nhãn vùng "A"/"B"...) cho slot Kéo-thả. */
  dragTargetLabel?: string;
  /** id của 1 hàng trong câu Trắc nghiệm dạng lưới. */
  gridRowId?: number;
}

/** Một "trang"/bước trong bài thi: Part đọc, Part nghe, khối câu không
 * passage, hoặc từng Essay riêng. */
export type Step =
  | { kind: "reading"; key: string; label: string; page: ExamPage; questions: PlayerQuestion[] }
  | { kind: "listening"; key: string; label: string; page: ExamPage; questions: PlayerQuestion[] }
  /** page có giá trị = 1 Part không gắn passage đọc/nghe; không có = các câu không thuộc Part nào. */
  | { kind: "standalone"; key: string; label: string; questions: PlayerQuestion[]; page?: ExamPage }
  | {
      kind: "essay";
      key: string;
      label: string;
      question: PlayerQuestion;
      taskNumber: number;
      /** Tiêu đề nhóm hiển thị trên Task: của chính câu, hoặc kế thừa từ câu Essay liền trước cùng Part. */
      groupIntro: string | null;
    };

/** Các mốc `[[n]]` trong mẫu câu Kéo-thả văn bản — mỗi mốc là 1 số thứ tự
 * IELTS riêng. Thứ tự XUẤT HIỆN trong template (không sort theo giá trị số). */
export function dragTextBlankLabels(template: string): string[] {
  const found = new Set<string>();
  for (const m of template.matchAll(/\[\[(\d+)\]\]/g)) {
    found.add(m[1]);
  }
  return [...found];
}

/** Essay "thi thật" (mặc định) = 1 Writing Task riêng. settings.examTask === false = khung gõ tự do nằm chung trong
 * Part với các câu khác (không chiếm số "Câu N", chấm tay như Essay). */
export function isExamTaskEssay(q: PlayerQuestion): boolean {
  return q.type === "ESSAY" && (q.settings as { examTask?: boolean } | null)?.examTask !== false;
}

export function isInlineEssay(q: PlayerQuestion): boolean {
  return q.type === "ESSAY" && !isExamTaskEssay(q);
}

export function expandSlots(q: PlayerQuestion): Slot[] {
  // Tự luận không chiếm số "Câu N" nào trong mạch đánh số đọc/nghe chung.
  if (q.type === "ESSAY") return [];
  if (q.type === "CLOZE" && q.clozeSubAnswers.length > 0) {
    return [...q.clozeSubAnswers]
      .sort((a, b) => a.subIndex - b.subIndex)
      .map((c) => ({
        key: `${q.quizQuestionId}:${c.subIndex}`,
        quizQuestionId: q.quizQuestionId,
        subIndex: c.subIndex,
      }));
  }
  if (q.type === "MULTIPLE_CHOICE" && (q.correctAnswerCount ?? 1) > 1) {
    return Array.from({ length: q.correctAnswerCount ?? 1 }, (_, i) => ({
      key: `${q.quizQuestionId}:mc${i}`,
      quizQuestionId: q.quizQuestionId,
    }));
  }
  if (q.type === "DRAG_DROP_TEXT") {
    const template = (q.settings as { template?: string } | null)?.template ?? "";
    const labels = dragTextBlankLabels(template);
    if (labels.length > 0) {
      return labels.map((label) => ({
        key: `${q.quizQuestionId}:dd${label}`,
        quizQuestionId: q.quizQuestionId,
        dragTargetLabel: label,
      }));
    }
  }
  if (q.type === "DRAG_DROP_MARKER" && q.dragZones.length > 0) {
    return q.dragZones.map((z) => ({
      key: `${q.quizQuestionId}:dz${z.label}`,
      quizQuestionId: q.quizQuestionId,
      dragTargetLabel: z.label,
    }));
  }
  if (q.type === "GRID_MATCHING" && q.gridRows.length > 0) {
    return q.gridRows.map((r) => ({
      key: `${q.quizQuestionId}:gr${r.id}`,
      quizQuestionId: q.quizQuestionId,
      gridRowId: r.id,
    }));
  }
  return [{ key: `${q.quizQuestionId}`, quizQuestionId: q.quizQuestionId }];
}

export function stepSlots(step: Step): Slot[] {
  switch (step.kind) {
    case "essay":
      return expandSlots(step.question);
    default:
      return step.questions.flatMap(expandSlots);
  }
}

export function isSlotAnswered(slot: Slot, answers: Record<number, unknown>): boolean {
  const answer = answers[slot.quizQuestionId] as
    | {
        subs?: Record<string, string>;
        placements?: Record<string, string>;
        choices?: Record<string, string>;
      }
    | undefined;
  if (slot.subIndex != null) {
    const v = answer?.subs?.[String(slot.subIndex)];
    return Boolean(v && v.trim());
  }
  if (slot.dragTargetLabel != null) {
    return Object.values(answer?.placements ?? {}).includes(slot.dragTargetLabel);
  }
  if (slot.gridRowId != null) {
    return Boolean(answer?.choices?.[String(slot.gridRowId)]);
  }
  return answer != null;
}

/** Nhãn số trên thẻ câu hỏi: "1" hoặc dải "4-6" cho câu nhiều slot. */
export function cardLabel(q: PlayerQuestion, order: Map<string, number>): string {
  const nums = expandSlots(q)
    .map((s) => order.get(s.key))
    .filter((n): n is number => n != null);
  if (nums.length === 0) return "";
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  return min === max ? `${min}` : `${min}-${max}`;
}

/** Dải số câu của cả 1 Part (vd "1-13") cho dòng hướng dẫn "answer questions X". */
export function partQuestionRange(
  questions: PlayerQuestion[],
  order: Map<string, number>,
): string | null {
  const nums = questions
    .flatMap((q) => expandSlots(q).map((s) => order.get(s.key)))
    .filter((n): n is number => n != null);
  if (nums.length === 0) return null;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  return min === max ? `${min}` : `${min}-${max}`;
}

export type QuestionOrGroup =
  | PlayerQuestion
  | { kind: "mc-grid"; key: string; columns: string[]; rows: PlayerQuestion[] }
  | { kind: "instruction-group"; key: string; intro: string; items: PlayerQuestion[] };

function optionSignature(q: PlayerQuestion): string | null {
  if (q.type !== "MULTIPLE_CHOICE" || q.options.length < 2) return null;
  if ((q.correctAnswerCount ?? 1) > 1) return null;
  const contents = q.options.map((o) => o.content);
  if (isTfngOptionSet(contents)) return null;
  return contents.map((c) => c.trim().toUpperCase()).join("|");
}

/** Gộp N câu MC dùng chung 1 bộ đáp án (vd Matching Features) thành 1 bảng lưới
 * — thuần hiển thị, không đổi dữ liệu/chấm điểm. */
export function groupMcGrids(
  questions: PlayerQuestion[],
  order: Map<string, number>,
): QuestionOrGroup[] {
  const bySignature = new Map<string, PlayerQuestion[]>();
  questions.forEach((q) => {
    const sig = optionSignature(q);
    if (sig == null) return;
    const list = bySignature.get(sig) ?? [];
    list.push(q);
    bySignature.set(sig, list);
  });

  const grouped = new Set<number>();
  const groupByFirstMember = new Map<number, QuestionOrGroup>();
  bySignature.forEach((members, sig) => {
    if (members.length < 2) return;
    const sorted = [...members].sort(
      (a, b) => (order.get(`${a.quizQuestionId}`) ?? 0) - (order.get(`${b.quizQuestionId}`) ?? 0),
    );
    const columns = sorted[0].options.map((o) => o.content);
    sorted.forEach((m) => grouped.add(m.quizQuestionId));
    groupByFirstMember.set(sorted[0].quizQuestionId, {
      kind: "mc-grid",
      key: `grid-${sig}`,
      columns,
      rows: sorted,
    });
  });

  const result: QuestionOrGroup[] = [];
  questions.forEach((q) => {
    if (groupByFirstMember.has(q.quizQuestionId)) {
      result.push(groupByFirstMember.get(q.quizQuestionId)!);
    } else if (!grouped.has(q.quizQuestionId)) {
      result.push(q);
    }
  });
  return result;
}

/** Chạy SAU groupMcGrids(): gộp các câu liên tiếp dùng chung groupIntro thành
 * 1 khối chung 1 tiêu đề. Áp cho mọi dạng câu hỏi. */
export function groupByInstructionIntro(items: QuestionOrGroup[]): QuestionOrGroup[] {
  const isPlainQuestion = (item: QuestionOrGroup): item is PlayerQuestion => !("kind" in item);

  const result: QuestionOrGroup[] = [];
  let current: { intro: string; items: PlayerQuestion[] } | null = null;
  const flush = () => {
    if (current && current.items.length > 0) {
      result.push({
        kind: "instruction-group",
        key: `intro-${current.items[0].quizQuestionId}`,
        intro: current.intro,
        items: current.items,
      });
    }
    current = null;
  };

  for (const item of items) {
    if (isPlainQuestion(item) && item.groupIntro) {
      flush();
      current = { intro: item.groupIntro, items: [item] };
    } else if (isPlainQuestion(item) && current) {
      current.items.push(item);
    } else {
      flush();
      result.push(item);
    }
  }
  flush();
  return result;
}

/** Mỗi Essay là 1 Task riêng nên không đi qua groupByInstructionIntro. Để giữ đúng ý "tiêu đề nhóm dùng chung cho
 * các câu liền sau, tới câu có tiêu đề riêng hoặc hết trang": Essay không có tiêu đề riêng mà đứng ngay sau 1 Essay
 * khác cùng Part thì dùng tiêu đề nhóm của Essay đó (vd đề bảng số liệu đặt ở Task 2, Task 3 viết tiếp cũng thấy).
 * Không kế thừa từ câu dạng khác — tránh "Choose the correct letter" của nhóm trắc nghiệm hiện trên bài viết. */
export function essayGroupIntros(questions: PlayerQuestion[]): Map<number, string | null> {
  const result = new Map<number, string | null>();
  // attempt.questions đến theo sort_order TRỘN giữa các Part (câu Part 1 xen câu Part 2), nên "câu liền trước" phải
  // tính riêng trong từng Part — không thì Task 2 đứng sau 1 câu trắc nghiệm của Part khác và mất tiêu đề.
  const prevByPage = new Map<number | null, PlayerQuestion>();
  for (const q of questions) {
    const pageKey = q.pageId ?? null;
    const prev = prevByPage.get(pageKey);
    if (isExamTaskEssay(q)) {
      const inherited = prev && isExamTaskEssay(prev) ? (result.get(prev.quizQuestionId) ?? null) : null;
      result.set(q.quizQuestionId, q.groupIntro?.trim() ? q.groupIntro : inherited);
    }
    prevByPage.set(pageKey, q);
  }
  return result;
}

/** So sánh focusId (slot key "66" hoặc "66:2") với 1 quizQuestionId. */
export function isFocusedQuestion(focusId: string | null, quizQuestionId: number): boolean {
  if (focusId == null) return false;
  return Number(focusId.split(":")[0]) === quizQuestionId;
}
