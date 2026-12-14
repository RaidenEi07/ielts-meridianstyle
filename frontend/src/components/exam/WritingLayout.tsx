"use client";

import { stripInlineTextColors } from "@/lib/sanitizeHtml";
import type { GradedItem } from "@/lib/types";
import { TeacherFeedback } from "./QuestionCards";
import { round2 } from "./grouping";
import { EssayRichAnswer, isBlankHtml } from "./EssayRichAnswer";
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
  responseTemplate,
  html,
  onRichChange,
  readOnly = false,
  review,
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
  /** Khung trả lời giáo viên đặt sẵn (HTML, vd 1 bảng). Có khung → ô soạn có định dạng điền sẵn khung. */
  responseTemplate?: string | null;
  /** Bài đã viết dạng HTML (chỉ có ở câu có khung trả lời). */
  html?: string | null;
  onRichChange?: (text: string, html: string) => void;
  readOnly?: boolean;
  /** Kết quả chấm câu này khi xem lại (điểm + nhận xét của giáo viên). */
  review?: GradedItem;
}) {
  // Bài đã có html thì luôn mở lại dạng có định dạng (kể cả khi khung bị gỡ sau đó).
  const rich = Boolean(html) || !isBlankHtml(responseTemplate);
  // Chưa sửa gì thì ô soạn đang hiện nguyên khung → đếm từ theo khung để con số khớp với cái đang thấy.
  const wc = wordCount(
    value || (rich && !html ? (responseTemplate ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ") : ""),
  );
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
              dangerouslySetInnerHTML={{
                __html: stripInlineTextColors(groupIntro),
              }}
            />
          )}
          <p className="mb-3 text-sm italic text-muted">{instruction}</p>
          <div
            className="prose prose-sm dark:prose-invert max-w-none"
            style={{
              fontFamily: "var(--font-serif)",
              fontSize: "15.5px",
              lineHeight: 1.8,
            }}
            dangerouslySetInnerHTML={{ __html: stripInlineTextColors(stem) }}
          />
          {review && (
            <div data-testid="writing-review" className="mt-5 space-y-2 rounded-lg bg-accent-soft p-3 text-sm">
              <p className="font-semibold">
                Điểm:{" "}
                {review.awardedMark != null ? (
                  `${round2(review.awardedMark)}/${round2(review.mark)}`
                ) : (
                  <span className="font-normal italic text-muted">giáo viên chưa chấm</span>
                )}
              </p>
              {review.feedback && <TeacherFeedback text={review.feedback} />}
            </div>
          )}
        </div>
      }
      right={
        <div className="flex h-full flex-col" data-testid="writing-answer">
          {rich ? (
            <EssayRichAnswer
              html={html || responseTemplate || ""}
              onChange={(text, h) => onRichChange?.(text, h)}
              readOnly={readOnly}
            />
          ) : (
            <textarea
              value={value}
              readOnly={readOnly}
              onChange={(e) => onChange(e.target.value)}
              placeholder="Viết bài của bạn tại đây…"
              spellCheck={false}
              className="min-h-0 flex-1 resize-none border-0 bg-transparent px-6 py-5 text-text outline-none"
              style={{
                fontFamily: "var(--font-serif)",
                fontSize: "15.5px",
                lineHeight: 1.9,
              }}
            />
          )}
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
