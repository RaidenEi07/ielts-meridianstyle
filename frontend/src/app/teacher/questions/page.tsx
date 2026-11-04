"use client";

import { Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BulkRenameDialog } from "@/components/BulkRenameDialog";
import { CategoryTree } from "@/components/CategoryTree";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { ApiError, questionBankApi } from "@/lib/api";
import { categoryOptionLabel } from "@/lib/categoryLabel";
import { QUESTION_TYPES, TYPE_META } from "@/lib/questionTypes";
import type {
  ImportSummary,
  QuestionCategoryNode,
  QuestionDetail,
  QuestionSummary,
  TextImportSummary,
} from "@/lib/types";
import { useAuthStore } from "@/store/auth";
import { useConfirm } from "@/store/confirm";
import { useToast } from "@/store/toast";
import { EditModal } from "./EditModal";
import { PreviewModal } from "./PreviewModal";

// Danh sách câu hỏi có thể lên tới hàng nghìn (vd chọn "Tất cả") — render hết
// 1 lần vào 1 bảng khiến DOM quá nặng, thao tác (kể cả bấm "Sửa") trở nên ì
// ạch/như không phản hồi. Phân trang phía client để giữ số dòng render tại 1
// thời điểm ở mức nhẹ, không cần đổi hợp đồng API (server vẫn trả về đủ danh
// sách đã lọc theo danh mục/dạng).
const PAGE_SIZE = 50;

