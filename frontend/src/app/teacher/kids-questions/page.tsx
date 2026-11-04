"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BulkRenameDialog } from "@/components/BulkRenameDialog";
import { CategoryTree } from "@/components/CategoryTree";
import { PageHeader } from "@/components/PageHeader";
import { ApiError, questionBankApi } from "@/lib/api";
import { TYPE_META } from "@/lib/questionTypes";
import type { QuestionCategoryNode, QuestionDetail, QuestionSummary } from "@/lib/types";
import { useAuthStore } from "@/store/auth";
import { useConfirm } from "@/store/confirm";
import { useToast } from "@/store/toast";
import { PreviewModal } from "../questions/PreviewModal";

/**
 * Ngân hàng câu hỏi Trẻ em — route riêng biệt với /teacher/questions để không
 * ai thấy nhầm nội dung IELTS lẫn với Trẻ em. Luôn lọc audience=KIDS.
 */
export default function KidsQuestionBankPage() {
  const router = useRouter();
  const { accessToken, hydrated, loadMe } = useAuthStore();

  const [ready, setReady] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [categories, setCategories] = useState<QuestionCategoryNode[]>([]);
  const [questions, setQuestions] = useState<QuestionSummary[]>([]);
  const [activeCat, setActiveCat] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<QuestionDetail | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkWorking, setBulkWorking] = useState(false);
  const [showBulkRename, setShowBulkRename] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  useEffect(() => {
    if (!hydrated) return;
    if (!accessToken) {
      router.replace("/login");
      return;
    }
    loadMe()
      .then(() => setAllowed(useAuthStore.getState().systemCapabilities.includes("question:manage")))
      .catch(() => {})
      .finally(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, accessToken]);

  useEffect(() => {
    if (!allowed || !accessToken) return;
    questionBankApi.categories(accessToken, "KIDS").then(setCategories).catch(() => {});
  }, [allowed, accessToken]);

  function refresh() {
    if (!allowed || !accessToken) return;
    questionBankApi
      .questions(accessToken, activeCat ?? undefined, "KIDS")
      .then(setQuestions)
      .catch(() => {});
  }

  useEffect(() => {
    refresh();
    setSelected(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, accessToken, activeCat]);

  function toggleSelected(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // So khớp theo từng id chứ không so số lượng (xem chú thích cùng chỗ ở admin/users).
  const allSelected = questions.length > 0 && questions.every((q) => selected.has(q.id));

  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) questions.forEach((q) => next.delete(q.id));
      else questions.forEach((q) => next.add(q.id));
      return next;
    });
  }

  async function bulkDelete() {
    if (!accessToken || selected.size === 0) return;
    if (!(await confirm(`Xóa ${selected.size} câu hỏi đã chọn? Hành động này không thể hoàn tác.`))) {
      return;
    }
    setError(null);
    setBulkWorking(true);
    try {
      const count = selected.size;
      await questionBankApi.bulkDeleteQuestions(accessToken, [...selected]);
      setSelected(new Set());
      refresh();
      toast.success(`Đã xóa ${count} câu hỏi`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Xóa hàng loạt thất bại";
      setError(msg);
      toast.error(msg);
    } finally {
      setBulkWorking(false);
    }
  }

  async function bulkDuplicate() {
    if (!accessToken || selected.size === 0) return;
    setError(null);
    setBulkWorking(true);
    try {
      const count = selected.size;
      await questionBankApi.bulkDuplicateQuestions(accessToken, [...selected]);
      setSelected(new Set());
      refresh();
      toast.success(`Đã nhân đôi ${count} câu hỏi`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Nhân đôi hàng loạt thất bại";
      setError(msg);
      toast.error(msg);
    } finally {
      setBulkWorking(false);
    }
  }

  async function applyBulkRename(renames: { id: number; name: string }[]) {
    if (!accessToken) return;
    const count = renames.length;
    await Promise.all(
      renames.map(async (r) => {
        const detail = await questionBankApi.question(accessToken, r.id);
        await questionBankApi.updateQuestion(accessToken, r.id, {
          categoryId: detail.categoryId,
          type: detail.type,
          name: r.name,
          stem: detail.stem ?? undefined,
          passageId: detail.passageId ?? undefined,
          answerParagraphIndex: detail.answerParagraphIndex ?? undefined,
          explanation: detail.explanation ?? undefined,
          defaultMark: detail.defaultMark,
          settings: detail.settings,
          tags: detail.tags,
          options: detail.options,
          matchingPairs: detail.matchingPairs,
          dragItems: detail.dragItems,
          dragZones: detail.dragZones,
          clozeSubAnswers: detail.clozeSubAnswers,
          gridColumns: detail.gridColumns,
          gridRows: detail.gridRows,
        });
      }),
    );
    setSelected(new Set());
    setShowBulkRename(false);
    refresh();
    toast.success(`Đã đổi tên ${count} câu hỏi`);
  }

  async function openPreview(id: number) {
    if (!accessToken) return;
    setError(null);
    try {
      const detail = await questionBankApi.question(accessToken, id);
      setPreviewing(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Không tải được câu hỏi");
    }
  }

  async function removeQuestion(id: number, name: string) {
    if (!accessToken) return;
    if (!(await confirm(`Xóa câu hỏi "${name}"? Hành động này không thể hoàn tác.`))) return;
    setError(null);
    try {
      await questionBankApi.deleteQuestion(accessToken, id);
      refresh();
      toast.success("Đã xóa câu hỏi");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Xóa câu hỏi thất bại";
      setError(msg);
      toast.error(msg);
    }
  }

  if (!hydrated || !ready) {
    return <div className="grid min-h-screen place-items-center text-muted">Đang tải…</div>;
  }

  if (!allowed) {
    return (
      <div className="grid min-h-screen place-items-center px-6 text-center">
        <div>
          <p className="text-lg font-semibold">Không có quyền truy cập</p>
          <p className="mt-1 text-sm text-muted">
            Trang này cần quyền <code>question:manage</code>.
          </p>
          <Link href="/dashboard" className="mt-4 inline-block text-accent">
            ← Về bảng điều khiển
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg">
      <PageHeader
        title="Ngân hàng câu hỏi — Trẻ em"
        backHref="/teacher/question-bank"
        backLabel="Ngân hàng câu hỏi"
      />

      <div className="mx-auto grid max-w-6xl gap-6 px-6 py-8 md:grid-cols-[240px_1fr]">
        {/* Cây danh mục (chỉ danh mục KIDS) */}
        <aside className="md:sticky md:top-8 md:self-start">
          <div className="rounded-card border border-border bg-surface p-4">
            <h2 className="mb-2 text-sm font-semibold text-muted">Danh mục</h2>
            <button
              type="button"
              onClick={() => setActiveCat(null)}
              className={`mb-1 w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                activeCat === null
                  ? "bg-primary-soft font-semibold text-primary"
                  : "text-text hover:bg-soft"
              }`}
            >
              Tất cả
            </button>
            <CategoryTree categories={categories} activeCat={activeCat} onSelect={setActiveCat} />
          </div>
        </aside>

        {/* Bảng câu hỏi */}
        <main className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-bold">Câu hỏi ({questions.length})</h1>
            <Link
              href="/teacher/kids-questions/new"
              className="rounded-lg bg-primary-fill px-4 py-2 text-sm font-semibold text-white"
            >
              + Tạo câu hỏi mới
            </Link>
          </div>
          {error && <p className="mb-3 text-sm text-red">{error}</p>}
          {selected.size > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-primary-soft p-3 text-sm">
              <span className="font-medium text-primary">{selected.size} câu hỏi đã chọn</span>
              <button
                type="button"
                onClick={bulkDuplicate}
                disabled={bulkWorking}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-text disabled:opacity-60"
              >
                Nhân đôi ({selected.size})
              </button>
              <button
                type="button"
                onClick={() => setShowBulkRename(true)}
                disabled={bulkWorking}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-text disabled:opacity-60"
              >
                Đổi tên hàng loạt
              </button>
              <button
                type="button"
                onClick={bulkDelete}
                disabled={bulkWorking}
                className="rounded-lg bg-red-fill px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                Xóa ({selected.size})
              </button>
            </div>
          )}
          <div className="overflow-x-auto rounded-card border border-border bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="bg-soft text-muted">
                <tr>
                  <th className="px-4 py-2.5">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th className="px-4 py-2.5 font-medium">Tên</th>
                  <th className="px-4 py-2.5 font-medium">Loại</th>
                  <th className="px-4 py-2.5 text-right font-medium">Điểm</th>
                  <th className="px-4 py-2.5 text-right font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {questions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-muted">
                      Chưa có câu hỏi nào.
                    </td>
                  </tr>
                ) : (
                  questions.map((q) => {
                    const meta = TYPE_META[q.type] ?? {
                      label: q.type,
                      cls: "bg-soft text-muted",
                    };
                    return (
                      <tr key={q.id} className="border-t border-border">
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={selected.has(q.id)}
                            onChange={() => toggleSelected(q.id)}
                          />
                        </td>
                        <td className="px-4 py-3 font-medium">{q.name}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${meta.cls}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-muted">
                          {q.defaultMark}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-3 text-xs">
                            <button
                              type="button"
                              onClick={() => openPreview(q.id)}
                              className="font-semibold text-accent"
                            >
                              Xem trước
                            </button>
                            <Link
                              href={`/teacher/kids-questions/${q.id}`}
                              className="font-semibold text-primary"
                            >
                              Sửa
                            </Link>
                            <button
                              type="button"
                              onClick={() => removeQuestion(q.id, q.name)}
                              className="font-semibold text-red"
                            >
                              Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </main>
      </div>

      {previewing && (
        <PreviewModal question={previewing} onClose={() => setPreviewing(null)} />
      )}

      {showBulkRename && (
        <BulkRenameDialog
          items={questions
            .filter((q) => selected.has(q.id))
            .map((q) => ({ id: q.id, label: q.name }))}
          onApply={applyBulkRename}
          onClose={() => setShowBulkRename(false)}
        />
      )}
    </div>
  );
}

