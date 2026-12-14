"use client";

import { DndContext, useDraggable, useDroppable, type DragEndEvent } from "@dnd-kit/core";
import { HtmlWithBlanks } from "@/components/HtmlWithBlanks";
import type { PlayerDragItem } from "@/lib/types";

function DraggableWordChip({ item }: { item: PlayerDragItem }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `word-${item.id}`,
    data: { itemId: String(item.id) },
  });
  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : undefined;
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={`cursor-grab touch-none select-none rounded-full border-2 border-primary bg-primary-soft px-4 py-2 text-sm font-semibold text-primary active:cursor-grabbing ${
        isDragging ? "z-10 opacity-70" : ""
      }`}
    >
      {item.content}
    </div>
  );
}

function BlankSlot({
  targetLabel,
  filledItem,
  number,
  domId,
  onClear,
}: {
  targetLabel: string;
  /** id DOM "blank-<quizQuestionId>-dd<label>" — để bấm số câu ở thanh dưới cuộn đúng tới ô này. */
  domId?: string;
  filledItem: PlayerDragItem | null;
  /** Số thứ tự câu hỏi thật (vd 21) — hiện thành 1 huy hiệu tròn ngay trước ô
   * thả, khớp cách CLOZE đánh số từng chỗ trống (xem QuestionRenderer.tsx). */
  number?: number;
  onClear: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: targetLabel });
  return (
    <span id={domId} className="mx-1 inline-flex items-center align-middle">
      {number != null && (
        <span className="mr-1 inline-grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold tabular-nums text-primary">
          {number}
        </span>
      )}
      <span
        ref={setNodeRef}
        onClick={filledItem ? onClear : undefined}
        className={`inline-flex min-w-[64px] items-center justify-center rounded-full border-2 px-3 py-1.5 text-sm font-semibold transition-colors ${
          filledItem
            ? "cursor-pointer border-solid border-primary bg-primary-soft text-primary"
            : isOver
              ? "border-dashed border-primary bg-primary-soft text-faint"
              : "border-dashed border-border bg-soft text-faint"
        }`}
      >
        {filledItem ? filledItem.content : "….."}
      </span>
    </span>
  );
}

/** Kéo-thả từ/cụm từ vào chỗ trống trong câu (Sentence/Summary Completion
 * kiểu word-bank) — dùng cho mọi audience, khớp IELTS CD thật.
 *
 * templateHeading/bankHeading: tiêu đề phụ TÙY CHỌN phía trên từng khối —
 * dùng cho dạng "Matching Features" mượn cơ chế này để hiện 1 danh sách mục
 * kèm chỗ trống (vd "Businesses") + 1 khối đáp án dùng chung (vd "Comments").
 * Câu Sentence/Summary Completion thường (1 câu văn liền mạch) không cần đặt
 * — để trống thì không hiện gì, không đổi layout hiện có. */
