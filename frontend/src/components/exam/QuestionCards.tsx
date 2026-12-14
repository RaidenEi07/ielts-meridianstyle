"use client";

import { CheckCircle2, Flag, Lightbulb, XCircle } from "lucide-react";
import { KidsMatchingGame } from "@/components/kids/KidsMatchingGame";
import { optionReviewClass, QuestionRenderer } from "@/components/QuestionRenderer";
import type { GradedItem, PlayerQuestion } from "@/lib/types";
import { cardLabel, isFocusedQuestion, round2 } from "./grouping";
import { useImperativeHtml } from "./examDom";

/** Badge Đúng/Sai/Đúng-một-phần/Chấm-tay khi xem lại. */
export function ReviewStatusBadge({ review }: { review: GradedItem }) {
  if (review.correct === true) {
    return (
      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-green">
        <CheckCircle2 className="h-3.5 w-3.5" /> Đúng
      </span>
    );
  }
  if (review.correct === false && review.awardedMark != null && review.awardedMark > 0) {
    return (
      <span className="shrink-0 text-xs font-semibold text-accent">
        Đúng {round2(review.awardedMark)}/{round2(review.mark)}
      </span>
    );
  }
  if (review.correct === false) {
    return (
      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-red">
        <XCircle className="h-3.5 w-3.5" /> Sai
      </span>
    );
  }
  return <span className="shrink-0 text-xs text-muted">Chấm tay</span>;
}

/** Border + nền nhạt theo kết quả đúng/sai khi xem lại. */
export function reviewTint(review?: GradedItem): string {
  if (!review || review.correct == null) return "";
  if (review.correct === true) return "border-green/40 bg-green-soft";
  if (review.awardedMark != null && review.awardedMark > 0) return "border-accent/40 bg-accent-soft";
  return "border-red/40 bg-red-soft";
}

/** Nhận xét của giáo viên (chấm tay / sửa điểm) — hiện khi học viên xem lại bài. */
export function TeacherFeedback({ text }: { text: string }) {
  return (
    <div data-testid="TeacherFeedback">
      <p className="mb-1 text-xs font-semibold text-accent">Nhận xét của giáo viên</p>
      <p className="whitespace-pre-wrap">{text}</p>
    </div>
  );
}

