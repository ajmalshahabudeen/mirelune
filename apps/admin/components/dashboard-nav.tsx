"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { DiscIcon, SignOutIcon } from "@phosphor-icons/react";
import { authClient } from "@workspace/auth/client";
import { Badge } from "@workspace/ui/components/badge";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import type { AdminUserSummary } from "@/lib/auth-dal";
import { ThemeToggle } from "@/components/theme-toggle";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Scanner & Drives" },
  { href: "/dashboard/users", label: "Users & Approvals" },
  { href: "/dashboard/security", label: "Security" },
];

export function DashboardNav({ user }: { user: AdminUserSummary }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await authClient.signOut();
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <nav className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-6">
          <Link href="/dashboard" className="flex items-center gap-2 text-foreground">
            <DiscIcon className="size-5 text-primary" />
            <span className="text-sm font-semibold tracking-wide">
              Mirelune Admin
            </span>
          </Link>

          <div className="flex flex-wrap items-center gap-1.5">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={buttonVariants({
                    variant: active ? "secondary" : "ghost",
                    size: "sm",
                  })}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden text-right sm:block">
            <p className="text-xs font-medium text-foreground">{user.name}</p>
            <p className="text-[11px] text-muted-foreground">{user.email}</p>
          </div>
          <Badge variant="outline" className="uppercase">
            {user.role}
          </Badge>
          <ThemeToggle />
          <Button
            type="button"
            variant="outline"
            size="sm"
            isDisabled={signingOut}
            onPress={handleSignOut}
          >
            <SignOutIcon />
            {signingOut ? "Signing out..." : "Sign Out"}
          </Button>
        </div>
      </div>
    </nav>
  );
}
