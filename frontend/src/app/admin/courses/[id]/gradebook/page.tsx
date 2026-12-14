"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Download, FileText, History, Layers, Search, Trash2, UserCheck, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ApiError, authApi, courseMembersApi, reportApi } from "@/lib/api";
import { downloadCsvTable } from "@/lib/csvDownload";
import type { CourseGradebook, CourseMember, SectionGradebook } from "@/lib/types";
import { useAuthStore } from "@/store/auth";
import { useConfirm } from "@/store/confirm";
import { useToast } from "@/store/toast";
import { CourseAttemptsPanel } from "./CourseAttemptsPanel";
import { CourseClassesPanel } from "./CourseClassesPanel";
import { CourseEnrolUserPanel } from "./CourseEnrolUserPanel";

type Tab = "enrolled" | "students" | "sections" | "quizzes" | "attempts";

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("vi-VN");
}

function fmtDay(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("vi-VN");
}

function pct(n: number | null): string {
  return n == null ? "—" : `${n}%`;
}

/** Tên tệp an toàn: bỏ dấu tiếng Việt, chỉ giữ chữ-số-gạch ngang. */
function slug(s: string): string {
  const out = s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return out || "khoa-hoc";
}

const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: "enrolled", label: "Học viên đăng ký", icon: Users },
  { id: "students", label: "Điểm theo học viên", icon: UserCheck },
  { id: "sections", label: "Điểm theo section", icon: Layers },
  { id: "quizzes", label: "Điểm theo đề thi", icon: FileText },
  { id: "attempts", label: "Tất cả lượt làm", icon: History },
];