/** Khối "Đáp án đúng" hiện dưới câu hỏi khi xem lại. */
export function ReviewAnswerBox({ review }: { review: GradedItem }) {
  const hasAnything =
    review.correctAnswerLines.length > 0 || review.answerParagraphHtml || review.explanation || review.feedback;
  if (!hasAnything) return null;
  return (
    <div className="mt-3 space-y-2 bg-accent-soft p-3 text-sm">
      {review.feedback && <TeacherFeedback text={review.feedback} />}
      {review.correctAnswerLines.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-accent">
            <Lightbulb className="h-3.5 w-3.5" /> Đáp án đúng
          </p>
          <ul className="space-y-0.5">
            {review.correctAnswerLines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {review.answerParagraphHtml && (
        <div>
          <p className="mb-1 text-xs font-semibold text-accent">
            Đáp án nằm ở đoạn {review.answerParagraphIndex} trong passage:
          </p>
          <div
            className="prose prose-sm dark:prose-invert"
            dangerouslySetInnerHTML={{ __html: review.answerParagraphHtml }}
          />
        </div>
      )}
      {review.explanation && (
        <div>
          <p className="mb-1 text-xs font-semibold text-accent">Giải thích:</p>
          <div
            className="prose prose-sm dark:prose-invert"
            dangerouslySetInnerHTML={{ __html: review.explanation }}
          />
        </div>
      )}
    </div>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Nhiều câu dùng chung 1 đoạn hướng dẫn → 1 khung viền duy nhất, tiêu đề hiện
 * 1 lần, mỗi câu bên dưới không có khung riêng (khớp đề IELTS thật). */
export function InstructionGroupCard({
  intro,
  items,
  order,
  answers,
  flagged,
  focusedId,
  onAnswer,
  onFlag,
  review,
}: {
  intro: string;
  items: PlayerQuestion[];
  order: Map<string, number>;
  answers: Record<number, any>;
  flagged: Set<number>;
  focusedId: string | null;
  onAnswer: (q: PlayerQuestion, r: any) => void;
  onFlag: (id: number) => void;
  review?: Map<number, GradedItem>;
}) {
  const introRef = useImperativeHtml(intro);
  return (
    <div className="border border-border bg-surface p-4">
      <div
        ref={introRef}
        data-highlightable="true"
        className="prose prose-sm dark:prose-invert mb-3 max-w-none border-b border-border pb-3"
        style={{ color: "var(--muted)" }}
      />
      <div className="divide-y divide-border">
        {items.map((q) => (
          <QuestionCard
            key={q.quizQuestionId}
            bare
            index={cardLabel(q, order)}
            question={q}
            answer={answers[q.quizQuestionId]}
            flagged={flagged.has(q.quizQuestionId)}
            order={order}
            focused={isFocusedQuestion(focusedId, q.quizQuestionId)}
            onChange={(r) => onAnswer(q, r)}
            onFlag={() => onFlag(q.quizQuestionId)}
            review={review?.get(q.quizQuestionId)}
          />
        ))}
      </div>
    </div>
  );
}

export function QuestionCard({
  index,
  question,
  answer,
  flagged,
  focused,
  order,
  onChange,
  onFlag,
  review,
  bare,
}: {
  index: number | string;
  question: PlayerQuestion;
  answer: any;
  flagged: boolean;
  focused?: boolean;
  order?: Map<string, number>;
  onChange: (r: any) => void;
  onFlag: () => void;
  review?: GradedItem;
  bare?: boolean;
}) {
  // CLOZE's stem IS the fill-in passage with {n} markers — QuestionRenderer
  // renders it complete, so re-showing it here would duplicate raw text.
  const showStemHeader = question.type !== "CLOZE";
  const stemRef = useImperativeHtml(showStemHeader ? (question.stem ?? question.name) : "");
  return (
    <div
      id={`q-${question.quizQuestionId}`}
      className={`${bare ? "" : "border"} p-4 transition-colors ${
        focused
          ? "border-text ring-2 ring-text/30 bg-surface"
          : reviewTint(review) || (bare ? "" : "border-border bg-surface")
      }`}
    >
      <div className="mb-3 flex items-start gap-3">
        {index !== "" && (
          <span
            className="grid h-7 shrink-0 place-items-center bg-soft px-2 text-sm font-semibold tabular-nums text-text"
            style={{ minWidth: "1.75rem" }}
          >
            {index}
          </span>
        )}
        <div
          ref={stemRef}
          data-highlightable="true"
          className="prose prose-sm dark:prose-invert max-w-none flex-1 font-medium"
        />
        {review && <ReviewStatusBadge review={review} />}
        <button
          type="button"
          onClick={onFlag}
          title="Đánh dấu"
          className={flagged ? "text-text" : "text-faint hover:text-text"}
        >
          <Flag className="h-4 w-4" fill={flagged ? "currentColor" : "none"} />
        </button>
      </div>

      <div className={index !== "" ? "pl-10" : undefined}>
        <div className={review && question.type !== "ESSAY" ? "pointer-events-none" : undefined}>
          {question.audience === "KIDS" && question.type === "MATCHING" ? (
            <KidsMatchingGame
              pairs={question.matchingPairs}
              pool={question.matchingRightPool}
              answer={answer}
              onChange={onChange}
            />
          ) : (
            <QuestionRenderer
              question={question}
              answer={answer}
              onChange={onChange}
              blankOrder={order}
              review={review}
            />
          )}
        </div>
        {review && <ReviewAnswerBox review={review} />}
      </div>
    </div>
  );
}

/** Bảng lưới gộp N câu MC dùng chung 1 bộ đáp án (vd Yes/No/Not Given). */
export function McGridCard({
  columns,
  rows,
  order,
  answers,
  flagged,
  focusedId,
  onAnswer,
  onFlag,
  review,
}: {
  columns: string[];
  rows: PlayerQuestion[];
  order: Map<string, number>;
  answers: Record<number, any>;
  flagged: Set<number>;
  focusedId: string | null;
  onAnswer: (q: PlayerQuestion, r: any) => void;
  onFlag: (id: number) => void;
  review?: Map<number, GradedItem>;
}) {
  return (
    <div className="border border-border bg-surface p-4">
      <div className="overflow-x-auto border border-border">
        <table className="w-full min-w-max border-collapse text-sm">
          <thead>
            <tr className="bg-soft">
              <th className="border-b border-border p-3 text-left font-semibold text-text" />
              {columns.map((c) => (
                <th
                  key={c}
                  className="min-w-14 border-b border-l border-border p-3 text-center font-semibold text-text"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((q, idx) => {
              const selected: number[] = answers[q.quizQuestionId]?.selectedOptionIds ?? [];
              const isFlagged = flagged.has(q.quizQuestionId);
              const rowReview = review?.get(q.quizQuestionId);
              const tint = reviewTint(rowReview);
              return (
                <tr
                  key={q.quizQuestionId}
                  className={`${tint || (idx % 2 === 1 ? "bg-soft/40" : "")} ${
                    isFocusedQuestion(focusedId, q.quizQuestionId) ? "ring-2 ring-inset ring-text" : ""
                  }`}
                >
                  <td id={`q-${q.quizQuestionId}`} className="border-b border-border p-3">
                    <div className="flex items-start gap-2">
                      <span className="grid h-6 w-6 shrink-0 place-items-center bg-soft text-xs font-semibold tabular-nums text-text">
                        {order.get(`${q.quizQuestionId}`) ?? ""}
                      </span>
                      <span className="flex-1 font-medium text-text">{q.stem ?? q.name}</span>
                      {rowReview && <ReviewStatusBadge review={rowReview} />}
                      <button
                        type="button"
                        onClick={() => onFlag(q.quizQuestionId)}
                        title="Đánh dấu"
                        className={isFlagged ? "text-text" : "text-faint hover:text-text"}
                      >
                        <Flag className="h-4 w-4" fill={isFlagged ? "currentColor" : "none"} />
                      </button>
                    </div>
                    {rowReview && <ReviewAnswerBox review={rowReview} />}
                  </td>
                  {q.options.map((opt) => {
                    const checked = selected.includes(opt.id);
                    const cellCls = optionReviewClass(rowReview, opt.id, checked);
                    return (
                      <td
                        key={opt.id}
                        className={`border-b border-l border-border p-0 text-center ${cellCls ?? ""}`}
                      >
                        <label className="flex h-full w-full cursor-pointer items-center justify-center p-3 hover:bg-soft">
                          <input
                            type="radio"
                            className="h-4 w-4 accent-current"
                            name={`mcgrid-${q.quizQuestionId}`}
                            checked={checked}
                            disabled={!!rowReview}
                            onChange={() => onAnswer(q, { selectedOptionIds: [opt.id] })}
                          />
                        </label>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Thẻ phụ cho câu DRAG_DROP_TEXT nhúng vào đoạn văn (Matching Headings) — ô
 * trống thật nằm bên đoạn văn, thẻ này chỉ nhắc cách làm + cờ đánh dấu. */
export function EmbeddedMatchingInfoCard({
  index,
  question,
  flagged,
  focused,
  onFlag,
  review,
  headingBank,
}: {
  index: number | string;
  question: PlayerQuestion;
  flagged: boolean;
  focused?: boolean;
  onFlag: () => void;
  review?: GradedItem;
  /** Danh sách tiêu đề kéo được (ReadingLayout dựng); không truyền = danh sách tĩnh. */
  headingBank?: React.ReactNode;
}) {
  return (
    <div
      id={`q-${question.quizQuestionId}`}
      data-testid="EmbeddedMatchingInfoCard"
      className={`border p-4 transition-colors ${
        focused ? "border-text ring-2 ring-text/30 bg-surface" : reviewTint(review) || "border-border bg-surface"
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          className="grid h-7 shrink-0 place-items-center bg-soft px-2 text-sm font-semibold tabular-nums text-text"
          style={{ minWidth: "1.75rem" }}
        >
          {index}
        </span>
        <div className="min-w-0 flex-1 space-y-3 text-sm text-text">
          {question.groupIntro?.trim() && (
            <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: question.groupIntro }} />
          )}
          {question.stem?.trim() && (
            <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: question.stem }} />
          )}
          {headingBank ??
            (question.dragItems.length > 0 && (
              <div data-testid="heading-list" className="border border-border p-3">
                <p className="mb-2 font-semibold">List of Headings</p>
                <ul className="space-y-1">
                  {question.dragItems.map((item) => (
                    <li key={item.id} className="[&>p]:inline" dangerouslySetInnerHTML={{ __html: item.content }} />
                  ))}
                </ul>
              </div>
            ))}
        </div>
        {review && <ReviewStatusBadge review={review} />}
        <button
          type="button"
          onClick={onFlag}
          title="Đánh dấu"
          className={flagged ? "text-text" : "text-faint hover:text-text"}
        >
          <Flag className="h-4 w-4" fill={flagged ? "currentColor" : "none"} />
        </button>
      </div>
      {review && <ReviewAnswerBox review={review} />}
    </div>
  );
}
