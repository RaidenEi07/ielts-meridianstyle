"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { PlayerDragItem } from "@/lib/types";

/**
 * Matching Headings kéo-thả như màn thi IELTS máy thật: kéo 1 tiêu đề trong "List of Headings" (khung phải) thả vào
 * ô ở đầu đoạn A/B/C… trong bài đọc (khung trái). Tiêu đề đã đặt biến khỏi danh sách; kéo nó từ ô sang ô khác để
 * đổi, hoặc kéo trả về danh sách / bấm vào ô để bỏ. Không kéo được (máy cảm ứng, chuột khó) thì bấm chọn 1 tiêu
 * đề rồi bấm vào ô. DndContext + logic lưu nằm ở ReadingLayout (bao cả 2 khung).
 */

export const HEADING_BANK_ID = "mh-bank";
export const headingSlotId = (label: string) => `mh-slot-${label}`;

function HeadingText({ html }: { html: string }) {
  return <span className="[&>p]:inline" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** 1 tiêu đề kéo được trong List of Headings. */
function HeadingChip({
  item,
  selected,
  disabled,
  onSelect,
}: {
  item: PlayerDragItem;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `mh-item-${item.id}`,
    data: { itemId: String(item.id), content: item.content },
    disabled,
  });
  return (
    <li>
      <button
        ref={setNodeRef}
        type="button"
        data-testid={`heading-chip-${item.id}`}
        onClick={onSelect}
        disabled={disabled}
        {...listeners}
        {...attributes}
        className={`w-full touch-none select-none border px-3 py-2 text-left text-sm text-text transition-colors ${
          disabled ? "cursor-default" : "cursor-grab active:cursor-grabbing"
        } ${isDragging ? "opacity-30" : ""} ${
          selected ? "border-text bg-soft ring-2 ring-text/30" : "border-border bg-surface hover:bg-soft"
        }`}
      >
        <HeadingText html={item.content} />
      </button>
    </li>
  );
}

/** Khung "List of Headings" — cũng là chỗ thả để trả tiêu đề về. */
export function HeadingBank({
  items,
  placedItemIds,
  selectedItemId,
  disabled,
  onSelect,
}: {
  items: PlayerDragItem[];
  placedItemIds: Set<string>;
  selectedItemId: string | null;
  disabled: boolean;
  onSelect: (itemId: string | null) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: HEADING_BANK_ID, disabled });
  const available = items.filter((i) => !placedItemIds.has(String(i.id)));
  return (
    <div
      ref={setNodeRef}
      data-testid="HeadingBank"
      className={`border p-3 transition-colors ${isOver ? "border-text bg-soft" : "border-border"}`}
    >
      <p className="mb-2 font-semibold">List of Headings</p>
      {available.length > 0 ? (
        <ul className="space-y-1.5">
          {available.map((item) => (
            <HeadingChip
              key={item.id}
              item={item}
              disabled={disabled}
              selected={selectedItemId === String(item.id)}
              onSelect={() => onSelect(selectedItemId === String(item.id) ? null : String(item.id))}
            />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">Đã dùng hết các tiêu đề.</p>
      )}
      {!disabled && (
        <p className="mt-2 text-xs text-muted">
          Kéo tiêu đề vào ô ở đầu mỗi đoạn trong bài đọc (hoặc bấm chọn tiêu đề rồi bấm vào ô). Kéo trả về đây để bỏ.
        </p>
      )}
    </div>
  );
}

/** Ô thả ở đầu 1 đoạn văn. Đã có tiêu đề thì kéo được sang ô khác / về danh sách; bấm để bỏ. */
export function HeadingSlot({
  quizQuestionId,
  label,
  number,
  item,
  pendingSelection,
  disabled,
  correct,
  onClick,
}: {
  quizQuestionId: number;
  label: string;
  number: number | undefined;
  item: PlayerDragItem | null;
  /** Đang có 1 tiêu đề được bấm chọn chờ đặt → tô nhẹ các ô để gợi ý bấm vào. */
  pendingSelection: boolean;
  disabled: boolean;
  /** Xem lại: true/false = ô đúng/sai, undefined = không biết. */
  correct?: boolean;
  onClick: () => void;
}) {
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: headingSlotId(label), disabled });
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: `mh-placed-${label}`,
    data: item ? { itemId: String(item.id), content: item.content, fromLabel: label } : undefined,
    disabled: disabled || !item,
  });
  const reviewBorder =
    correct === true ? "border-green bg-green/10" : correct === false ? "border-red bg-red/10" : null;
  return (
    <span
      id={`blank-${quizQuestionId}-dd${label}`}
      data-testid={`heading-slot-${quizQuestionId}-${label}`}
      ref={setDropRef}
      className="my-1 flex max-w-full items-stretch gap-1.5 align-middle"
      style={{ fontFamily: "var(--font-sans)", fontStyle: "normal" }}
    >
      {number != null && (
        <span className="grid min-w-7 shrink-0 place-items-center border border-text px-1 text-xs font-semibold not-italic tabular-nums text-text">
          {number}
        </span>
      )}
      <span
        ref={setDragRef}
        {...(item ? listeners : {})}
        {...(item ? attributes : {})}
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={disabled ? undefined : onClick}
        onKeyDown={(e) => {
          if (!disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onClick();
          }
        }}
        className={`flex min-h-9 w-full max-w-[26rem] touch-none select-none items-center border-2 px-3 py-1 text-sm leading-snug text-text transition-colors ${
          reviewBorder
            ? `${reviewBorder} border-solid`
            : item
              ? "border-solid border-text bg-surface"
              : isOver
                ? "border-dashed border-text bg-soft"
                : pendingSelection
                  ? "border-dashed border-text/60 bg-soft/60"
                  : "border-dashed border-border bg-soft/40"
        } ${isDragging ? "opacity-30" : ""} ${disabled ? "cursor-default" : item ? "cursor-grab" : "cursor-pointer"}`}
      >
        {item ? <HeadingText html={item.content} /> : <span className="text-faint">&nbsp;</span>}
      </span>
    </span>
  );
}

/** Bản "bóng" đi theo con trỏ khi kéo (DragOverlay) — vượt được ranh giới 2 khung cuộn. */
export function HeadingDragGhost({ html }: { html: string }) {
  return (
    <div className="max-w-[26rem] cursor-grabbing border-2 border-text bg-surface px-3 py-2 text-sm text-text shadow-lg">
      <HeadingText html={html} />
    </div>
  );
}
