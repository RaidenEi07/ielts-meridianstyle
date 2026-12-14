"use client";

import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check, Lock, Search } from "lucide-react";
import { NotEnrolledNotice } from "@/components/NotEnrolledNotice";
import { AccessLockNotice } from "@/components/QuizAttemptStatus";
import { SiteHeader } from "@/components/SiteHeader";
import { authApi, catalogApi, progressApi } from "@/lib/api";
import { groupLabel, isGroupSlug } from "@/lib/audienceGroups";
import { stripInlineTextColors } from "@/lib/sanitizeHtml";
import type { CourseDetail, Section } from "@/lib/types";
import { useAuthStore } from "@/store/auth";

export default function VaoHocCoursePage() {
  const params = useParams<{ group: string; courseId: string }>();
  const courseId = Number(params.courseId);
  const { accessToken, hydrated, loadMe, hasCapability } = useAuthStore();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [completedSectionIds, setCompletedSectionIds] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hydrated || !Number.isFinite(courseId)) return;
    catalogApi
      .course(courseId, accessToken)
      .then(setCourse)
      .catch((e) => setError(e.message));
  }, [hydrated, accessToken, courseId]);

  // Không còn ghi danh ngầm: học viên chỉ vào học được khi giáo viên/quản trị viên
  // đã ghi danh cho họ (course.canAccessContent do backend tính).

  // Nạp systemCapabilities để biết có nên hiện nút "Chỉnh sửa khóa học" (admin/giáo viên) không.
  useEffect(() => {
    if (!hydrated || !accessToken) return;
    loadMe().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, accessToken]);

  // systemCapabilities (đọc qua hasCapability) chỉ tính tại SYSTEM context —
  // tài khoản chỉ được cấp course:manage RIÊNG ở đúng khóa này (quyền lẻ
  // theo khóa, V47) vẫn cần thấy nút sửa, không thì không cách nào tìm ra
  // trang sửa dù trang đó cho vào đúng.
  const [canManageThisCourse, setCanManageThisCourse] = useState(false);
  useEffect(() => {
    if (!hydrated || !accessToken || !Number.isFinite(courseId)) return;
    authApi
      .myCourseCapabilities(accessToken, courseId)
      .then((caps) => setCanManageThisCourse(caps.includes("course:manage")))
      .catch(() => {});
  }, [hydrated, accessToken, courseId]);

  function loadProgress() {
    if (!accessToken || !Number.isFinite(courseId)) return;
    progressApi
      .courseProgress(courseId, accessToken)
      .then((p) => setCompletedSectionIds(new Set(p.completedSectionIds)))
      .catch(() => {});
  }

  useEffect(() => {
    if (!hydrated) return;
    loadProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, accessToken, courseId]);

  const sortedSections = useMemo(
    () =>
      (course?.sections ?? [])
        .filter((s) => !s.hidden)
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [course],
  );

  const filteredSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sortedSections;
    return sortedSections.filter((s) => s.title.toLowerCase().includes(q));
  }, [sortedSections, search]);

  function isUnlocked(index: number, section: Section): boolean {
    if (index === 0) return true;
    if (completedSectionIds.has(section.id)) return true;
    const prev = sortedSections[index - 1];
    return prev ? completedSectionIds.has(prev.id) : true;
  }

  if (!isGroupSlug(params.group)) {
    notFound();
  }

  if (error) {
    return (
      <div className="min-h-screen">
        <SiteHeader />
        <div className="mx-auto max-w-3xl px-6 py-20 text-center">
          <p className="text-red">{error}</p>
        </div>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="min-h-screen">
        <SiteHeader />
        <div className="mx-auto max-w-3xl px-6 py-20 text-center text-muted">Đang tải…</div>
      </div>
    );
  }

  const canAccess = course.canAccessContent;
  const total = sortedSections.length;
  const doneCount = sortedSections.filter((s) => completedSectionIds.has(s.id)).length;
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  return (
    <div className="min-h-screen">
      <SiteHeader />

      {/* Banner */}
      <div
        className="h-[180px] w-full bg-cover bg-center"
        style={{
          backgroundImage: course.coverImageUrl
            ? `url(${course.coverImageUrl})`
            : "repeating-linear-gradient(45deg, var(--soft), var(--soft) 10px, var(--card) 10px, var(--card) 20px)",
        }}
      />

      <div className="mx-auto max-w-3xl px-6 py-10">
        <div className="flex items-center justify-between gap-3">
          <Link href={`/vao-hoc/${params.group}`} className="text-sm text-accent">
            ← {groupLabel(params.group)}
          </Link>
          {(hasCapability("course:manage") || canManageThisCourse) && (
            <Link
              href={`/admin/courses/${courseId}`}
              className="text-sm font-medium text-accent hover:underline"
            >
              ✏️ Chỉnh sửa khóa học
            </Link>
          )}
        </div>
        <h1 className="mt-2 text-3xl font-bold">{course.title}</h1>
        {course.summary && <p className="mt-2 text-muted">{course.summary}</p>}

        {course.descriptionHtml && (
          <div
            className="prose prose-sm dark:prose-invert mt-4 max-w-none"
            dangerouslySetInnerHTML={{ __html: stripInlineTextColors(course.descriptionHtml) }}
          />
        )}

        {course.objectives.length > 0 && (
          <div className="mt-4">
            <h2 className="mb-2 text-lg font-semibold">Bạn sẽ học được gì</h2>
            <ul className="space-y-1.5">
              {course.objectives.map((o, i) => (
                <li key={i} className="flex items-start gap-2 text-muted">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-green" />
                  <span>{o}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {course.prerequisites && (
          <div className="mt-4">
            <h2 className="mb-1 text-lg font-semibold">Yêu cầu đầu vào</h2>
            <p className="text-muted">{course.prerequisites}</p>
          </div>
        )}

        {hydrated && !canAccess && (
          <NotEnrolledNotice loggedIn={!!accessToken} className="mt-6" />
        )}

        {canAccess && total > 0 && (
          <div className="mt-6">
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="font-medium">Tiến độ</span>
              <span className="text-muted">
                {doneCount}/{total} buổi ({pct}%)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-soft">
              <div
                className="h-full rounded-full bg-green transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {total > 0 && (
          <div className="relative mt-6">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm buổi học…"
              className="input pl-9"
            />
          </div>
        )}

        <div className="mt-6 space-y-3">
          {sortedSections.length === 0 ? (
            <p className="text-muted">Chưa có bài học nào.</p>
          ) : filteredSections.length === 0 ? (
            <p className="text-muted">Không tìm thấy buổi học phù hợp.</p>
          ) : (
            filteredSections.map((s) => {
              const index = sortedSections.findIndex((x) => x.id === s.id);
              const completed = completedSectionIds.has(s.id);
              // Điều kiện mở do giáo viên đặt (thời gian, điểm, email/lớp…) — server đã xét sẵn cho học viên này.
              const unlocked = canAccess && !s.locked && isUnlocked(index, s);

              const badge = completed ? (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-soft text-green">
                  <Check className="h-4 w-4" />
                </span>
              ) : unlocked ? (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                  {index + 1}
                </span>
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-soft text-muted">
                  <Lock className="h-4 w-4" />
                </span>
              );

              const content = (
                <>
                  {badge}
                  <div>
                    <span className={`font-medium ${!unlocked ? "text-muted" : ""}`}>{s.title}</span>
                    {s.shortDescription && (
                      <p className="text-sm text-muted">{s.shortDescription}</p>
                    )}
                    {canAccess && (
                      <AccessLockNotice
                        locked={s.locked}
                        reasons={s.lockReasons}
                        closesAt={s.closesAt}
                        testid={`vao-hoc-section-lock-${s.id}`}
                      />
                    )}
                  </div>
                </>
              );

              return unlocked ? (
                <Link
                  key={s.id}
                  href={`/vao-hoc/${params.group}/${courseId}/${s.id}`}
                  className="flex items-center gap-4 rounded-lg border border-border bg-surface p-4 transition-shadow hover:shadow-[0_8px_24px_-12px_rgba(38,33,27,.13)]"
                >
                  {content}
                </Link>
              ) : (
                <div
                  key={s.id}
                  title={
                    canAccess && s.locked
                      ? (s.lockReasons ?? []).join("\n") || "Buổi học đang khóa"
                      : canAccess
                      ? "Hoàn thành buổi trước để mở khóa"
                      : "Cần được ghi danh để vào học buổi này"
                  }
                  className="flex cursor-not-allowed items-center gap-4 rounded-lg border border-border bg-surface/60 p-4 opacity-70"
                >
                  {content}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

