"use client";

import { stripInlineTextColors } from "@/lib/sanitizeHtml";
import { ResizableSplit } from "./ResizableSplit";

function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

/**
 * Phần Viết — chia đôi màn hình co giãn: đề bài bên trái, ô soạn + đếm từ bên
 * phải, đúng bố cục phòng thi IELTS trên máy thật (và YouPass). Trước đây dùng
 * lưới 2 cột cố định 50/50 (không kéo được, dồn dọc trên màn hẹp); nay dùng
 * chung ResizableSplit với phần Đọc nên kéo đổi tỉ lệ được.
 */
export function WritingLayout({
  taskNumber,
  stem,
  groupIntro,
  wordLimit = 250,
  timeLimit,
  value,
  onChange,
  readOnly = false,
}: {
  taskNumber: number;
  /** Đề bài (HTML). */
  stem: string;
  /** Đoạn hướng dẫn/ảnh dùng chung đứng trước đề (HTML), nếu có. */
  groupIntro?: string | null;
  wordLimit?: number;
  timeLimit?: number;
  value: string;
  onChange: (text: string) => void;
  readOnly?: boolean;
}) {
  const wc = wordCount(value);
  const instruction = timeLimit
    ? `You should spend about ${timeLimit} minutes on this task. Write at least ${wordLimit} words.`
    : `Write at least ${wordLimit} words.`;

  return (
    <ResizableSplit
      testId="writing-split"
      initialLeftPct={48}
      left={
        <div className="select-text px-6 py-5" data-testid="writing-prompt">
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">
            Writing Task {taskNumber}
          </p>
          {groupIntro && (
            <div
              className="prose prose-sm dark:prose-invert mb-3 max-w-none border-b border-border pb-3"
              dangerouslySetInnerHTML={{ __html: stripInlineTextColors(groupIntro) }}
            />
          )}
          <p className="mb-3 text-sm italic text-muted">{instruction}</p>
          <div
            className="prose prose-sm dark:prose-invert max-w-none"
            style={{ fontFamily: "var(--font-serif)", fontSize: "15.5px", lineHeight: 1.8 }}
            dangerouslySetInnerHTML={{ __html: stripInlineTextColors(stem) }}
          />
        </div>
      }
      right={
        <div className="flex h-full flex-col" data-testid="writing-answer">
          <textarea
            value={value}
            readOnly={readOnly}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Viết bài của bạn tại đây…"
            spellCheck={false}
            className="min-h-0 flex-1 resize-none border-0 bg-transparent px-6 py-5 text-text outline-none"
            style={{ fontFamily: "var(--font-serif)", fontSize: "15.5px", lineHeight: 1.9 }}
          />
          <div className="flex items-center justify-between border-t border-border px-6 py-2 text-sm">
            <span
              data-testid="writing-wordcount"
              className={`font-mono font-semibold tabular-nums ${wc >= wordLimit ? "text-green" : "text-muted"}`}
            >
              {wc} từ
            </span>
            <span className="text-muted">Mục tiêu: {wordLimit} từ</span>
          </div>
        </div>
      }
    />
  );
}
