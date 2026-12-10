"use client";

import { Highlighter, NotebookPen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { unwrapMark } from "./examDom";

export interface Note {
  id: string;
  text: string;
  createdAt: number;
  /** Nếu ghi chú tạo từ bôi đen: id của <mark> tương ứng + step chứa nó. */
  markId?: string;
  stepKey?: string;
  /** Đoạn văn bản gốc đã bôi đen, để hiển thị làm ngữ cảnh. */
  quote?: string;
}

interface SelectionMenuState {
  x: number;
  y: number;
}

// Vàng thuần cho "Highlight", cam đậm cho "Ghi chú" — đủ đậm ở cả light/dark.
const HIGHLIGHT_COLOR = "#fde68a";
const NOTE_MARK_COLOR = "#f7bd7a";

type SelectionStage =
  | { kind: "closed" }
  | { kind: "choice"; x: number; y: number }
  | { kind: "compose"; x: number; y: number; sessionKey: number };

/**
 * Bôi đen văn bản (passage/stem) để Highlight hoặc Ghi chú. Chỉ cho phép trong
 * vùng `[data-highlightable]` (render imperative) — tránh chèn <mark> vào ô
 * tương tác do React quản lý. Bấm lại 1 <mark> cũ để gỡ.
 */
export function useSelectionCapture(
  containerRef: React.RefObject<HTMLDivElement | null>,
  onCaptureNote: (text: string, quote: string, markId: string) => void,
) {
  const [stage, setStage] = useState<SelectionStage>({ kind: "closed" });
  const rangeRef = useRef<Range | null>(null);

  function handleMouseUp(e: React.MouseEvent) {
    const target = e.target as HTMLElement;
    const existingMark = target.closest("mark");
    if (existingMark && containerRef.current?.contains(existingMark)) {
      unwrapMark(existingMark);
      setStage({ kind: "closed" });
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !containerRef.current) return;
    const range = sel.getRangeAt(0);
    if (!containerRef.current.contains(range.commonAncestorContainer) || !range.toString().trim()) {
      return;
    }
    const startNode = range.startContainer;
    const startEl =
      startNode.nodeType === Node.ELEMENT_NODE
        ? (startNode as Element)
        : startNode.parentElement;
    if (!startEl?.closest("[data-highlightable]")) return;
    rangeRef.current = range.cloneRange();
    setStage({ kind: "choice", x: e.clientX, y: e.clientY });
  }

  function closeMenu() {
    rangeRef.current = null;
    setStage({ kind: "closed" });
    window.getSelection()?.removeAllRanges();
  }

  function applyHighlight() {
    const range = rangeRef.current;
    if (!range) {
      closeMenu();
      return;
    }
    try {
      const mark = document.createElement("mark");
      mark.style.background = HIGHLIGHT_COLOR;
      mark.style.color = "inherit";
      mark.style.cursor = "pointer";
      mark.title = "Bấm để xóa highlight này";
      range.surroundContents(mark);
    } catch {
      /* selection spans nhiều node — bỏ qua */
    }
    closeMenu();
  }

  function openNoteCompose() {
    if (!rangeRef.current) {
      closeMenu();
      return;
    }
    setStage((s) =>
      s.kind === "choice" ? { kind: "compose", x: s.x, y: s.y, sessionKey: Date.now() } : s,
    );
  }

  function submitNote(text: string) {
    const range = rangeRef.current;
    const trimmed = text.trim();
    if (!range || !trimmed) {
      closeMenu();
      return;
    }
    const quote = range.toString().trim();
    const markId = `note-mark-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const mark = document.createElement("mark");
      mark.id = markId;
      mark.style.background = NOTE_MARK_COLOR;
      mark.style.color = "inherit";
      mark.style.cursor = "pointer";
      mark.title = "Ghi chú — bấm để xóa";
      range.surroundContents(mark);
      onCaptureNote(trimmed, quote, markId);
    } catch {
      /* selection spans nhiều node — bỏ qua */
    }
    closeMenu();
  }

  return { stage, handleMouseUp, applyHighlight, openNoteCompose, submitNote, closeMenu };
}

export function SelectionMenu({
  state,
  onHighlight,
  onNote,
  onClose,
}: {
  state: SelectionMenuState | null;
  onHighlight: () => void;
  onNote: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!state) return;
    function onDocMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [state, onClose]);

  if (!state) return null;
  return (
    <div
      ref={ref}
      style={{ position: "fixed", left: state.x, top: state.y, transform: "translate(-50%, -120%)" }}
      className="z-50 flex gap-1 border border-border bg-surface p-1 shadow-xl"
    >
      <button
        type="button"
        onClick={onHighlight}
        className="flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-text hover:bg-soft"
      >
        <Highlighter className="h-3.5 w-3.5" /> Highlight
      </button>
      <button
        type="button"
        onClick={onNote}
        className="flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-text hover:bg-soft"
      >
        <NotebookPen className="h-3.5 w-3.5" /> Ghi chú
      </button>
    </div>
  );
}

export function NoteComposer({
  state,
  onSubmit,
  onCancel,
}: {
  state: SelectionMenuState | null;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    if (!state) return;
    textareaRef.current?.focus();
    function onDocMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onCancel();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  if (!state) return null;
  return (
    <div
      ref={ref}
      style={{ position: "fixed", left: state.x, top: state.y, transform: "translate(-50%, -120%)" }}
      className="z-50 w-64 border border-border bg-surface p-2 shadow-xl"
    >
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSubmit(text);
          }
        }}
        placeholder="Nhập nội dung ghi chú…"
        rows={3}
        className="input w-full resize-none text-sm"
      />
      <div className="mt-1.5 flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="px-2 py-1 text-xs font-semibold text-muted hover:bg-soft"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={() => onSubmit(text)}
          className="border border-text bg-text px-2.5 py-1 text-xs font-semibold text-bg hover:opacity-90"
        >
          Lưu
        </button>
      </div>
    </div>
  );
}