export default function QuestionBankPage() {
  const router = useRouter();
  const { accessToken, hydrated, loadMe, hasCapability } = useAuthStore();

  const [ready, setReady] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [categories, setCategories] = useState<QuestionCategoryNode[]>([]);
  const [questions, setQuestions] = useState<QuestionSummary[]>([]);
  const [activeCat, setActiveCat] = useState<number | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<QuestionDetail | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportSummary | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [textImportOpen, setTextImportOpen] = useState(false);
  const [textImportCategoryId, setTextImportCategoryId] = useState<number | "">("");
  const [textImportText, setTextImportText] = useState("");
  const [textImporting, setTextImporting] = useState(false);
  const [textImportResult, setTextImportResult] = useState<TextImportSummary | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkWorking, setBulkWorking] = useState(false);
  const [fixingSingleAnswer, setFixingSingleAnswer] = useState(false);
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

  function refreshCategories() {
    if (!accessToken) return;
    questionBankApi.categories(accessToken, "IELTS").then(setCategories).catch(() => {});
  }

  useEffect(() => {
    if (!allowed || !accessToken) return;
    refreshCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, accessToken]);

  useEffect(() => {
    if (!allowed || !accessToken) return;
    questionBankApi
      .questions(accessToken, activeCat ?? undefined, "IELTS", typeFilter || undefined)
      .then(setQuestions)
      .catch(() => {});
    setSelected(new Set());
    setPage(0);
  }, [allowed, accessToken, activeCat, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(questions.length / PAGE_SIZE));
  const pageItems = questions.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  function refresh() {
    if (!accessToken) return;
    questionBankApi
      .questions(accessToken, activeCat ?? undefined, "IELTS", typeFilter || undefined)
      .then(setQuestions)
      .catch(() => {});
  }

  function toggleSelected(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    // "Chọn tất cả" chỉ áp dụng cho trang hiện tại (không phải toàn bộ danh
    // sách đã lọc) — khớp với những gì người dùng đang thấy trên màn hình.
    const pageIds = pageItems.map((q) => q.id);
    const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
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

  async function duplicateQuestion(id: number) {
    if (!accessToken) return;
    setError(null);
    try {
      await questionBankApi.duplicateQuestion(accessToken, id);
      refresh();
      toast.success("Đã nhân bản câu hỏi");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Nhân bản câu hỏi thất bại";
      setError(msg);
      toast.error(msg);
    }
  }

  async function exportCategory(id: number, name: string) {
    if (!accessToken) return;
    setError(null);
    try {
      const blob = await questionBankApi.exportCategory(accessToken, id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `question-bank-${name.trim().replace(/\s+/g, "-").toLowerCase()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Đã xuất file .zip");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Xuất câu hỏi thất bại";
      setError(msg);
      toast.error(msg);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !accessToken) return;
    setError(null);
    setImportResult(null);
    setImporting(true);
    try {
      const result = await questionBankApi.importBundle(accessToken, file);
      setImportResult(result);
      refresh();
      questionBankApi.categories(accessToken, "IELTS").then(setCategories).catch(() => {});
      toast.success(`Đã nhập ${result.questionsCreated} câu hỏi từ file .zip`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Nhập câu hỏi thất bại";
      setError(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
    }
  }

  async function handleImportText() {
    if (!accessToken || !textImportCategoryId || !textImportText.trim()) return;
    setError(null);
    setTextImportResult(null);
    setTextImporting(true);
    try {
      const result = await questionBankApi.importMcqText(accessToken, {
        categoryId: textImportCategoryId,
        audience: "IELTS",
        text: textImportText,
      });
      setTextImportResult(result);
      if (result.questionsCreated > 0) {
        setTextImportText("");
        refresh();
      }
      if (result.errors.length > 0) {
        toast.error(`Đã tạo ${result.questionsCreated} câu hỏi, ${result.errors.length} block lỗi`);
      } else {
        toast.success(`Đã tạo ${result.questionsCreated} câu hỏi`);
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Nhập nhanh MCQ thất bại";
      setError(msg);
      toast.error(msg);
    } finally {
      setTextImporting(false);
    }
  }

  async function handleFixSingleAnswer() {
    if (!accessToken) return;
    if (!(await confirm(
      "Quét toàn bộ câu MCQ hiện có, tự đánh dấu \"1 đáp án đúng\" cho câu nào chỉ có đúng 1 lựa chọn đúng nhưng chưa được đánh dấu. Tiếp tục?",
      { title: "Tự động sửa MCQ 1 đáp án", confirmLabel: "Sửa", danger: false },
    ))) {
      return;
    }
    setFixingSingleAnswer(true);
    try {
      const fixed = await questionBankApi.fixSingleAnswerMcq(accessToken);
      if (fixed.length > 0) {
        toast.success(`Đã sửa ${fixed.length} câu MCQ thành chế độ 1 đáp án`);
        refresh();
      } else {
        toast.success("Không có câu nào cần sửa");
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Sửa hàng loạt thất bại");
    } finally {
      setFixingSingleAnswer(false);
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
        title="Ngân hàng câu hỏi — Academic"
        backHref="/teacher/question-bank"
        backLabel="Ngân hàng câu hỏi"
      />

      <div className="mx-auto grid max-w-6xl gap-6 px-6 py-8 md:grid-cols-[240px_1fr]">
        {/* Cây danh mục */}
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
            <CategoryTree
              categories={categories}
              activeCat={activeCat}
              onSelect={setActiveCat}
              onExport={exportCategory}
            />
          </div>
        </aside>

        {/* Bảng câu hỏi */}
        <main className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-bold">Câu hỏi ({questions.length})</h1>
            <div className="flex items-center gap-2">
              <input
                ref={importInputRef}
                type="file"
                accept=".zip"
                className="hidden"
                onChange={handleImportFile}
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => importInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-text disabled:opacity-60"
              >
                <Upload className="h-4 w-4" />
                {importing ? "Đang nhập…" : "Nhập"}
              </button>
              <button
                type="button"
                onClick={() => setTextImportOpen((v) => !v)}
                className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-text"
              >
                + Nhập nhanh MCQ
              </button>
              <button
                type="button"
                disabled={fixingSingleAnswer}
                onClick={handleFixSingleAnswer}
                title="Tự đánh dấu 1 đáp án đúng cho các câu MCQ cũ chỉ có đúng 1 lựa chọn đúng"
                className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-text disabled:opacity-60"
              >
                {fixingSingleAnswer ? "Đang sửa…" : "Tự động sửa MCQ 1 đáp án"}
              </button>
              <Link
                href="/teacher/questions/new"
                className="rounded-lg bg-primary-fill px-4 py-2 text-sm font-semibold text-white"
              >
                + Tạo câu hỏi mới
              </Link>
            </div>
          </div>
          <div className="mb-4 flex items-center gap-2">
            <label className="text-sm font-medium text-muted" htmlFor="type-filter">
              Lọc theo dạng
            </label>
            <select
              id="type-filter"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="input w-auto py-1.5 text-sm"
            >
              <option value="">Tất cả các dạng</option>
              {QUESTION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            {typeFilter && (
              <button
                type="button"
                onClick={() => setTypeFilter("")}
                className="text-sm font-semibold text-muted hover:text-text"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
          {error && <p className="mb-3 text-sm text-red">{error}</p>}
          {importResult && (
            <div className="mb-4 rounded-card border border-border bg-surface p-4 text-sm">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-semibold">Kết quả nhập</h3>
                <button
                  type="button"
                  onClick={() => setImportResult(null)}
                  className="text-faint hover:text-text"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="space-y-1 text-muted">
                <li>
                  Danh mục: {importResult.categoriesCreated} tạo mới,{" "}
                  {importResult.categoriesReused} tái sử dụng
                </li>
                <li>
                  Passage: {importResult.passagesCreated} tạo mới,{" "}
                  {importResult.passagesReused} tái sử dụng
                </li>
                <li>
                  Tag: {importResult.tagsCreated} tạo mới, {importResult.tagsReused} tái sử dụng
                </li>
                <li>
                  Câu hỏi: {importResult.questionsCreated} tạo mới,{" "}
                  {importResult.questionsSkippedDuplicate} bỏ qua (trùng tên)
                </li>
              </ul>
              {importResult.warnings.length > 0 && (
                <div className="mt-2 border-t border-border pt-2">
                  <p className="mb-1 font-medium text-red">Cảnh báo:</p>
                  <ul className="list-inside list-disc space-y-0.5 text-red">
                    {importResult.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {textImportOpen && (
            <div className="mb-4 rounded-card border border-border bg-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-semibold">Nhập nhanh MCQ từ văn bản thô</h3>
                <button
                  type="button"
                  onClick={() => setTextImportOpen(false)}
                  className="text-faint hover:text-text"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mb-3 text-xs text-muted">
                Mỗi câu hỏi cách nhau bởi 1 dòng trống: đề bài, các dòng đáp án dạng{" "}
                <code>A. nội dung</code>, rồi 1 dòng <code>ANSWER: &lt;chữ cái&gt;</code>.
              </p>
              <label className="mb-3 block">
                <span className="mb-1 block text-xs font-medium text-muted">Danh mục đích</span>
                <SearchableSelect
                  value={textImportCategoryId}
                  onChange={setTextImportCategoryId}
                  placeholder="Tìm danh mục…"
                  options={categories.map((c) => ({
                    value: c.id,
                    label: categoryOptionLabel(c, categories),
                  }))}
                />
              </label>
              <textarea
                value={textImportText}
                onChange={(e) => setTextImportText(e.target.value)}
                rows={10}
                placeholder={
                  "What is the capital of France?\nA. Paris\nB. London\nC. Rome\nANSWER: A"
                }
                className="input mb-3 w-full font-mono text-sm"
              />
              <button
                type="button"
                disabled={textImporting || !textImportCategoryId || !textImportText.trim()}
                onClick={handleImportText}
                className="rounded-lg bg-primary-fill px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {textImporting ? "Đang nhập…" : "Nhập"}
              </button>
              {textImportResult && (
                <div className="mt-3 border-t border-border pt-3 text-sm">
                  <p className="font-medium text-text">
                    Đã tạo {textImportResult.questionsCreated} câu hỏi
                    {textImportResult.errors.length > 0 &&
                      `, ${textImportResult.errors.length} block lỗi`}
                    .
                  </p>
                  {textImportResult.errors.length > 0 && (
                    <ul className="mt-2 space-y-1.5 text-red">
                      {textImportResult.errors.map((e, i) => (
                        <li key={i}>
                          <span className="font-semibold">Block {e.blockIndex}</span>{" "}
                          (&quot;{e.excerpt}&quot;): {e.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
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
                      checked={
                        pageItems.length > 0 && pageItems.every((q) => selected.has(q.id))
                      }
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th className="px-4 py-2.5 font-medium">Tên</th>
                  <th className="px-4 py-2.5 font-medium">Loại</th>
                  <th className="px-4 py-2.5 font-medium">Tag</th>
                  <th className="px-4 py-2.5 text-right font-medium">Điểm</th>
                  <th className="px-4 py-2.5 text-right font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {questions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-muted">
                      Chưa có câu hỏi nào.
                    </td>
                  </tr>
                ) : (
                  pageItems.map((q) => {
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
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {q.tags.map((t) => (
                              <span
                                key={t}
                                className="rounded-full bg-soft px-2 py-0.5 text-xs text-muted"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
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
                            <button
                              type="button"
                              onClick={() => setEditingId(q.id)}
                              className="font-semibold text-primary"
                            >
                              Sửa
                            </button>
                            <button
                              type="button"
                              onClick={() => duplicateQuestion(q.id)}
                              className="font-semibold text-muted"
                            >
                              Nhân bản
                            </button>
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
          {questions.length > PAGE_SIZE && (
            <div className="mt-4 flex items-center justify-between text-sm">
              <span className="text-muted">
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, questions.length)} /{" "}
                {questions.length} câu hỏi
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 font-semibold text-text disabled:opacity-40"
                >
                  ← Trước
                </button>
                <span className="text-muted">
                  Trang {page + 1}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages - 1}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 font-semibold text-text disabled:opacity-40"
                >
                  Sau →
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {previewing && (
        <PreviewModal question={previewing} onClose={() => setPreviewing(null)} />
      )}

      {editingId !== null && accessToken && (
        <EditModal
          questionId={editingId}
          token={accessToken}
          categories={categories}
          onCategoriesChanged={refreshCategories}
          onSaved={() => {
            setEditingId(null);
            refresh();
          }}
          onClose={() => setEditingId(null)}
        />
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

