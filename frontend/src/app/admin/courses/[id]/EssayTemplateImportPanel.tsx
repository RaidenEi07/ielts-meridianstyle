"use client";

import { FileUp } from "lucide-react";
import { useState } from "react";
import { ApiError, essayTemplateImportApi } from "@/lib/api";
import type { EssayTemplateImportItem, EssayTemplateImportResult } from "@/lib/types";
import { useToast } from "@/store/toast";

const STATUS_META: Record<EssayTemplateImportItem["status"], { label: string; cls: string }> = {
  UPDATE: { label: "Sẽ điền", cls: "bg-primary-soft text-primary" },
  SAME: { label: "Đã có sẵn", cls: "bg-green-soft text-green" },
  UNSURE: { label: "Bỏ qua — không chắc", cls: "bg-accent-soft text-accent" },
  NO_MATCH: { label: "Không tìm thấy", cls: "bg-soft text-muted" },
};

/**
 * Điền "Khung trả lời" cho các câu Essay đã có trong khóa này từ bản sao lưu Moodle (.mbz). Khớp theo
 * chương → quiz → thứ tự câu Essay (tên câu Essay trong Moodle hay trùng nhau nên không dùng được); xem trước
 * rồi mới điền, câu nào không chắc thì bỏ qua.
 */
export function EssayTemplateImportPanel({ courseId, token }: { courseId: number; token: string }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<"read" | "apply" | null>(null);
  const [result, setResult] = useState<EssayTemplateImportResult | null>(null);
  const toast = useToast();

  async function readFile() {
    if (!file) return;
    setBusy("read");
    setResult(null);
    try {
      setResult(await essayTemplateImportApi.preview(token, courseId, file));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không đọc được tệp .mbz");
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    if (!result) return;
    setBusy("apply");
    try {
      const r = await essayTemplateImportApi.apply(token, courseId, result.planId);
      setResult(r);
      toast.success(`Đã điền khung trả lời cho ${r.toUpdate} câu Essay.`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không điền được khung trả lời");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section data-testid="EssayTemplateImportPanel" className="rounded-card border border-border bg-surface p-6">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <span>
          <span className="block text-lg font-semibold">Nhập khung trả lời Essay từ Moodle (.mbz)</span>
          <span className="block text-sm text-muted">
            Điền &quot;Response template&quot; cho các câu Essay đã có trong khóa này, lấy từ bản sao lưu khóa Moodle.
          </span>
        </span>
        <span className="text-sm font-semibold text-accent">{open ? "Thu gọn" : "Mở"}</span>
      </button>

      {open && (
        <div className="mt-4 space-y-4">
          <p className="text-xs text-muted">
            Khớp theo <strong>tên chương → tên quiz → thứ tự câu Essay</strong> trong quiz (đúng cách khóa đã được
            nhập từ Moodle), đề bài dùng để kiểm tra chéo. Câu nào không chắc sẽ được bỏ qua, không điền nhầm. Chỉ
            sửa khung trả lời, không đụng tới nội dung khác của câu hỏi. Tệp lớn (có audio) có thể mất vài phút để
            tải lên.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept=".mbz"
              data-testid="essay-template-file"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setResult(null);
              }}
              className="text-sm"
            />
            <button
              type="button"
              data-testid="essay-template-read"
              onClick={readFile}
              disabled={!file || busy !== null}
              className="flex items-center gap-1.5 rounded-lg bg-primary-fill px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              <FileUp className="h-4 w-4" />
              {busy === "read" ? "Đang tải lên & đọc tệp…" : "Đọc tệp & xem trước"}
            </button>
          </div>

          {result && (
            <div className="space-y-3" data-testid="essay-template-result">
              <p className="text-sm">
                Tệp có <strong>{result.moodleEssays}</strong> câu Essay trong các quiz, trong đó{" "}
                <strong>{result.withTemplate}</strong> câu có khung trả lời.{" "}
                {result.applied ? "Đã điền" : "Sẽ điền"} <strong>{result.toUpdate}</strong> câu · đã có sẵn{" "}
                {result.same} · bỏ qua {result.unsure} · không tìm thấy {result.noMatch}.
              </p>
              {result.withTemplate === 0 && (
                <p className="text-sm text-muted">
                  Không câu Essay nào trong tệp này có khung trả lời (Response template) — không có gì để điền.
                </p>
              )}
              {result.items.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-bg text-left text-xs uppercase tracking-wide text-muted">
                        <th className="px-3 py-2 font-semibold">Moodle (chương / quiz / câu)</th>
                        <th className="px-3 py-2 font-semibold">Câu trên web</th>
                        <th className="px-3 py-2 font-semibold">Khung</th>
                        <th className="px-3 py-2 font-semibold">Kết quả</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.items.map((it, i) => {
                        const meta = STATUS_META[it.status];
                        return (
                          <tr key={i} data-testid={`essay-template-item-${i}`} className="border-b border-border last:border-0">
                            <td className="px-3 py-2">
                              <p className="font-medium">{it.moodleQuiz}</p>
                              <p className="text-xs text-muted">
                                {it.moodleSection || "—"} · câu &quot;{it.moodleQuestionName}&quot;
                              </p>
                            </td>
                            <td className="px-3 py-2 text-muted">
                              {it.questionId ? (
                                <>
                                  {it.quizTitle} · <span className="font-mono">#{it.questionId}</span>
                                </>
                              ) : (
                                (it.quizTitle ?? "—")
                              )}
                            </td>
                            <td className="max-w-xs px-3 py-2 text-xs text-muted">{it.templatePreview}</td>
                            <td className="px-3 py-2">
                              <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${meta.cls}`}>
                                {result.applied && it.status === "UPDATE" ? "Đã điền" : meta.label}
                              </span>
                              {it.note && <p className="mt-1 text-xs text-muted">{it.note}</p>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {!result.applied && result.toUpdate > 0 && (
                <button
                  type="button"
                  data-testid="essay-template-apply"
                  onClick={apply}
                  disabled={busy !== null}
                  className="rounded-lg bg-primary-fill px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy === "apply" ? "Đang điền…" : `Điền khung trả lời cho ${result.toUpdate} câu`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
