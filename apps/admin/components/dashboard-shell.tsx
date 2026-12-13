"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { RouterProvider } from "react-aria-components";
import {
  CaretUpDownIcon,
  GearSixIcon,
  HardDrivesIcon,
  MoonIcon,
  MusicNotesIcon,
  ShieldCheckIcon,
  SignOutIcon,
  SunIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import { authClient } from "@workspace/auth/client";
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar";
import { Badge } from "@workspace/ui/components/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
} from "@workspace/ui/components/breadcrumb";
import { Button } from "@workspace/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Separator } from "@workspace/ui/components/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from "@workspace/ui/components/sidebar";
import type { AdminUserSummary } from "@/lib/auth-dal";
import { MireluneLogo } from "@/components/mirelune-logo";
import { RealtimeProvider, useRealtime } from "@/components/realtime-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@workspace/ui/lib/utils";

const LIBRARY_NAV = [
  {
    href: "/dashboard",
    label: "Scanner & Drives",
    icon: HardDrivesIcon,
  },
  {
    href: "/dashboard/music",
    label: "Indexed Music",
    icon: MusicNotesIcon,
  },
];

const ADMIN_NAV = [
  {
    href: "/dashboard/users",
    label: "Users & Approvals",
    icon: UsersIcon,
  },
  {
    href: "/dashboard/settings",
    label: "Settings",
    icon: GearSixIcon,
  },
  {
    href: "/dashboard/security",
    label: "Security",
    icon: ShieldCheckIcon,
  },
];

function getPageTitle(pathname: string): string {
  if (pathname.startsWith("/dashboard/music")) return "Indexed Music";
  if (pathname.startsWith("/dashboard/users")) return "Users & Approvals";
  if (pathname.startsWith("/dashboard/settings")) return "Settings";
  if (pathname.startsWith("/dashboard/security")) return "Security";
  return "Scanner & Drives";
}

function RealtimeStatusPill() {
  const { status, presence } = useRealtime();
  const isConnected = status === "connected";
  const label = isConnected
    ? `Live${presence ? ` (${presence.websocket_clients})` : ""}`
    : status === "reconnecting"
      ? "Reconnecting"
      : status === "connecting"
        ? "Connecting"
        : "WS Offline";

  return (
    <Link href="/dashboard/settings?tab=realtime" aria-label="Realtime sync status">
      <Badge
        variant={isConnected ? "outline" : "secondary"}
        className="hidden cursor-pointer gap-1.5 font-mono text-[11px] sm:inline-flex"
      >
        <span
          className={cn(
            "size-2 rounded-full",
            isConnected ? "animate-pulse bg-primary" : "bg-muted-foreground/50",
          )}
        />
        {label}
      </Badge>
    </Link>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ML";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export function DashboardShell({
  user,
  defaultSidebarOpen = true,
  children,
}: {
  user: AdminUserSummary;
  defaultSidebarOpen?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [signingOut, setSigningOut] = useState(false);

  const pageTitle = getPageTitle(pathname);
  const initials = getInitials(user.name);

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
    <RouterProvider navigate={(href) => router.push(href)}>
      <RealtimeProvider>
        <SidebarProvider defaultOpen={defaultSidebarOpen}>
        <Sidebar variant="floating" collapsible="icon">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="lg"
                  href="/dashboard"
                  tooltip="Mirelune Admin"
                  className="group-data-[collapsible=icon]:p-0!"
                >
                  <MireluneLogo size="sm" priority />
                  <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                    <span className="truncate font-semibold">Mirelune</span>
                    <span className="truncate text-xs text-muted-foreground">
                      Admin Control Plane
                    </span>
                  </div>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>

          <SidebarSeparator />

          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Library &amp; Server</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {LIBRARY_NAV.map((item) => {
                    const Icon = item.icon;
                    const active =
                      item.href === "/dashboard"
                        ? pathname === "/dashboard"
                        : pathname.startsWith(item.href);
                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton
                          href={item.href}
                          isActive={active}
                          tooltip={item.label}
                        >
                          <Icon />
                          <span>{item.label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup>
              <SidebarGroupLabel>Administration</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {ADMIN_NAV.map((item) => {
                    const Icon = item.icon;
                    const active = pathname.startsWith(item.href);
                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton
                          href={item.href}
                          isActive={active}
                          tooltip={item.label}
                        >
                          <Icon />
                          <span>{item.label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          <SidebarFooter>
            <SidebarMenu>
              <SidebarMenuItem>
                <DropdownMenuTrigger>
                  <SidebarMenuButton
                    size="lg"
                    tooltip={`${user.name} (${user.role})`}
                    className="group-data-[collapsible=icon]:p-0!"
                  >
                    <Avatar size="default" className="shrink-0">
                      <AvatarFallback className="bg-primary/15 font-semibold text-primary">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="grid flex-1 text-left text-xs leading-tight group-data-[collapsible=icon]:hidden">
                      <span className="truncate font-semibold text-foreground">
                        {user.name}
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {user.email}
                      </span>
                    </div>
                    <CaretUpDownIcon className="ml-auto size-4 text-muted-foreground group-data-[collapsible=icon]:hidden" />
                  </SidebarMenuButton>
                  <DropdownMenu placement="top start" className="min-w-56">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-foreground">
                          {user.name}
                        </span>
                        <span className="text-xs font-normal text-muted-foreground">
                          {user.email}
                        </span>
                      </DropdownMenuLabel>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onAction={() => router.push("/dashboard/settings")}>
                      <GearSixIcon />
                      Server &amp; S3 Settings
                    </DropdownMenuItem>
                    <DropdownMenuItem onAction={() => router.push("/dashboard/security")}>
                      <ShieldCheckIcon />
                      Security &amp; 2FA
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onAction={() =>
                        setTheme(resolvedTheme === "dark" ? "light" : "dark")
                      }
                    >
                      {resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
                      Switch to {resolvedTheme === "dark" ? "Light" : "Dark"} Theme
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      isDisabled={signingOut}
                      onAction={handleSignOut}
                    >
                      <SignOutIcon />
                      {signingOut ? "Signing out..." : "Sign Out"}
                    </DropdownMenuItem>
                  </DropdownMenu>
                </DropdownMenuTrigger>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>

          <SidebarRail />
        </Sidebar>

        <SidebarInset>
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-background/95 px-4 backdrop-blur md:px-6">
            <div className="flex items-center gap-2.5">
              <SidebarTrigger />
              <Separator orientation="vertical" className="h-4" />
              <Breadcrumb>
                <BreadcrumbList>
                  <BreadcrumbItem className="hidden sm:inline-flex">
                    <BreadcrumbLink href="/dashboard">
                      Mirelune Admin
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbItem>
                    <BreadcrumbPage>{pageTitle}</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>

            <div className="flex items-center gap-2">
              <RealtimeStatusPill />
              <Badge variant="outline" className="hidden uppercase sm:inline-flex">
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
                <span className="hidden sm:inline">
                  {signingOut ? "Signing out..." : "Sign Out"}
                </span>
              </Button>
            </div>
          </header>

          <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">
            {children}
          </div>
        </SidebarInset>
        </SidebarProvider>
      </RealtimeProvider>
    </RouterProvider>
  );
}
