"use client";

import { Search, UserPlus } from "lucide-react";
import { useState } from "react";
import { ApiError, courseMembersApi, enrollmentApi, usersAdminApi } from "@/lib/api";
import type { AdminUser } from "@/lib/types";
import { useAuthStore } from "@/store/auth";
import { useToast } from "@/store/toast";

/**
 * Ghi danh LẺ từng tài khoản ngay trong khóa (cạnh khung gắn lớp): tìm tài khoản → chọn vai trò trong khóa →
 * Ghi danh. Trước đây trang này chỉ có đường gắn cả lớp; ghi danh lẻ phải sang trang Quản lý học viên/tài khoản.
 * Chỉ hiện với người có 'enrollment:manage'; ô chọn vai trò Giáo viên chỉ hiện khi có thêm 'role:assign'.
 */
export function CourseEnrolUserPanel({
  token,
  courseId,
  enrolledIds,
  onChanged,
}: {
  token: string;
  courseId: number;
  /** userId đã ghi danh — đánh dấu sẵn trong kết quả tìm. */
  enrolledIds: Set<string>;
  onChanged: () => void;
}) {
  const caps = useAuthStore((s) => s.systemCapabilities);
  const canEnrol = caps.includes("enrollment:manage");
  const canAssignRole = caps.includes("role:assign");
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AdminUser[] | null>(null);
  const [role, setRole] = useState<"student" | "teacher">("student");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  if (!canEnrol) return null;

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    try {
      const list = await usersAdminApi.list(token, q);
      setResults(list.slice(0, 8));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Không tìm được tài khoản");
    } finally {
      setSearching(false);
    }
  }

  async function enrol(user: AdminUser) {
    setBusyId(user.id);
    try {
      const r = await enrollmentApi.bulkEnroll(token, [user.id], courseId);
      if (role === "teacher") {
        await courseMembersApi.setRole(token, courseId, user.id, "teacher");
      }
      toast.success(
        r.enrolled > 0
          ? `Đã ghi danh ${user.fullName}${role === "teacher" ? " (Giáo viên)" : ""}.`
          : `${user.fullName} đã có trong khóa từ trước.`,
      );
      onChanged();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ghi danh thất bại");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div data-testid="CourseEnrolUserPanel" className="rounded-lg border border-border bg-surface p-4">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <UserPlus className="h-4 w-4" /> Ghi danh từng tài khoản
      </h3>
      <p className="mb-3 text-xs text-muted">
        Tìm theo tên, tên đăng nhập hoặc email rồi bấm Ghi danh. Chỉ ghi danh được vào khóa đã xuất bản.
      </p>
      <form onSubmit={search} className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm tài khoản…"
            className="input w-full pl-9 text-sm"
            aria-label="Tìm tài khoản để ghi danh"
          />
        </div>
        {canAssignRole && (
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as "student" | "teacher")}
            className="input w-auto text-sm"
            aria-label="Vai trò trong khóa khi ghi danh"
          >
            <option value="student">Vai trò: Học viên</option>
            <option value="teacher">Vai trò: Giáo viên</option>
          </select>
        )}
        <button
          type="submit"
          disabled={searching || !query.trim()}
          className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-accent hover:bg-soft disabled:opacity-50"
        >
          {searching ? "Đang tìm…" : "Tìm"}
        </button>
      </form>

      {results && (
        <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted">Không tìm thấy tài khoản nào.</li>
          ) : (
            results.map((u) => {
              const already = enrolledIds.has(u.id);
              return (
                <li
                  key={u.id}
                  data-testid={`enrol-result-${u.username}`}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="font-semibold">{u.fullName}</span>{" "}
                    <span className="text-muted">
                      @{u.username} · {u.email}
                    </span>
                  </span>
                  {already ? (
                    <span className="shrink-0 text-xs text-muted">Đã trong khóa</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => enrol(u)}
                      disabled={busyId !== null}
                      className="shrink-0 rounded-lg bg-primary-fill px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {busyId === u.id ? "Đang ghi danh…" : "Ghi danh"}
                    </button>
                  )}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
