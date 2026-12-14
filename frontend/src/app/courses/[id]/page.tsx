"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Check, CheckCircle2, ChevronDown, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { NotEnrolledNotice } from "@/components/NotEnrolledNotice";
import {
  AccessLockNotice,
  QuizDoneBadge,
  QuizLastAttemptLine,
  quizAction,
  useMyQuizAttempts,
} from "@/components/QuizAttemptStatus";
import { SiteHeader } from "@/components/SiteHeader";
import { VocabPracticeList } from "@/components/VocabPracticeList";
import { ApiError, authApi, catalogApi, quizApi } from "@/lib/api";
import { audienceToGroupSlug } from "@/lib/audienceGroups";
import { formatPrice } from "@/lib/format";
import { stripInlineTextColors } from "@/lib/sanitizeHtml";
import type { CourseDetail, QuizSummary } from "@/lib/types";
import { useAuthStore } from "@/store/auth";
import { useToast } from "@/store/toast";

export default function CourseDetailPage() {
  const params = useParams<{ id: string }>();
  const courseId = Number(params.id);
  const router = useRouter();

  const { accessToken, hydrated, loadMe, hasCapability } = useAuthStore();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Học viên không tự ghi danh nữa (mọi khóa, kể cả Trẻ em/Tiểu học) — giáo viên
  // hoặc quản trị viên ghi danh cho họ. course.canAccessContent cho biết người
  // xem đã được ghi danh (hoặc phụ trách khóa) hay chỉ xem được giới thiệu.
  const [showAllSections, setShowAllSections] = useState(false);
  const [pendingScrollSectionId, setPendingScrollSectionId] = useState<number | null>(null);
  const [expandedSections, setExpandedSections] = useState<Set<number>>(new Set());
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [startingQuiz, setStartingQuiz] = useState<number | null>(null);
  const [quizError, setQuizError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (pendingScrollSectionId === null) return;
    const el = document.getElementById(`section-${pendingScrollSectionId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      queueMicrotask(() => setPendingScrollSectionId(null));
    }
  }, [pendingScrollSectionId, showAllSections]);

  const canAccessContent = course?.canAccessContent === true;
  const myAttempts = useMyQuizAttempts(hydrated ? accessToken : null, canAccessContent);
  useEffect(() => {
    if (!hydrated || !accessToken || !canAccessContent) return;
    quizApi.courseQuizzes(courseId, accessToken).then(setQuizzes).catch(() => {});
  }, [hydrated, accessToken, courseId, canAccessContent]);

  useEffect(() => {
    if (!hydrated || !accessToken) return;
    loadMe().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, accessToken]);

  // hasCapability() chỉ thấy quyền hệ thống (systemCapabilities, tính tại
  // SYSTEM context) — nút "Chỉnh sửa khóa học" vẫn cần hiện cho tài khoản
  // chỉ được cấp course:manage RIÊNG ở đúng khóa này (quyền lẻ theo khóa,
  // V47), không có role hệ thống nào. Không thì họ không cách nào tìm ra
  // trang sửa dù trang đó (đã sửa) sẽ cho vào đúng.
  const [canManageThisCourse, setCanManageThisCourse] = useState(false);
  useEffect(() => {
    if (!hydrated || !accessToken || !Number.isFinite(courseId)) return;
    authApi
      .myCourseCapabilities(accessToken, courseId)
      .then((caps) => setCanManageThisCourse(caps.includes("course:manage")))
      .catch(() => {});
  }, [hydrated, accessToken, courseId]);

  function jumpToSection(id: number) {
    setShowAllSections(true);
    setPendingScrollSectionId(id);
    setExpandedSections((prev) => new Set(prev).add(id));
  }

  function toggleSection(id: number) {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function startQuiz(quizId: number) {
    if (!accessToken) {
      router.push("/login");
      return;
    }
    setStartingQuiz(quizId);
    setQuizError(null);
    try {
      const attempt = await quizApi.start(quizId, accessToken);
      router.push(
        `/quiz/${attempt.attemptId}?returnTo=${encodeURIComponent(`/courses/${courseId}`)}`,
      );
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Không bắt đầu được bài làm";
      setQuizError(msg);
      toast.error(msg);
      setStartingQuiz(null);
    }
  }

  useEffect(() => {
    // Chờ khôi phục phiên đăng nhập để gửi kèm token: người quản lý/học viên đã ghi danh mới mở được khóa chưa xuất bản.
    if (!hydrated || !Number.isFinite(courseId)) return;
    catalogApi
      .course(courseId, accessToken)
      .then(setCourse)
      .catch((e) => setError(e.message));
  }, [hydrated, accessToken, courseId]);

  if (error) {
    return (
      <div className="min-h-screen">
        <SiteHeader />
        <div className="mx-auto max-w-3xl px-6 py-20 text-center">
          <p className="text-red">{error}</p>
          <Link href="/courses" className="mt-4 inline-block text-accent">
            ← Về danh sách khóa học
          </Link>
        </div>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="min-h-screen">
        <SiteHeader />
        <div className="grid place-items-center px-6 py-20 text-muted">Đang tải…</div>
      </div>
    );
  }

  const visibleSections = course.sections.filter((s) => !s.hidden);

  return (
    <div className="min-h-screen">
      <SiteHeader />

      {/* Banner */}
      <div
        className="relative h-[260px] w-full bg-cover bg-center"
        style={{
          background: course.coverImageUrl
            ? `linear-gradient(180deg, transparent, rgba(30,58,95,.85)), url(${course.coverImageUrl}) center/cover`
            : "linear-gradient(180deg, transparent, rgba(30,58,95,.85)), repeating-linear-gradient(45deg, var(--soft), var(--soft) 12px, var(--card) 12px, var(--card) 24px)",
        }}
      >
        <div className="mx-auto flex h-full max-w-5xl flex-col justify-end px-6 pb-6">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-surface/90 px-3 py-1 text-xs font-semibold text-primary">
              {course.categoryName}
            </span>
            {course.examTemplateCode && (
              <span className="rounded-full bg-red-fill px-3 py-1 text-xs font-bold text-white">
                Mô phỏng {course.examTemplateCode}
              </span>
            )}
          </div>
          <h1 className="mt-3 max-w-3xl text-3xl font-bold text-white md:text-4xl">
            {course.title}
          </h1>
        </div>
      </div>

      <div className="mx-auto grid max-w-5xl gap-8 px-6 py-10 md:grid-cols-[1fr_320px] lg:grid-cols-[220px_1fr_320px]">
        {/* Điều hướng section */}
        {visibleSections.length > 0 && (
          <aside className="hidden lg:block lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto">
            <div className="rounded-[18px] border border-border bg-surface p-4">
              <h3 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-muted">
                Mục lục
              </h3>
              <nav className="space-y-0.5">
                {visibleSections.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => jumpToSection(s.id)}
                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-muted transition-colors hover:bg-soft hover:text-text"
                  >
                    <span className="shrink-0 font-mono text-xs text-faint">{i + 1}.</span>
                    <span className="line-clamp-2">{s.title}</span>
                  </button>
                ))}
              </nav>
            </div>
          </aside>
        )}

        {/* Nội dung */}
        <main className="space-y-8">
          <section>
            <h2 className="mb-2 text-xl font-semibold">Giới thiệu</h2>
            <p className="text-muted">
              {course.summary ?? "Đang cập nhật nội dung khóa học."}
            </p>
          </section>

          {course.descriptionHtml && (
            <section>
              <h2 className="mb-2 text-xl font-semibold">Mô tả chi tiết</h2>
              <div
                className="prose prose-sm dark:prose-invert max-w-none"
                dangerouslySetInnerHTML={{ __html: stripInlineTextColors(course.descriptionHtml) }}
              />
            </section>
          )}

          {course.objectives.length > 0 && (
            <section>
              <h2 className="mb-3 text-xl font-semibold">Bạn sẽ học được gì</h2>
              <ul className="space-y-2">
                {course.objectives.map((o, i) => (
                  <li key={i} className="flex items-start gap-2 text-muted">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-green" />
                    <span>{o}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {course.prerequisites && (
            <section>
              <h2 className="mb-2 text-xl font-semibold">Yêu cầu đầu vào</h2>
              <p className="text-muted">{course.prerequisites}</p>
            </section>
          )}

          <section>
            <h2 className="mb-3 text-xl font-semibold">Đề cương</h2>
            {visibleSections.length === 0 ? (
              <p className="text-muted">Đề cương đang được cập nhật.</p>
            ) : (
              <>
                <ol className="space-y-2">
                  {(showAllSections ? visibleSections : visibleSections.slice(0, 5)).map(
                    (s, i) => {
                      const isOpen = expandedSections.has(s.id);
                      const sectionQuizzes = quizzes?.filter((q) => q.sectionId === s.id) ?? [];
                      return (
                        <li
                          key={s.id}
                          id={`section-${s.id}`}
                          className="scroll-mt-24 rounded-card border border-border bg-surface"
                        >
                          <button
                            type="button"
                            onClick={() => toggleSection(s.id)}
                            className="flex w-full items-center gap-3 px-4 py-3 text-left"
                          >
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                              {i + 1}
                            </span>
                            <div className="flex-1">
                              <span className={`font-medium ${s.locked ? "text-muted" : ""}`}>{s.title}</span>
                              {s.locked && (
                                <span
                                  data-testid={`course-section-locked-${s.id}`}
                                  className="ml-2 inline-flex items-center gap-1 rounded-full bg-soft px-2 py-0.5 align-middle text-[11px] font-semibold text-muted"
                                >
                                  <Lock className="h-3 w-3" aria-hidden />
                                  Đang khóa
                                </span>
                              )}
                              {s.shortDescription && (
                                <p className="text-sm text-muted">{s.shortDescription}</p>
                              )}
                              <AccessLockNotice
                                locked={s.locked}
                                reasons={s.lockReasons}
                                closesAt={s.closesAt}
                                testid={`course-section-lock-${s.id}`}
                              />
                            </div>
                            <ChevronDown
                              className={`h-4 w-4 shrink-0 text-muted transition-transform ${
                                isOpen ? "rotate-180" : ""
                              }`}
                            />
                          </button>
                          {isOpen && (
                            <div className="border-t border-border px-4 py-3">
                              {!hydrated ? null : !accessToken ? (
                                <p className="text-sm text-muted">
                                  <Link href="/login" className="text-accent">
                                    Đăng nhập
                                  </Link>{" "}
                                  để xem nội dung của section này.
                                </p>
                              ) : !canAccessContent ? (
                                <p className="flex items-center gap-2 text-sm text-muted">
                                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                  Nội dung buổi này dành cho học viên đã được ghi danh.
                                </p>
                              ) : (
                                <>
                                  {quizzes === null ? (
                                    <p className="text-sm text-muted">Đang tải…</p>
                                  ) : sectionQuizzes.length === 0 ? (
                                    <p className="text-sm text-muted">
                                      Section này chưa có bài kiểm tra nào.
                                    </p>
                                  ) : (
                                    <>
                                      {quizError && (
                                        <p className="mb-2 text-sm text-red">{quizError}</p>
                                      )}
                                      <ul className="space-y-2">
                                        {sectionQuizzes.map((q) => {
                                          const info = myAttempts?.get(q.id);
                                          const action = quizAction(q, info);
                                          const exhausted = action.kind === "exhausted" || action.kind === "locked";
                                          return (
                                          <li
                                            key={q.id}
                                            data-testid={`course-quiz-${q.id}`}
                                            className={`flex items-center gap-3 rounded-card border bg-bg px-4 py-3 ${
                                              info?.lastFinished ? "border-green/40" : "border-border"
                                            }`}
                                          >
                                            <div className="flex-1">
                                              <div className="flex items-center gap-2">
                                                <span className="font-medium">{q.title}</span>
                                                {q.status === "DRAFT" && (
                                                  <span
                                                    data-testid={`quiz-draft-badge-${q.id}`}
                                                    className="rounded-full bg-soft px-2 py-0.5 text-[10px] font-bold text-muted"
                                                    title="Chỉ người soạn khóa thấy — học viên chưa thấy đề này"
                                                  >
                                                    Bản nháp
                                                  </span>
                                                )}
                                                {q.examTemplateCode && (
                                                  <span className="rounded-full bg-red-fill px-2 py-0.5 text-[10px] font-bold text-white">
                                                    {q.examTemplateCode}
                                                  </span>
                                                )}
                                                {q.antiCheatEnabled && (
                                                  <span className="text-xs text-muted">
                                                    <Lock className="h-3.5 w-3.5" />
                                                  </span>
                                                )}
                                                <QuizDoneBadge info={info} />
                                              </div>
                                              <p className="text-xs text-muted">
                                                {q.questionCount} câu
                                                {q.timeLimitSeconds
                                                  ? ` · ${Math.round(q.timeLimitSeconds / 60)} phút`
                                                  : ""}
                                                {q.maxAttempts > 0 ? ` · tối đa ${q.maxAttempts} lượt` : ""}
                                              </p>
                                              <QuizLastAttemptLine info={info} quiz={q} />
                                              <AccessLockNotice
                                                locked={q.locked}
                                                reasons={q.lockReasons}
                                                closesAt={q.closesAt}
                                                testid={`course-quiz-lock-${q.id}`}
                                              />
                                            </div>
                                            <button
                                              type="button"
                                              data-testid={`course-quiz-action-${q.id}`}
                                              onClick={() => startQuiz(q.id)}
                                              disabled={startingQuiz === q.id || exhausted}
                                              title={
                                                action.kind === "locked"
                                                  ? (q.lockReasons ?? []).join("\n") || "Bài này đang khóa"
                                                  : exhausted
                                                    ? "Bạn đã dùng hết số lượt làm bài của đề này"
                                                    : undefined
                                              }
                                              className={`shrink-0 rounded-lg px-4 py-2 text-sm font-semibold transition-opacity ${
                                                exhausted
                                                  ? "cursor-not-allowed bg-soft text-faint"
                                                  : "bg-primary-fill text-white hover:opacity-90 disabled:opacity-60"
                                              }`}
                                            >
                                              {startingQuiz === q.id ? "Đang mở…" : action.label}
                                            </button>
                                          </li>
                                          );
                                        })}
                                      </ul>
                                    </>
                                  )}
                                  {/* Tự ẩn nếu section này không có bộ thẻ từ vựng nào — không cần
                                      biết trước để chỉnh sửa thông báo "chưa có bài kiểm tra" ở trên,
                                      2 khối độc lập với nhau. Component tự có margin-top riêng. */}
                                  <VocabPracticeList sectionId={s.id} token={accessToken} />
                                </>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    },
                  )}
                </ol>
                {visibleSections.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSections((v) => !v)}
                    className="mt-3 text-sm font-semibold text-accent hover:underline"
                  >
                    {showAllSections ? "Thu gọn" : `Xem thêm (${visibleSections.length - 5})`}
                  </button>
                )}
              </>
            )}
          </section>
        </main>

        {/* Sidebar ghi danh */}
        <aside className="md:sticky md:top-24 md:self-start">
          <div className="rounded-[18px] border border-border bg-surface p-6">
            <div
              className="text-3xl font-bold text-accent"
              style={{ fontFamily: "var(--font-serif)" }}
            >
              {formatPrice(course.price)}
            </div>
            <p className="mt-1 text-sm text-muted">
              {course.enrolledCount} học viên đã ghi danh
            </p>

            {/* Học viên không tự ghi danh — giáo viên/quản trị viên ghi danh cho họ. */}
            {!hydrated ? null : canAccessContent ? (
              <div data-testid="course-access-granted" className="mt-5 space-y-3">
                <p className="flex items-center gap-2 rounded-lg bg-green-soft px-4 py-3 text-sm font-medium text-green">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                  Bạn đã có quyền vào học khóa này.
                </p>
                {audienceToGroupSlug(course.audienceGroup) && (
                  <Link
                    href={`/vao-hoc/${audienceToGroupSlug(course.audienceGroup)}/${courseId}`}
                    className="flex w-full items-center justify-center rounded-lg bg-accent-fill py-3 font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    Vào học →
                  </Link>
                )}
              </div>
            ) : (
              <NotEnrolledNotice loggedIn={!!accessToken} className="mt-5" />
            )}

            <Link
              href="/courses"
              className="mt-4 block text-center text-sm text-muted hover:text-text"
            >
              ← Tất cả khóa học
            </Link>

            {(hasCapability("course:manage") || canManageThisCourse) && (
              <Link
                href={`/admin/courses/${courseId}`}
                className="mt-2 block text-center text-sm font-medium text-accent hover:underline"
              >
                ✏️ Chỉnh sửa khóa học
              </Link>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

