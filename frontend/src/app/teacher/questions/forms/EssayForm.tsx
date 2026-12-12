"use client";

import { RichTextEditor } from "@/components/RichTextEditor";

export function EssayForm({
  wordLimit,
  onWordLimitChange,
  timeLimit,
  onTimeLimitChange,
  rubric,
  onRubricChange,
  responseTemplate,
  onResponseTemplateChange,
  examTask,
  onExamTaskChange,
  token,
}: {
  wordLimit: string;
  onWordLimitChange: (v: string) => void;
  /** Thời gian đề xuất (phút) — hiện thành dòng "You should spend about N
   * minutes on this task." trên màn hình làm bài, cùng với "Write at least
   * {wordLimit} words." — để trống thì không hiện dòng hướng dẫn này. */
  timeLimit: string;
  onTimeLimitChange: (v: string) => void;
  rubric: string[];
  onRubricChange: (v: string[]) => void;
  /** Khung trả lời (HTML) điền sẵn vào ô làm bài của học viên — giống "Response template" của Moodle. */
  responseTemplate: string;
  onResponseTemplateChange: (v: string) => void;
  /** Bật (mặc định) = bài viết thi thật, tách thành "Writing Task" riêng. Tắt = khung gõ tự do nằm chung trong Part
   * cùng các câu khác (vd bảng "Check-up" trả lời tự do, không có đáp án cố định). */
  examTask: boolean;
  onExamTaskChange: (v: boolean) => void;
  token: string;
}) {
  function updateCriterion(i: number, v: string) {
    onRubricChange(rubric.map((r, idx) => (idx === i ? v : r)));
  }
  function addCriterion() {
    onRubricChange([...rubric, ""]);
  }
  function removeCriterion(i: number) {
    onRubricChange(rubric.filter((_, idx) => idx !== i));
  }

  return (
    <div className="space-y-2">
      <label data-testid="essay-exam-task" className="flex items-start gap-2 rounded-lg border border-border bg-surface p-3">
        <input
          type="checkbox"
          checked={examTask}
          onChange={(e) => onExamTaskChange(e.target.checked)}
          className="mt-0.5 h-4 w-4"
        />
        <span className="text-sm">
          <span className="font-semibold">Thi thật — bài viết (Writing Task) riêng</span>
          <span className="block text-xs text-muted">
            {examTask
              ? "Câu này tách thành 1 Task riêng như phòng thi thật: đề bên trái, ô viết bên phải, có đếm số từ."
              : "Câu này là khung gõ tự do nằm chung trong Part, ngay giữa các câu khác (như câu Đúng/Sai, Trắc nghiệm) — dùng cho câu trả lời tự do không có đáp án cố định. Vẫn chấm tay như Essay."}
          </span>
        </span>
      </label>
      {examTask && (
      <div className="flex gap-4">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Giới hạn số từ</span>
          <input
            type="number"
            value={wordLimit}
            onChange={(e) => onWordLimitChange(e.target.value)}
            className="input w-32 text-sm"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Thời gian đề xuất (phút)</span>
          <input
            type="number"
            value={timeLimit}
            onChange={(e) => onTimeLimitChange(e.target.value)}
            placeholder="VD: 20"
            className="input w-32 text-sm"
          />
        </label>
      </div>
      )}
      <div data-testid="essay-response-template">
        <span className="mb-1 block text-xs font-medium text-muted">Khung trả lời (Response template)</span>
        <p className="mb-1 text-xs text-muted">
          Dán hoặc soạn sẵn khung (vd 1 bảng). Ô làm bài của học viên sẽ có sẵn khung này, học viên chỉ cần
          điền/sửa theo khung. Để trống thì học viên viết vào ô chữ thường như cũ.
        </p>
        <div className="rounded-lg border border-border bg-surface">
          <RichTextEditor value={responseTemplate} onChange={onResponseTemplateChange} token={token} />
        </div>
      </div>
      <div>
        <span className="mb-1 block text-xs font-medium text-muted">
          Tiêu chí chấm (rubric) — Essay luôn chấm tay, không tự động
        </span>
        {rubric.map((r, i) => (
          <div key={i} className="mb-1 flex items-center gap-2">
            <input
              value={r}
              onChange={(e) => updateCriterion(i, e.target.value)}
              placeholder={`Tiêu chí ${i + 1}`}
              className="input flex-1 text-sm"
            />
            <button type="button" onClick={() => removeCriterion(i)} className="text-xs text-red">
              Xóa
            </button>
          </div>
        ))}
        <button type="button" onClick={addCriterion} className="text-sm font-semibold text-accent">
          + Thêm tiêu chí
        </button>
      </div>
    </div>
  );
}
