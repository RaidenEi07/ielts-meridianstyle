"use client";

import { Highlighter, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { Note } from "./Selection";

/** Bảng ghi chú trong lúc làm bài (lưu localStorage theo attempt, không gửi
 * server) — hiện bên phải khi bật nút Ghi chú trên header. */
export function NotesPanel({
  notes,
  onAdd,
  onRemove,
  onJump,
  onClose,
}: {
  notes: Note[];
  onAdd: (text: string) => void;
  onRemove: (id: string) => void;
  onJump: (note: Note) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  function submit() {
    onAdd(draft);
    setDraft("");
  }
  return (
    <div className="flex h-full flex-col p-4" data-testid="exam-notes-panel">
      <div className="mb-3 flex shrink-0 items-center justify-between">
        <span className="text-sm font-semibold text-text">Ghi chú của tôi</span>
        <button type="button" onClick={onClose} className="text-muted hover:text-text">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mb-3 flex shrink-0 gap-2">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ghi chú nhanh…"
          rows={2}
          className="input flex-1 resize-none text-sm"
        />
        <button
          type="button"
          onClick={submit}
          className="shrink-0 border border-text bg-text px-3 text-sm font-semibold text-bg"
        >
          Thêm
        </button>
      </div>
      {notes.length === 0 ? (
        <p className="text-xs text-muted">Chưa có ghi chú nào.</p>
      ) : (
        <div className="flex-1 space-y-1.5 overflow-y-auto">
          {notes.map((n) => (
            <div
              key={n.id}
              onClick={() => n.markId && onJump(n)}
              title={n.markId ? "Bấm để xem vị trí highlight" : undefined}
              className={`flex items-start gap-2 border border-border bg-bg px-2.5 py-1.5 text-sm ${
                n.markId ? "cursor-pointer hover:bg-soft" : ""
              }`}
            >
              {n.markId && <Highlighter className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text" />}
              <span className="flex-1 whitespace-pre-wrap break-words text-text">
                {n.quote && (
                  <span className="mb-0.5 block truncate text-xs italic text-muted">“{n.quote}”</span>
                )}
                {n.text}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(n.id);
                }}
                title="Xóa ghi chú"
                className="shrink-0 text-faint hover:text-text"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
