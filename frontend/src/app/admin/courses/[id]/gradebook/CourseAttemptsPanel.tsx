"use client";

import Link from "next/link";
import { Download, FileText, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AttemptDetailModal } from "@/components/GradebookTable";
import { ApiError, gradingAdminApi, reportApi } from "@/lib/api";
import { downloadCsvTable } from "@/lib/csvDownload";
import { TYPE_META } from "@/lib/questionTypes";
import type { CourseAttemptRow, CourseMember } from "@/lib/types";
import { useToast } from "@/store/toast";

const PAGE_SIZE = 100;
/** Backend nhận tối đa 300 lượt mỗi lần lấy đề + bài làm — xuất nhiều hơn thì chia lượt. */
const BULK_CHUNK = 300;

type SortKey = "submitted_desc" | "submitted_asc" | "name" | "class" | "quiz";
type StatusFilter = "" | "submitted" | "needsGrading" | "inProgress" | "teacherEdited";

const SORTS: { id: SortKey; label: string }[] = [
  { id: "submitted_desc", label: "Thời gian nộp — mới nhất trước" },
  { id: "submitted_asc", label: "Thời gian nộp — cũ nhất trước" },
  { id: "name", label: "Tên học viên (A → Z)" },
  { id: "class", label: "Lớp (A → Z)" },
  { id: "quiz", label: "Đề thi (A → Z)" },
];

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtDuration(start: string | null, end: string | null): string {
  if (!start || !end) return "—";
  const secs = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function htmlToText(html: string | null): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  doc.querySelectorAll("p, div, li, tr, h1, h2, h3, h4").forEach((el) => el.append("\n"));
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Bỏ dấu + chữ thường để tìm/sắp xếp tên tiếng Việt. */
function fold(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

function statusOf(r: CourseAttemptRow): { label: string; cls: string } {
  if (r.status === "IN_PROGRESS") return { label: "Đang làm", cls: "bg-primary-soft text-primary" };
  if (r.needsGrading) return { label: "Chờ chấm", cls: "bg-accent-soft text-accent" };
  return { label: "Đã chấm", cls: "bg-green-soft text-green" };
}

/**
 * Tab "Tất cả lượt làm" của sổ điểm khóa: MỌI lượt làm bài của mọi tài khoản (vd A làm mock_1 2 lần thì có 2
 * dòng), sắp xếp theo tên / lớp / thời gian nộp, lọc theo section / đề / lớp / trạng thái, bấm "Xem / chấm"
 * để mở bài làm (chấm Writing, sửa điểm + nhận xét có nhật ký), và chọn từng bài để xuất CSV — bảng điểm hoặc
 * kèm đề + bài làm từng câu.
 */
export function CourseAttemptsPanel({
  token,
  courseId,
  members,
  initialUserId,
  initialQuizId,
}: {
  token: string;
  courseId: number;
  members: Map<string, CourseMember>;
  /** Mở từ ô điểm của bảng theo section: lọc sẵn đúng học viên × đề đó. */
  initialUserId?: string | null;
  initialQuizId?: number | null;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<CourseAttemptRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [quizFilter, setQuizFilter] = useState(initialQuizId ? String(initialQuizId) : "");
  const [userFilter, setUserFilter] = useState(initialUserId ?? "");
  const [classFilter, setClassFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");
  const [sort, setSort] = useState<SortKey>("submitted_desc");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [openAttempt, setOpenAttempt] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  function load() {
    reportApi
      .courseAttempts(token, courseId)
      .then((r) => {
        setRows(r);
        setError(null);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Không tải được danh sách bài làm"));
  }

  useEffect(load, [token, courseId]);

  const classesOf = (userId: string) => members.get(userId)?.classNames ?? [];

  const sections = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of rows ?? []) if (r.sectionId != null) m.set(r.sectionId, r.sectionTitle ?? `Section ${r.sectionId}`);
    return [...m.entries()];
  }, [rows]);
  const quizzes = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of rows ?? []) {
      if (sectionFilter && String(r.sectionId) !== sectionFilter) continue;
      m.set(r.quizId, r.quizTitle);
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "vi"));
  }, [rows, sectionFilter]);
  const classNames = useMemo(
    () => [...new Set([...members.values()].flatMap((m) => m.classNames))].sort((a, b) => a.localeCompare(b, "vi")),
    [members],
  );

  const filtered = useMemo(() => {
    const q = fold(search.trim());
    const list = (rows ?? []).filter((r) => {
      if (q && !fold(r.userName).includes(q) && !fold(r.username).includes(q) && !fold(r.quizTitle).includes(q))
        return false;
      if (sectionFilter && String(r.sectionId) !== sectionFilter) return false;
      if (quizFilter && String(r.quizId) !== quizFilter) return false;
      if (userFilter && r.userId !== userFilter) return false;
      if (classFilter && !(members.get(r.userId)?.classNames ?? []).includes(classFilter)) return false;
      if (statusFilter === "submitted" && r.status === "IN_PROGRESS") return false;
      if (statusFilter === "inProgress" && r.status !== "IN_PROGRESS") return false;
      if (statusFilter === "needsGrading" && !r.needsGrading) return false;
      if (statusFilter === "teacherEdited" && !r.teacherEdited) return false;
      return true;
    });
    const time = (r: CourseAttemptRow) => new Date(r.submittedAt ?? r.startedAt ?? 0).getTime();
    const cls = (r: CourseAttemptRow) => (members.get(r.userId)?.classNames ?? []).join(", ");
    const byName = (a: CourseAttemptRow, b: CourseAttemptRow) =>
      (a.userName ?? "").localeCompare(b.userName ?? "", "vi") || time(b) - time(a);
    return list.sort((a, b) => {
      switch (sort) {
        case "submitted_asc":
          return time(a) - time(b);
        case "name":
          return byName(a, b);
        case "class": {
          const ca = cls(a);
          const cb = cls(b);
          // Chưa vào lớp nào xếp cuối.
          if (!ca !== !cb) return ca ? -1 : 1;
          return ca.localeCompare(cb, "vi") || byName(a, b);
        }
        case "quiz":
          return a.quizTitle.localeCompare(b.quizTitle, "vi") || byName(a, b);
        default:
          return time(b) - time(a);
      }
    });
  }, [rows, search, sectionFilter, quizFilter, userFilter, classFilter, statusFilter, sort, members]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const allFilteredSelected = filtered.length > 0 && filtered.every((r) => selected.has(r.attemptId));

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) filtered.forEach((r) => next.delete(r.attemptId));
      else filtered.forEach((r) => next.add(r.attemptId));
      return next;
    });
  }

  function toggleOne(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Bài sẽ xuất: các bài đã tick (theo thứ tự đang sắp xếp); chưa tick bài nào thì xuất mọi bài đang lọc. */
  const exportRows = selected.size > 0 ? filtered.filter((r) => selected.has(r.attemptId)) : filtered;
  // Bài đã tick nhưng đang bị bộ lọc ẩn đi vẫn được xuất — đếm riêng để nút ghi đúng số.
  const hiddenSelected = selected.size > 0 ? (rows ?? []).filter((r) => selected.has(r.attemptId) && !filtered.includes(r)) : [];
  const toExport = [...exportRows, ...hiddenSelected];

  function exportSummary() {
    downloadCsvTable(
      `bai-lam-khoa-${courseId}.csv`,
      [
        "Học viên",
        "Tên đăng nhập",
        "Lớp",
        "Section",
        "Đề thi",
        "Lượt",
        "Bắt đầu",
        "Nộp bài",
        "Thời gian làm",
        "Điểm",
        "Điểm tối đa",
        "%",
        "Band",
        "Trạng thái",
        "GV đã chấm/sửa",
      ],
      toExport.map((r) => [
        r.userName,
        r.username,
        classesOf(r.userId).join(", "),
        r.sectionTitle,
        r.quizTitle,
        r.attemptNumber,
        fmtDateTime(r.startedAt),
        fmtDateTime(r.submittedAt),
        fmtDuration(r.startedAt, r.submittedAt),
        r.rawScore,
        r.maxScore,
        r.rawScore != null && r.maxScore ? Math.round((r.rawScore / r.maxScore) * 10000) / 100 : "",
        r.bandScore,
        statusOf(r).label,
        r.teacherEdited ? "Có" : "",
      ]),
    );
  }

  async function exportDetails() {
    setExporting(true);
    try {
      const byId = new Map<number, Awaited<ReturnType<typeof gradingAdminApi.answersBulk>>[number]>();
      const ids = toExport.map((r) => r.attemptId);
      for (let i = 0; i < ids.length; i += BULK_CHUNK) {
        const part = await gradingAdminApi.answersBulk(token, ids.slice(i, i + BULK_CHUNK));
        part.forEach((p) => byId.set(p.attemptId, p));
      }
      const out: (string | number | null)[][] = [];
      for (const r of toExport) {
        const answers = byId.get(r.attemptId)?.answers ?? [];
        answers.forEach((a, idx) => {
          out.push([
            r.userName,
            r.username,
            classesOf(r.userId).join(", "),
            r.sectionTitle,
            r.quizTitle,
            r.attemptNumber,
            fmtDateTime(r.startedAt),
            fmtDateTime(r.submittedAt),
            r.rawScore != null ? `${r.rawScore}/${r.maxScore ?? "?"}` : "",
            idx + 1,
            (a.type && TYPE_META[a.type]?.label) || a.type,
            htmlToText(a.stem),
            a.answered && a.studentAnswerText?.trim() ? a.studentAnswerText : "(để trống)",
            a.correctAnswerText ?? "",
            a.awardedMark,
            a.mark,
            a.feedback ?? "",
          ]);
        });
      }
      downloadCsvTable(
        `bai-lam-chi-tiet-khoa-${courseId}.csv`,
        [
          "Học viên",
          "Tên đăng nhập",
          "Lớp",
          "Section",
          "Đề thi",
          "Lượt",
          "Bắt đầu",
          "Nộp bài",
          "Điểm cả bài",
          "Câu",
          "Dạng câu",
          "Đề bài",
          "Bài làm của học viên",
          "Đáp án đúng",
          "Điểm câu",
          "Điểm tối đa câu",
          "Nhận xét của GV",
        ],
        out,
      );
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không xuất được bài làm");
    } finally {
      setExporting(false);
    }
  }

  const open = rows?.find((r) => r.attemptId === openAttempt) ?? null;

  if (error) return <p className="text-sm text-red">{error}</p>;
  if (!rows) return <p className="text-sm text-muted">Đang tải…</p>;

  return (
    <div data-testid="CourseAttemptsPanel" className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Tìm học viên / đề thi…"
            className="input w-full pl-9 text-sm"
            aria-label="Tìm học viên hoặc đề thi"
          />
        </div>
        <select
          value={sectionFilter}
          onChange={(e) => {
            setSectionFilter(e.target.value);
            setQuizFilter("");
            setPage(0);
          }}
          className="input text-sm"
          aria-label="Lọc theo section"
        >
          <option value="">Mọi section</option>
          {sections.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
        <select
          value={quizFilter}
          onChange={(e) => {
            setQuizFilter(e.target.value);
            setPage(0);
          }}
          className="input max-w-[14rem] text-sm"
          aria-label="Lọc theo đề thi"
        >
          <option value="">Mọi đề thi</option>
          {quizzes.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
        {classNames.length > 0 && (
          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(0);
            }}
            className="input text-sm"
            aria-label="Lọc theo lớp"
          >
            <option value="">Mọi lớp</option>
            {classNames.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as StatusFilter);
            setPage(0);
          }}
          className="input text-sm"
          aria-label="Lọc theo trạng thái"
        >
          <option value="">Mọi trạng thái</option>
          <option value="submitted">Đã nộp</option>
          <option value="needsGrading">Chờ chấm (Writing)</option>
          <option value="inProgress">Đang làm</option>
          <option value="teacherEdited">GV đã chấm/sửa</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          className="input text-sm"
          aria-label="Sắp xếp"
          data-testid="course-attempts-sort"
        >
          {SORTS.map((s) => (
            <option key={s.id} value={s.id}>
              Sắp xếp: {s.label}
            </option>
          ))}
        </select>
      </div>

      {userFilter && (
        <p className="text-sm">
          Đang xem các lượt của <b>{rows.find((r) => r.userId === userFilter)?.userName ?? "học viên"}</b>
          {quizFilter && (
            <>
              {" "}
              — đề <b>{rows.find((r) => String(r.quizId) === quizFilter)?.quizTitle}</b>
            </>
          )}
          .{" "}
          <button
            type="button"
            onClick={() => {
              setUserFilter("");
              setQuizFilter("");
            }}
            className="font-semibold text-accent hover:underline"
          >
            Xem tất cả
          </button>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-soft px-3 py-2 text-sm">
        <span>
          <b>{filtered.length}</b> lượt làm{filtered.length !== rows.length && ` (trên tổng ${rows.length})`}
          {selected.size > 0 && (
            <>
              {" "}
              · đã chọn <b>{selected.size}</b>{" "}
              <button type="button" onClick={() => setSelected(new Set())} className="text-accent hover:underline">
                bỏ chọn
              </button>
            </>
          )}
        </span>
        <span className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportSummary}
            disabled={toExport.length === 0}
            data-testid="course-attempts-export-summary"
            className="btn-edit flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="h-4 w-4" /> Xuất bảng điểm ({toExport.length})
          </button>
          <button
            type="button"
            onClick={exportDetails}
            disabled={toExport.length === 0 || exporting}
            data-testid="course-attempts-export-details"
            className="btn-edit flex items-center gap-1.5 disabled:opacity-50"
            title="Mỗi câu 1 dòng: đề bài, bài làm của học viên (cả bài Writing), đáp án đúng, điểm, nhận xét"
          >
            <FileText className="h-4 w-4" /> {exporting ? "Đang xuất…" : `Xuất kèm đề + bài làm (${toExport.length})`}
          </button>
        </span>
      </div>
      <p className="text-xs text-muted">
        Tick để chọn bài cần xuất; không tick bài nào thì xuất mọi bài đang lọc. Muốn xuất riêng bài Writing: lọc đề
        Writing rồi bấm “Xuất kèm đề + bài làm”.
      </p>

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-bg text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-3 py-3">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleAll}
                  aria-label="Chọn tất cả bài đang lọc"
                />
              </th>
              <th className="px-3 py-3 font-semibold">Học viên</th>
              <th className="px-3 py-3 font-semibold">Lớp</th>
              <th className="px-3 py-3 font-semibold">Đề thi</th>
              <th className="px-3 py-3 font-semibold">Lượt</th>
              <th className="px-3 py-3 font-semibold">Bắt đầu</th>
              <th className="px-3 py-3 font-semibold">Nộp bài</th>
              <th className="px-3 py-3 font-semibold">Thời gian</th>
              <th className="px-3 py-3 font-semibold">Điểm</th>
              <th className="px-3 py-3 font-semibold">Trạng thái</th>
              <th className="px-3 py-3" />
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-4 py-6 text-center text-muted">
                  {rows.length === 0 ? "Chưa có ai làm bài nào trong khóa này." : "Không có bài làm nào khớp bộ lọc."}
                </td>
              </tr>
            ) : (
              pageRows.map((r) => {
                const st = statusOf(r);
                return (
                  <tr
                    key={r.attemptId}
                    data-testid={`course-attempt-${r.attemptId}`}
                    className="border-b border-border last:border-0 hover:bg-soft"
                  >
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selected.has(r.attemptId)}
                        onChange={() => toggleOne(r.attemptId)}
                        aria-label={`Chọn bài của ${r.userName ?? r.username}`}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Link href={`/admin/students/${r.username}`} className="font-semibold text-accent hover:underline">
                        {r.userName ?? r.username}
                      </Link>
                      <p className="text-xs text-muted">@{r.username}</p>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted">{classesOf(r.userId).join(", ") || "—"}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{r.quizTitle}</p>
                      {r.sectionTitle && <p className="text-xs text-muted">{r.sectionTitle}</p>}
                    </td>
                    <td className="px-3 py-2 font-mono">{r.attemptNumber}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">{fmtDateTime(r.startedAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">{fmtDateTime(r.submittedAt)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{fmtDuration(r.startedAt, r.submittedAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono">
                      {r.rawScore != null ? `${r.rawScore}/${r.maxScore ?? "?"}` : "—"}
                      {r.bandScore != null && <p className="text-xs text-muted">Band {r.bandScore}</p>}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${st.cls}`}>
                        {st.label}
                      </span>
                      {r.teacherEdited && <p className="mt-0.5 text-[11px] text-muted">GV đã chấm/sửa</p>}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {r.status !== "IN_PROGRESS" && (
                        <button
                          type="button"
                          onClick={() => setOpenAttempt(r.attemptId)}
                          className="btn-edit whitespace-nowrap text-xs"
                          data-testid={`course-attempt-open-${r.attemptId}`}
                        >
                          {r.needsGrading ? "Chấm bài" : "Xem / sửa điểm"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {pageCount > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <button type="button" className="btn-muted" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
            ← Trước
          </button>
          <span>
            Trang {safePage + 1}/{pageCount}
          </span>
          <button
            type="button"
            className="btn-muted"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage(safePage + 1)}
          >
            Sau →
          </button>
        </div>
      )}

      {open && (
        <AttemptDetailModal
          attemptId={open.attemptId}
          token={token}
          studentName={open.userName ?? open.username ?? ""}
          quizTitle={open.quizTitle}
          attempt={{
            attemptId: open.attemptId,
            attemptNumber: open.attemptNumber,
            status: open.status,
            submittedAt: open.submittedAt,
            rawScore: open.rawScore,
            maxScore: open.maxScore,
            bandScore: open.bandScore,
            violations: open.violations,
          }}
          onClose={() => setOpenAttempt(null)}
          onGraded={load}
        />
      )}
    </div>
  );
}
