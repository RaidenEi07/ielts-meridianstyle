"use client";

import Link from "next/link";
import { ArrowLeft, Move } from "lucide-react";
import { Logo } from "@/components/Logo";
import { NotificationBell } from "@/components/NotificationBell";
import { ThemeToggle } from "@/components/ThemeToggle";
import { UserMenu } from "@/components/UserMenu";
import { useAuthStore } from "@/store/auth";
import { useEditModeStore } from "@/store/editMode";

/**
 * Thanh đầu trang của các trang sau đăng nhập. Trên điện thoại chỉ giữ biểu tượng (logo, quay lại, chỉnh sửa,
 * chuông, tài khoản) — trước đây các nút chữ không xuống dòng đẩy chuông và menu tài khoản ra ngoài màn hình.
 */
export function PageHeader({
  title,
  backHref,
  backLabel,
  maxWidthClass = "max-w-6xl",
  showEditModeToggle = false,
}: {
  title?: string;
  backHref?: string;
  backLabel?: string;
  maxWidthClass?: string;
  showEditModeToggle?: boolean;
}) {
  const { enabled, toggle } = useEditModeStore();
  const isMaster = useAuthStore((s) => s.isMaster);
  const editLabel = `Chế độ chỉnh sửa: ${enabled ? "Bật" : "Tắt"}`;

  return (
    <header data-testid="PageHeader" className="border-b border-border bg-surface">
      <div
        className={`mx-auto flex ${maxWidthClass} items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/" className="shrink-0">
            <Logo hideNameOnMobile />
          </Link>
          {isMaster && (
            <span
              className="hidden shrink-0 rounded-full bg-primary-fill px-3 py-1 text-xs font-semibold text-white lg:inline-block"
              title="Deployment này điều phối khóa học sang các web con"
            >
              🏠 Web tổng
            </span>
          )}
          {title && (
            <span className="hidden truncate rounded-full bg-soft px-3 py-1 text-xs font-semibold text-muted sm:inline-block">
              {title}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {showEditModeToggle && (
            <button
              type="button"
              onClick={toggle}
              aria-label={editLabel}
              title={editLabel}
              className={`flex h-9 items-center gap-2 rounded-lg border px-2.5 text-sm font-semibold transition-colors md:px-4 ${
                enabled
                  ? "border-primary bg-primary-soft text-primary"
                  : "border-border text-muted hover:text-text"
              }`}
            >
              <Move className="h-4 w-4" />
              <span className="hidden md:inline">{editLabel}</span>
            </button>
          )}
          <ThemeToggle />
          {backHref && (
            <Link
              href={backHref}
              aria-label={backLabel ? `Quay lại: ${backLabel}` : "Quay lại"}
              title={backLabel}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm font-medium text-muted hover:text-text sm:px-4"
            >
              <ArrowLeft className="h-4 w-4 sm:hidden" aria-hidden />
              <span className="hidden sm:inline">← {backLabel}</span>
            </Link>
          )}
          <NotificationBell />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