/** Ngày/giờ gọn: "14/12/2026 09:05". */
function fmtShort(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminCourseGradebookPage() {
  const params = useParams<{ id: string }>();
  const courseId = Number(params.id);
  const router = useRouter();
  const { accessToken, hydrated, loadMe } = useAuthStore();
  const [ready, setReady] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const token = accessToken ?? "";

  const [data, setData] = useState<CourseGradebook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("enrolled");
  // Bấm số lượt trong 1 ô điểm (bảng theo section) → mở tab "Tất cả lượt làm" lọc sẵn học viên × đề đó.
  const [attemptsFocus, setAttemptsFocus] = useState<{ userId: string; quizId: number; key: number } | null>(null);
  const [quizSearch, setQuizSearch] = useState("");
  const [enrolledSearch, setEnrolledSearch] = useState("");
  // Vai trò TRONG khóa của từng người (Học viên/Giáo viên) — tải riêng, ghép theo userId vào bảng.
  const [members, setMembers] = useState<Map<string, CourseMember>>(new Map());
  const [busyMember, setBusyMember] = useState<string | null>(null);
  // Chọn nhiều dòng để đổi vai trò / xóa khỏi khóa hàng loạt; lọc theo lớp.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [classFilter, setClassFilter] = useState("");
  const [bulkRole, setBulkRole] = useState<"student" | "teacher">("student");
  const [bulkBusy, setBulkBusy] = useState(false);
  const caps = useAuthStore((s) => s.systemCapabilities);
  const canRemove = caps.includes("enrollment:manage");
  const canAssignRole = caps.includes("role:assign");
  const confirm = useConfirm();
  const toast = useToast();

  useEffect(() => {
    if (!hydrated) return;
    if (!accessToken) {
      router.replace("/login");
      return;
    }
    loadMe()
      .then(async () => {
        if (useAuthStore.getState().systemCapabilities.includes("report:viewlive")) {
          setAllowed(true);
          return;
        }
        // Chưa có quyền hệ thống — kiểm thêm quyền lẻ gán RIÊNG cho đúng khóa
        // này (giáo viên có thể chỉ được cấp report:viewlive ở 1 khóa cụ thể,
        // không có role hệ thống nào — xem authApi.myCourseCapabilities, cùng
        // cách trang chi tiết khóa học kiểm tra course:manage).
        try {
          const courseCaps = await authApi.myCourseCapabilities(token, courseId);
          setAllowed(courseCaps.includes("report:viewlive"));
        } catch {
          setAllowed(false);
        }
      })
      .finally(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, accessToken]);

  function loadGradebook() {
    reportApi
      .courseGradebook(token, courseId)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Không tải được sổ điểm"));
    courseMembersApi
      .list(token, courseId)
      .then((list) => setMembers(new Map(list.map((m) => [m.userId, m]))))
      .catch(() => setMembers(new Map()));
  }

  async function changeRole(userId: string, name: string, role: "student" | "teacher") {
    setBusyMember(userId);
    try {
      const m = await courseMembersApi.setRole(token, courseId, userId, role);
      setMembers((prev) => new Map(prev).set(userId, { ...m, classNames: prev.get(userId)?.classNames ?? [] }));
      toast.success(`${name}: vai trò trong khóa là ${role === "teacher" ? "Giáo viên" : "Học viên"}.`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không đổi được vai trò");
    } finally {
      setBusyMember(null);
    }
  }

  async function removeMember(userId: string, name: string) {
    if (
      !(await confirm(
        `Xóa ${name} khỏi khóa này? Tài khoản sẽ mất quyền vào học khóa và mất vai trò trong khóa. ` +
          "Tài khoản và các bài đã làm vẫn được giữ; ghi danh lại thì xem lại được điểm cũ.",
      ))
    )
      return;
    setBusyMember(userId);
    try {
      await courseMembersApi.remove(token, courseId, userId);
      toast.success(`Đã xóa ${name} khỏi khóa.`);
      loadGradebook();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không xóa được ghi danh");
    } finally {
      setBusyMember(null);
    }
  }

  async function bulkChangeRole() {
    const ids = [...selected];
    const label = bulkRole === "teacher" ? "Giáo viên" : "Học viên";
    if (
      !(await confirm(`Đặt vai trò trong khóa là ${label} cho ${ids.length} tài khoản đã chọn?`, {
        title: "Đổi vai trò trong khóa",
        confirmLabel: "Đổi vai trò",
        danger: false,
      }))
    )
      return;
    setBulkBusy(true);
    try {
      const r = await courseMembersApi.setRoleBulk(token, courseId, ids, bulkRole);
      toast.success(
        `Đã đặt ${r.done} tài khoản là ${label}.` + (r.skipped ? ` Bỏ qua ${r.skipped} (không còn trong khóa).` : ""),
      );
      setSelected(new Set());
      loadGradebook();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không đổi được vai trò");
    } finally {
      setBulkBusy(false);
    }
  }

  async function bulkRemove() {
    const ids = [...selected];
    if (
      !(await confirm(
        `Xóa ${ids.length} tài khoản đã chọn khỏi khóa này? Họ sẽ mất quyền vào học khóa và mất vai trò trong khóa. ` +
          "Tài khoản và các bài đã làm vẫn được giữ.",
      ))
    )
      return;
    setBulkBusy(true);
    try {
      const r = await courseMembersApi.removeBulk(token, courseId, ids);
      toast.success(`Đã xóa ${r.done} tài khoản khỏi khóa.` + (r.skipped ? ` Bỏ qua ${r.skipped}.` : ""));
      setSelected(new Set());
      loadGradebook();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không xóa được ghi danh");
    } finally {
      setBulkBusy(false);
    }
  }

  useEffect(() => {
    if (!allowed) return;
    loadGradebook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, courseId]);

  if (!hydrated || !ready) {
    return <div className="grid min-h-screen place-items-center text-muted">Đang tải…</div>;
  }
  if (!allowed) {
    return (
      <div className="grid min-h-screen place-items-center px-6 text-center">
        <div>
          <p className="text-lg font-semibold">Không có quyền truy cập</p>
          <p className="mt-1 text-sm text-muted">
            Trang này cần quyền <code>report:viewlive</code>.
          </p>
          <Link href="/dashboard" className="mt-4 inline-block text-accent">
            ← Về bảng điều khiển
          </Link>
        </div>
      </div>
    );
  }

  const filteredQuizzes = data
    ? data.quizzes.filter((q) =>
        `${q.quizTitle} ${q.sectionTitle ?? ""}`.toLowerCase().includes(quizSearch.trim().toLowerCase()),
      )
    : [];

  const classesOf = (userId: string) => members.get(userId)?.classNames ?? [];
  const allClassNames = [...new Set([...members.values()].flatMap((m) => m.classNames ?? []))].sort((a, b) =>
    a.localeCompare(b, "vi"),
  );
  const filteredEnrolled = data
    ? data.students.filter(
        (s) =>
          `${s.userName} ${s.username} ${s.email ?? ""}`
            .toLowerCase()
            .includes(enrolledSearch.trim().toLowerCase()) &&
          (classFilter === "" ||
            (classFilter === "__none__" ? classesOf(s.userId).length === 0 : classesOf(s.userId).includes(classFilter))),
      )
    : [];
  const canBulk = canRemove || canAssignRole;
  const enrolledColSpan = 7 + (canRemove ? 1 : 0) + (canBulk ? 1 : 0);
  const allFilteredSelected = filteredEnrolled.length > 0 && filteredEnrolled.every((s) => selected.has(s.userId));
  function toggleAllFiltered() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) filteredEnrolled.forEach((s) => next.delete(s.userId));
      else filteredEnrolled.forEach((s) => next.add(s.userId));
      return next;
    });
  }
  function toggleOne(userId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  function exportEnrolled() {
    if (!data) return;
    downloadCsvTable(
      `hoc-vien-${slug(data.courseTitle)}.csv`,
      ["Họ tên", "Tên đăng nhập", "Email", "Lớp", "Ngày ghi danh", "Số đề đã làm", "Tổng số đề", "Hoạt động gần nhất", "Vai trò trong khóa"],
      filteredEnrolled.map((s) => [
        s.userName,
        s.username,
        s.email,
        classesOf(s.userId).join(", "),
        fmtDay(s.enrolledAt),
        s.quizzesAttempted,
        s.totalQuizzes,
        fmtDate(s.lastActivity),
        members.get(s.userId)?.courseRole === "teacher" ? "Giáo viên" : "Học viên",
      ]),
    );
  }

  return (
    <div className="min-h-screen bg-bg">
      <PageHeader
        title="Học viên & điểm số"
        backHref={`/admin/courses/${courseId}`}
        backLabel="Chi tiết khóa học"
        maxWidthClass="max-w-6xl"
      />

      <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {error && <p className="text-sm text-red">{error}</p>}
        {!data && !error ? (
          <p className="text-sm text-muted">Đang tải…</p>
        ) : data ? (
          <>
            <div>
              <h1 className="text-2xl font-bold">{data.courseTitle}</h1>
              <p className="text-sm text-muted">Danh sách học viên đăng ký và điểm số toàn khóa học</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-surface p-5">
                <p className="text-sm text-muted">Học viên ghi danh</p>
                <p className="mt-1 text-3xl font-bold" style={{ fontFamily: "var(--font-serif)" }}>
                  {data.enrolledCount}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-5">
                <p className="text-sm text-muted">Tổng số đề</p>
                <p className="mt-1 text-3xl font-bold" style={{ fontFamily: "var(--font-serif)" }}>
                  {data.totalQuizzes}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-primary-fill p-5 text-white">
                <p className="text-sm text-white/70">Tỷ lệ hoàn thành TB</p>
                <p className="mt-1 text-3xl font-bold" style={{ fontFamily: "var(--font-serif)" }}>
                  {pct(data.avgCompletionPercent)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-5">
                <p className="text-sm text-muted">Điểm TB chung</p>
                <p className="mt-1 text-3xl font-bold text-accent" style={{ fontFamily: "var(--font-serif)" }}>
                  {pct(data.avgScorePercent)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1 rounded-lg border border-border bg-surface p-1 sm:inline-flex">
              {TABS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    if (id === "attempts") setAttemptsFocus(null);
                  }}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
                    tab === id ? "bg-primary-fill text-white" : "text-muted hover:text-text"
                  }`}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>

            {tab === "enrolled" && (
              <div className="space-y-3">
                <CourseClassesPanel token={token} courseId={courseId} onChanged={loadGradebook} />
                <CourseEnrolUserPanel
                  token={token}
                  courseId={courseId}
                  enrolledIds={new Set(data.students.map((s) => s.userId))}
                  onChanged={loadGradebook}
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <div className="relative w-full max-w-sm">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
                      <input
                        value={enrolledSearch}
                        onChange={(e) => setEnrolledSearch(e.target.value)}
                        placeholder="Tìm theo tên, tên đăng nhập hoặc email…"
                        className="input w-full pl-9 text-sm"
                      />
                    </div>
                    <select
                      data-testid="course-enrolled-class-filter"
                      value={classFilter}
                      onChange={(e) => setClassFilter(e.target.value)}
                      className="input w-auto text-sm"
                      aria-label="Lọc theo lớp"
                    >
                      <option value="">Tất cả lớp</option>
                      {allClassNames.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="__none__">Chưa thuộc lớp nào</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-muted">
                      {enrolledSearch.trim() || classFilter
                        ? `${filteredEnrolled.length}/${data.students.length} học viên`
                        : `${data.students.length} học viên đăng ký`}
                    </span>
                    <button
                      type="button"
                      onClick={exportEnrolled}
                      disabled={filteredEnrolled.length === 0}
                      className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-accent hover:bg-soft disabled:opacity-50"
                    >
                      <Download className="h-4 w-4" /> Xuất CSV
                    </button>
                  </div>
                </div>
                {canBulk && selected.size > 0 && (
                  <div
                    data-testid="course-enrolled-bulk-bar"
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-primary bg-primary-soft px-4 py-2.5 text-sm"
                  >
                    <span className="font-semibold">Đã chọn {selected.size} tài khoản</span>
                    {canAssignRole && (
                      <span className="flex items-center gap-2">
                        <select
                          value={bulkRole}
                          onChange={(e) => setBulkRole(e.target.value as "student" | "teacher")}
                          className="input w-auto min-w-[7.5rem] py-1 text-sm"
                          aria-label="Vai trò trong khóa cho các tài khoản đã chọn"
                        >
                          <option value="student">Học viên</option>
                          <option value="teacher">Giáo viên</option>
                        </select>
                        <button
                          type="button"
                          data-testid="course-bulk-set-role"
                          onClick={bulkChangeRole}
                          disabled={bulkBusy}
                          className="whitespace-nowrap rounded-lg bg-primary-fill px-3 py-1.5 font-semibold text-white disabled:opacity-50"
                        >
                          Đổi vai trò
                        </button>
                      </span>
                    )}
                    {canRemove && (
                      <button
                        type="button"
                        data-testid="course-bulk-remove"
                        onClick={bulkRemove}
                        disabled={bulkBusy}
                        className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-border bg-surface px-3 py-1.5 font-semibold text-red hover:bg-soft disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Xóa khỏi khóa
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelected(new Set())}
                      className="btn-edit-muted ml-auto whitespace-nowrap"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                )}
                <div
                  data-testid="course-enrolled-students-table"
                  className="overflow-x-auto rounded-lg border border-border bg-surface"
                >
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-bg text-left text-xs uppercase tracking-wide text-muted">
                        {canBulk && (
                          <th className="w-10 px-4 py-3">
                            <input
                              type="checkbox"
                              data-testid="course-select-all"
                              checked={allFilteredSelected}
                              onChange={toggleAllFiltered}
                              disabled={filteredEnrolled.length === 0}
                              aria-label="Chọn tất cả học viên đang hiển thị"
                              className="h-4 w-4"
                            />
                          </th>
                        )}
                        <th className="px-4 py-3 font-semibold">Học viên</th>
                        <th className="px-4 py-3 font-semibold">Email</th>
                        <th className="px-4 py-3 font-semibold">Lớp</th>
                        <th className="px-4 py-3 font-semibold">Ngày ghi danh</th>
                        <th className="px-4 py-3 font-semibold">Đã làm / Tổng đề</th>
                        <th className="px-4 py-3 font-semibold">Hoạt động gần nhất</th>
                        <th className="px-4 py-3 font-semibold">Vai trò trong khóa</th>
                        {canRemove && <th className="px-4 py-3 font-semibold">Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEnrolled.length === 0 ? (
                        <tr>
                          <td colSpan={enrolledColSpan} className="px-4 py-6 text-center text-muted">
                            {data.students.length === 0 ? (
                              <>
                                Chưa có học viên ghi danh khóa này. Ghi danh học viên tại{" "}
                                <Link href="/admin/students" className="font-semibold text-accent hover:underline">
                                  trang Quản lý học viên
                                </Link>
                                .
                              </>
                            ) : (
                              "Không tìm thấy học viên phù hợp."
                            )}
                          </td>
                        </tr>
                      ) : (
                        filteredEnrolled.map((s) => (
                          <tr
                            key={s.userId}
                            className={`border-b border-border last:border-0 hover:bg-soft ${
                              selected.has(s.userId) ? "bg-primary-soft" : ""
                            }`}
                          >
                            {canBulk && (
                              <td className="px-4 py-3">
                                <input
                                  type="checkbox"
                                  data-testid={`course-select-${s.username}`}
                                  checked={selected.has(s.userId)}
                                  onChange={() => toggleOne(s.userId)}
                                  aria-label={`Chọn ${s.userName}`}
                                  className="h-4 w-4"
                                />
                              </td>
                            )}
                            <td className="px-4 py-3">
                              <Link
                                href={`/admin/students/${s.username}`}
                                className="font-semibold text-accent hover:underline"
                              >
                                {s.userName}
                              </Link>
                              <p className="text-xs text-muted">@{s.username}</p>
                            </td>
                            <td className="px-4 py-3 text-muted">{s.email ?? "—"}</td>
                            <td data-testid={`course-classes-${s.username}`} className="px-4 py-3">
                              {classesOf(s.userId).length === 0 ? (
                                <span className="text-faint">—</span>
                              ) : (
                                <span className="flex flex-wrap gap-1">
                                  {classesOf(s.userId).map((c) => (
                                    <span
                                      key={c}
                                      className="whitespace-nowrap rounded-full bg-soft px-2 py-0.5 text-xs font-semibold"
                                    >
                                      {c}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-muted">{fmtDay(s.enrolledAt)}</td>
                            <td className="px-4 py-3 font-mono">
                              {s.quizzesAttempted}/{s.totalQuizzes}
                            </td>
                            <td className="px-4 py-3 text-muted">{fmtDate(s.lastActivity)}</td>
                            <td className="px-4 py-3">
                              {canAssignRole ? (
                                <select
                                  data-testid={`course-role-${s.username}`}
                                  value={members.get(s.userId)?.courseRole ?? "student"}
                                  disabled={busyMember === s.userId || !members.has(s.userId)}
                                  onChange={(e) =>
                                    changeRole(s.userId, s.userName, e.target.value as "student" | "teacher")
                                  }
                                  className="input w-auto min-w-[7.5rem] py-1 text-sm"
                                  aria-label={`Vai trò của ${s.userName} trong khóa`}
                                >
                                  <option value="student">Học viên</option>
                                  <option value="teacher">Giáo viên</option>
                                </select>
                              ) : (
                                <span className="text-muted">
                                  {members.get(s.userId)?.courseRole === "teacher" ? "Giáo viên" : "Học viên"}
                                </span>
                              )}
                            </td>
                            {canRemove && (
                              <td className="px-4 py-3">
                                <button
                                  type="button"
                                  data-testid={`course-remove-${s.username}`}
                                  onClick={() => removeMember(s.userId, s.userName)}
                                  disabled={busyMember === s.userId}
                                  className="btn-edit-danger flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Trash2 className="h-3.5 w-3.5" /> Xóa khỏi khóa
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === "students" && (
              <div
                data-testid="course-gradebook-students-table"
                className="overflow-x-auto rounded-lg border border-border bg-surface"
              >
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-bg text-left text-xs uppercase tracking-wide text-muted">
                      <th className="px-4 py-3 font-semibold">Học viên</th>
                      <th className="px-4 py-3 font-semibold">Đã làm / Tổng đề</th>
                      <th className="px-4 py-3 font-semibold">Điểm TB</th>
                      <th className="px-4 py-3 font-semibold">Band cao nhất</th>
                      <th className="px-4 py-3 font-semibold">Hoạt động gần nhất</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.students.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-muted">
                          Chưa có học viên ghi danh.
                        </td>
                      </tr>
                    ) : (
                      data.students.map((s) => (
                        <tr key={s.userId} className="border-b border-border last:border-0 hover:bg-soft">
                          <td className="px-4 py-3">
                            <Link
                              href={`/admin/students/${s.username}`}
                              className="font-semibold text-accent hover:underline"
                            >
                              {s.userName}
                            </Link>
                            <p className="text-xs text-muted">@{s.username}</p>
                          </td>
                          <td className="px-4 py-3 font-mono">
                            {s.quizzesAttempted}/{s.totalQuizzes}
                          </td>
                          <td className="px-4 py-3 font-mono">{pct(s.avgPercent)}</td>
                          <td className="px-4 py-3 font-mono">{s.bestBand ?? "—"}</td>
                          <td className="px-4 py-3 text-muted">{fmtDate(s.lastActivity)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === "sections" && (
              <SectionScores
                token={token}
                courseId={courseId}
                sections={data.sections ?? []}
                onOpenAttempts={(userId, quizId) => {
                  setAttemptsFocus({ userId, quizId, key: Date.now() });
                  setTab("attempts");
                }}
              />
            )}

            {tab === "attempts" && (
              <CourseAttemptsPanel
                key={attemptsFocus?.key ?? 0}
                token={token}
                courseId={courseId}
                members={members}
                initialUserId={attemptsFocus?.userId}
                initialQuizId={attemptsFocus?.quizId}
              />
            )}

            {tab === "quizzes" && (
              <div className="space-y-3">
                <div className="relative max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
                  <input
                    value={quizSearch}
                    onChange={(e) => setQuizSearch(e.target.value)}
                    placeholder="Tìm đề thi…"
                    className="input w-full pl-9 text-sm"
                  />
                </div>
                <div
                  data-testid="course-gradebook-quizzes-table"
                  className="overflow-x-auto rounded-lg border border-border bg-surface"
                >
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-bg text-left text-xs uppercase tracking-wide text-muted">
                        <th className="px-4 py-3 font-semibold">Đề thi</th>
                        <th className="px-4 py-3 font-semibold">Section</th>
                        <th className="px-4 py-3 font-semibold">Học viên đã làm</th>
                        <th className="px-4 py-3 font-semibold">Đã chấm</th>
                        <th className="px-4 py-3 font-semibold">Điểm TB</th>
                        <th className="px-4 py-3 font-semibold">Tỷ lệ đạt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredQuizzes.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-6 text-center text-muted">
                            {data.quizzes.length === 0
                              ? "Khóa học chưa có đề thi."
                              : "Không tìm thấy đề thi phù hợp."}
                          </td>
                        </tr>
                      ) : (
                        filteredQuizzes.map((q) => (
                          <tr key={q.quizId} className="border-b border-border last:border-0 hover:bg-soft">
                            <td className="px-4 py-3">
                              <Link
                                href={`/admin/quizzes/${q.quizId}`}
                                className="font-semibold text-accent hover:underline"
                              >
                                {q.quizTitle}
                              </Link>
                            </td>
                            <td className="px-4 py-3 text-muted">{q.sectionTitle ?? "—"}</td>
                            <td className="px-4 py-3 font-mono">{q.distinctStudents}</td>
                            <td className="px-4 py-3 font-mono">{q.graded}</td>
                            <td className="px-4 py-3 font-mono">
                              {q.avgScore != null ? `${q.avgScore}/${q.maxScore ?? "—"}` : "—"}
                            </td>
                            <td className="px-4 py-3 font-mono">{pct(q.passRate)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Điểm theo section: danh sách section có đề thi, bấm vào 1 section để xem từng học viên × từng đề. */
function SectionScores({
  token,
  courseId,
  sections,
  onOpenAttempts,
}: {
  token: string;
  courseId: number;
  sections: CourseGradebook["sections"];
  /** Mở danh sách MỌI lượt làm của 1 học viên với 1 đề (tab "Tất cả lượt làm"). */
  onOpenAttempts: (userId: string, quizId: number) => void;
}) {
  const [sectionId, setSectionId] = useState<number | null>(null);
  // Chọn học viên để xuất CSV; không chọn ai thì xuất tất cả.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<SectionGradebook | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (sectionId == null) return;
    let cancelled = false;
    reportApi
      .sectionGradebook(token, courseId, sectionId)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(e instanceof ApiError ? e.message : "Không tải được điểm của section");
      });
    return () => {
      cancelled = true;
    };
  }, [token, courseId, sectionId]);

  function open(id: number) {
    setPicked(new Set());
    setDetail(null);
    setLoadError(null);
    setSectionId(id);
  }

  function back() {
    setSectionId(null);
    setDetail(null);
    setLoadError(null);
  }

  function exportMatrix() {
    if (!detail) return;
    const students = picked.size > 0 ? detail.students.filter((s) => picked.has(s.userId)) : detail.students;
    downloadCsvTable(
      `diem-${slug(detail.sectionTitle)}.csv`,
      [
        "Học viên",
        "Tên đăng nhập",
        ...detail.quizzes.flatMap((q) => [q.quizTitle, `${q.quizTitle} — bắt đầu`, `${q.quizTitle} — nộp bài`, `${q.quizTitle} — số lượt`]),
        "Điểm TB section (%)",
      ],
      students.map((s) => [
        s.userName,
        s.username,
        ...s.cells.flatMap((c) => {
          if (c.attempts === 0) return ["", "", "", ""];
          const score = !c.graded
            ? c.status === "IN_PROGRESS"
              ? "Đang làm"
              : "Chưa có điểm"
            : `${c.rawScore}/${c.maxScore ?? "?"}${c.percent != null ? ` (${c.percent}%)` : ""}`;
          return [score, fmtShort(c.startedAt), fmtShort(c.submittedAt), c.attempts];
        }),
        s.avgPercent,
      ]),
    );
  }

  function togglePicked(userId: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  if (sectionId == null) {
    return (
      <div
        data-testid="course-section-scores-list"
        className="overflow-x-auto rounded-lg border border-border bg-surface"
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-bg text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3 font-semibold">Section</th>
              <th className="px-4 py-3 font-semibold">Số đề</th>
              <th className="px-4 py-3 font-semibold">Học viên đã làm</th>
              <th className="px-4 py-3 font-semibold">Điểm TB</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {sections.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-muted">
                  Khóa học chưa có section nào có đề thi.
                </td>
              </tr>
            ) : (
              sections.map((s) => (
                <tr key={s.sectionId} className="border-b border-border last:border-0 hover:bg-soft">
                  <td className="px-4 py-3 font-semibold">{s.sectionTitle}</td>
                  <td className="px-4 py-3 font-mono">{s.quizCount}</td>
                  <td className="px-4 py-3 font-mono">{s.studentsAttempted}</td>
                  <td className="px-4 py-3 font-mono">{pct(s.avgPercent)}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => open(s.sectionId)}
                      className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-accent hover:bg-soft"
                    >
                      Xem điểm
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={back}
          className="btn-edit flex items-center gap-1.5"
        >
          <ArrowLeft className="h-4 w-4" /> Tất cả section
        </button>
        {detail && (
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">{detail.sectionTitle}</h2>
            <button
              type="button"
              onClick={exportMatrix}
              disabled={detail.students.length === 0}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-accent hover:bg-soft disabled:opacity-50"
            >
              <Download className="h-4 w-4" /> {picked.size > 0 ? `Xuất CSV (${picked.size} học viên đã chọn)` : "Xuất CSV (tất cả)"}
            </button>
          </div>
        )}
      </div>
      {detail && (
        <p className="text-xs text-muted">
          Ô điểm hiện lượt có điểm cao nhất kèm giờ bắt đầu / nộp bài. Bấm “n lượt” để xem và chấm MỌI lượt làm của học
          viên đó. Tick học viên để chỉ xuất những người đã chọn.
        </p>
      )}

      {loadError && <p className="text-sm text-red">{loadError}</p>}
      {!detail && !loadError && <p className="text-sm text-muted">Đang tải…</p>}

      {detail && (
        <div
          data-testid="section-scores-matrix"
          className="overflow-x-auto rounded-lg border border-border bg-surface"
        >
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-bg text-left text-xs uppercase tracking-wide text-muted">
                <th className="sticky left-0 bg-bg px-4 py-3 font-semibold">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={detail.students.length > 0 && picked.size === detail.students.length}
                      onChange={() =>
                        setPicked(picked.size === detail.students.length ? new Set() : new Set(detail.students.map((s) => s.userId)))
                      }
                      aria-label="Chọn tất cả học viên"
                    />
                    Học viên
                  </span>
                </th>
                {detail.quizzes.map((q) => (
                  <th key={q.quizId} className="px-4 py-3 font-semibold normal-case tracking-normal">
                    <Link href={`/admin/quizzes/${q.quizId}`} className="text-accent hover:underline">
                      {q.quizTitle}
                    </Link>
                    {q.maxScore != null && (
                      <p className="text-xs font-normal text-muted">Tối đa {q.maxScore}</p>
                    )}
                  </th>
                ))}
                <th className="px-4 py-3 font-semibold">TB section</th>
              </tr>
            </thead>
            <tbody>
              {detail.students.length === 0 ? (
                <tr>
                  <td colSpan={detail.quizzes.length + 2} className="px-4 py-6 text-center text-muted">
                    Chưa có học viên ghi danh khóa này.
                  </td>
                </tr>
              ) : (
                detail.students.map((s) => (
                  <tr key={s.userId} className="border-b border-border last:border-0 hover:bg-soft">
                    <td className="sticky left-0 bg-surface px-4 py-3">
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={picked.has(s.userId)}
                          onChange={() => togglePicked(s.userId)}
                          aria-label={`Chọn ${s.userName}`}
                        />
                        <div>
                          <Link
                            href={`/admin/students/${s.username}`}
                            className="font-semibold text-accent hover:underline"
                          >
                            {s.userName}
                          </Link>
                          <p className="text-xs text-muted">@{s.username}</p>
                        </div>
                      </div>
                    </td>
                    {s.cells.map((c) => (
                      <td key={c.quizId} data-testid={`section-cell-${s.userId}-${c.quizId}`} className="px-4 py-3 align-top font-mono">
                        {c.attempts === 0 ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <>
                            {!c.graded ? (
                              <span className="text-xs italic text-muted">
                                {c.status === "IN_PROGRESS" ? "Đang làm" : "Chưa có điểm"}
                              </span>
                            ) : (
                              <>
                                <span className="font-semibold">
                                  {c.rawScore}/{c.maxScore ?? "?"}
                                </span>
                                {c.percent != null && <p className="text-xs text-muted">{c.percent}%</p>}
                                {c.bandScore != null && <p className="text-xs text-muted">Band {c.bandScore}</p>}
                              </>
                            )}
                            <p className="mt-1 whitespace-nowrap font-sans text-[11px] text-muted">
                              BĐ {fmtShort(c.startedAt)}
                            </p>
                            <p className="whitespace-nowrap font-sans text-[11px] text-muted">
                              Nộp {c.submittedAt ? fmtShort(c.submittedAt) : "—"}
                            </p>
                            <button
                              type="button"
                              onClick={() => onOpenAttempts(s.userId, c.quizId)}
                              className="mt-0.5 font-sans text-[11px] font-semibold text-accent hover:underline"
                            >
                              {c.attempts} lượt →
                            </button>
                          </>
                        )}
                      </td>
                    ))}
                    <td className="px-4 py-3 font-mono font-semibold">{pct(s.avgPercent)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
