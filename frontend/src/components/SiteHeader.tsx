"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen } from "lucide-react";
import { Logo } from "@/components/Logo";
import { NotificationBell } from "@/components/NotificationBell";
import { ThemeToggle } from "@/components/ThemeToggle";
import { UserMenu } from "@/components/UserMenu";
import { useAuthStore } from "@/store/auth";

export function SiteHeader() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const activeChildId = useAuthStore((s) => s.activeChildId);
  const switchBackToParent = useAuthStore((s) => s.switchBackToParent);

  return (
    <header className="sticky top-0 z-10 border-b border-border bg-bg/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href="/" className="min-w-0">
          <Logo hideNameOnMobile />
        </Link>
        <nav className="flex shrink-0 items-center gap-2 text-sm font-medium text-muted sm:gap-5">
          <Link href="/courses" className="hidden hover:text-text sm:inline">
            Khóa học
          </Link>
          {/* Điện thoại: trước đây link "Khóa học" bị ẩn mà không có gì thay thế. */}
          <Link
            href="/courses"
            aria-label="Khóa học"
            title="Khóa học"
            data-testid="site-header-courses-mobile"
            className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-surface text-muted transition-colors hover:text-text sm:hidden"
          >
            <BookOpen className="h-4 w-4" aria-hidden />
          </Link>
          <ThemeToggle />
          {hydrated && user && activeChildId && (
            <button
              type="button"
              onClick={async () => {
                await switchBackToParent();
                router.push("/parent/children");
              }}
              className="hidden rounded-full bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent transition-opacity hover:opacity-80 md:inline"
            >
              Đang học: {user.fullName} · Quay lại phụ huynh
            </button>
          )}
          {hydrated && user ? (
            <>
              <NotificationBell />
              <UserMenu />
            </>
          ) : (
            <Link
              href="/login"
              className="whitespace-nowrap rounded-full bg-primary-fill px-4 py-2 font-semibold text-white transition-opacity hover:opacity-90 sm:px-5"
            >
              Đăng nhập
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