export function DragDropSentence({
  template,
  templateHeading,
  bankHeading,
  dragItems,
  answer,
  onChange,
  quizQuestionId,
  blankOrder,
}: {
  template: string;
  templateHeading?: string | null;
  bankHeading?: string | null;
  dragItems: PlayerDragItem[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  answer: any;
  onChange: (r: { placements: Record<string, string> }) => void;
  /** Cần cả 2 để tra đúng số thứ tự đề thi thật cho từng ô — khớp key
   * "<quizQuestionId>:dd<label>" mà expandSlots() dùng để đánh số toàn quiz
   * (xem quiz/[attemptId]/page.tsx). Không truyền = không hiện số (vd màn
   * xem trước ở admin không có khái niệm thứ tự toàn quiz). */
  quizQuestionId?: number;
  blankOrder?: Map<string, number>;
}) {
  const placements: Record<string, string> = answer?.placements ?? {};

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;
    const itemId = active.data.current?.itemId as string | undefined;
    if (!itemId) return;
    const targetLabel = String(over.id);
    const next = { ...placements };
    Object.keys(next).forEach((id) => {
      if (next[id] === targetLabel) delete next[id];
    });
    next[itemId] = targetLabel;
    onChange({ placements: next });
  }

  function clearBlank(targetLabel: string) {
    const next = { ...placements };
    Object.keys(next).forEach((id) => {
      if (next[id] === targetLabel) delete next[id];
    });
    onChange({ placements: next });
  }

  const usedItemIds = new Set(Object.keys(placements));

  // Câu "NB you may use any letter/word more than once" (vd Matching Features,
  // Summary Completion): 1 đáp án đúng cho NHIỀU ô trống khác nhau được lưu
  // thành NHIỀU dòng item cùng nội dung, mỗi dòng gắn 1 ô trống riêng (xem
  // ghi chú ở backend/build script) - nếu hiện nguyên `dragItems` sau khi lọc
  // "chưa dùng", học viên sẽ thấy 2 thẻ trùng chữ y hệt nhau trong khối đáp
  // án, sai với đề thi thật (mỗi đáp án chỉ hiện 1 thẻ, dùng lại được nhiều
  // lần). Gộp theo nội dung: chỉ hiện 1 thẻ đại diện cho mỗi nội dung còn
  // "dòng chưa dùng" nào đó - dòng đại diện đổi tự nhiên qua từng lượt kéo vì
  // danh sách lọc lại mỗi lần render, nên sau khi kéo hết dòng này vẫn còn
  // dòng kia thì thẻ vẫn hiện tiếp, đúng ý "dùng được nhiều lần".
  const unplacedItems = dragItems.filter((item) => !usedItemIds.has(String(item.id)));
  const seenContent = new Set<string>();
  const bankItems = unplacedItems.filter((item) => {
    if (seenContent.has(item.content)) return false;
    seenContent.add(item.content);
    return true;
  });

  return (
    <DndContext onDragEnd={handleDragEnd}>
      <div className="space-y-5">
        <div>
          {templateHeading && (
            <p className="mb-2 text-base font-semibold text-text">{templateHeading}</p>
          )}
          {/* HtmlWithBlanks portals mỗi BlankSlot vào đúng vị trí [[n]] trong
          cây DOM thật của HTML đã soạn (giữ nguyên in đậm/nghiêng/ảnh...) —
          cùng cơ chế đã dùng cho ô trống CLOZE {n} và dropdown Matching
          Heading nhúng trong đoạn văn, xem HtmlWithBlanks.tsx. */}
          {/* prose-sm (khớp CLOZE/QuestionRenderer.tsx) — trước đây prose-lg
          khiến câu văn/nội dung câu hỏi hiện to hơn hẳn phần tiêu đề (14px)
          và cả khối đáp án kéo-thả bên dưới (cũng 14px), tạo cảm giác lệch
          cỡ chữ ngay trong cùng 1 câu hỏi. */}
          <HtmlWithBlanks
            html={template}
            markerPattern={/\[\[(\d+)\]\]/g}
            className="prose prose-sm dark:prose-invert max-w-none leading-8 text-text"
            renderBlank={(targetLabel) => {
              const itemId = Object.keys(placements).find((id) => placements[id] === targetLabel);
              const filledItem = itemId
                ? (dragItems.find((d) => String(d.id) === itemId) ?? null)
                : null;
              const number =
                quizQuestionId != null
                  ? blankOrder?.get(`${quizQuestionId}:dd${targetLabel}`)
                  : undefined;
              return (
                <BlankSlot
                  targetLabel={targetLabel}
                  filledItem={filledItem}
                  number={number}
                  domId={quizQuestionId != null ? `blank-${quizQuestionId}-dd${targetLabel}` : undefined}
                  onClear={() => clearBlank(targetLabel)}
                />
              );
            }}
          />
        </div>
        <div>
          {bankHeading && <p className="mb-2 text-base font-semibold text-text">{bankHeading}</p>}
          <div className="flex flex-wrap justify-center gap-3 rounded-xl border border-border bg-surface p-4">
            {bankItems.map((item) => (
              <DraggableWordChip key={item.id} item={item} />
            ))}
          </div>
        </div>
      </div>
    </DndContext>
  );
}
