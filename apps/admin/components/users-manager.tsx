"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  CopyIcon,
  DotsThreeIcon,
  MagnifyingGlassIcon,
  ShieldCheckIcon,
  TrashIcon,
  UserPlusIcon,
  UsersIcon,
  WarningIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import {
  createColumnHelper,
  useTable,
  type ColumnVisibilityState,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog";
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workspace/ui/components/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { toast } from "sonner";
import {
  DataTable,
  DataTableColumnHeader,
  DataTableViewOptions,
  dataTableFeatures,
  type DataTableFeatures,
} from "@/components/data-table";
import { LoadingScreen } from "@/components/loading-screen";
import { MireluneLogo } from "@/components/mirelune-logo";
import { useRealtime } from "@/components/realtime-provider";

interface UserRecord {
  id: string;
  name: string;
  email: string;
  username: string | null;
  role: string | null;
  banned: boolean;
  banReason: string | null;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  createdAt: string;
}

type StatusFilter = "all" | "pending" | "app" | "approved";

const columnHelper = createColumnHelper<DataTableFeatures, UserRecord>();

const COLUMN_LABELS: Record<string, string> = {
  name: "User",
  username: "Username",
  role: "Role",
  status: "Status",
  twoFactorEnabled: "2FA",
  createdAt: "Joined",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function UsersManager() {
  const { subscribe } = useRealtime();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [globalFilter, setGlobalFilter] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] =
    useState<ColumnVisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [creating, setCreating] = useState(false);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(err?.error || `Failed to load users (${res.status})`);
        return;
      }
      const data = (await res.json()) as {
        currentUserId: string;
        users: UserRecord[];
      };
      setCurrentUserId(data.currentUserId);
      setUsers(data.users);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchUsers();
    };
    void run();
    return () => {
      active = false;
    };
  }, [fetchUsers]);

  useEffect(() => {
    return subscribe((ev) => {
      if (ev.type === "users.updated") {
        void fetchUsers();
      }
    });
  }, [fetchUsers, subscribe]);

  const runUserAction = useCallback(
    async (action: "approve" | "revoke" | "delete", userId: string) => {
      setBusyId(userId);
      setFeedback(null);
      setErrorMsg(null);
      try {
        const res = await fetch("/api/admin/users", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, userId }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          setErrorMsg(data?.error || `Action '${action}' failed`);
          return;
        }
        const message =
          action === "approve"
            ? "User approved and granted administrator access."
            : action === "revoke"
              ? "User access revoked."
              : "User account removed.";
        setFeedback(message);
        toast.success(message);
        setRowSelection({});
        await fetchUsers();
      } finally {
        setBusyId(null);
      }
    },
    [fetchUsers],
  );

  async function handleCreateAdmin(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: newName,
          username: newUsername || undefined,
          email: newEmail,
          password: newPassword,
          role: "admin",
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setErrorMsg(data?.error || "Could not create user.");
        return;
      }
      setNewName("");
      setNewUsername("");
      setNewEmail("");
      setNewPassword("");
      setDialogOpen(false);
      const message = "Administrator account created and active.";
      setFeedback(message);
      toast.success(message);
      await fetchUsers();
    } finally {
      setCreating(false);
    }
  }

  const filteredByStatus = useMemo(() => {
    if (statusFilter === "pending") {
      return users.filter((u) => u.banned);
    }
    if (statusFilter === "app") {
      return users.filter((u) => !u.banned && u.role !== "admin");
    }
    if (statusFilter === "approved") {
      return users.filter((u) => !u.banned && u.role === "admin");
    }
    return users;
  }, [statusFilter, users]);

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.display({
          id: "select",
          enableSorting: false,
          enableHiding: false,
          header: ({ table: t }) => (
            <Checkbox
              slot={null}
              aria-label="Select all users on page"
              isSelected={t.getIsAllPageRowsSelected()}
              isIndeterminate={
                !t.getIsAllPageRowsSelected() && t.getIsSomePageRowsSelected()
              }
              onChange={(checked) => t.toggleAllPageRowsSelected(checked)}
            />
          ),
          cell: ({ row }) => (
            <Checkbox
              slot={null}
              aria-label={`Select ${row.original.name}`}
              isSelected={row.getIsSelected()}
              isDisabled={!row.getCanSelect()}
              onChange={(checked) => row.toggleSelected(checked)}
            />
          ),
        }),
        columnHelper.accessor((row) => `${row.name} ${row.email}`, {
          id: "name",
          sortFn: "alphanumeric",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="User" />
          ),
          cell: ({ row }) => {
            const u = row.original;
            const isSelf = u.id === currentUserId;
            return (
              <div className="flex items-center gap-3">
                <Avatar size="default">
                  <AvatarFallback className="bg-primary/15 text-xs font-semibold text-primary">
                    {getInitials(u.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-medium">
                    <span className="truncate">{u.name}</span>
                    {isSelf ? <Badge variant="secondary">You</Badge> : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                </div>
              </div>
            );
          },
        }),
        columnHelper.accessor((row) => row.username ?? "", {
          id: "username",
          sortFn: "alphanumeric",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Username" />
          ),
          cell: ({ row }) => (
            <span className="font-mono text-xs text-muted-foreground">
              {row.original.username ? `@${row.original.username}` : "—"}
            </span>
          ),
        }),
        columnHelper.accessor((row) => row.role ?? "user", {
          id: "role",
          sortFn: "alphanumeric",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Role" />
          ),
          cell: ({ row }) => (
            <Badge variant="outline" className="font-mono uppercase">
              {row.original.role || "user"}
            </Badge>
          ),
        }),
        columnHelper.accessor(
          (row) =>
            row.banned ? "pending" : row.role === "admin" ? "approved" : "app",
          {
            id: "status",
            sortFn: "alphanumeric",
            header: ({ column }) => (
              <DataTableColumnHeader column={column} title="Status" />
            ),
            cell: ({ row }) => {
              const u = row.original;
              if (u.banned) {
                return (
                  <Badge variant="secondary">
                    {u.banReason || "Pending Approval"}
                  </Badge>
                );
              }
              if (u.role === "admin") {
                return <Badge variant="default">Approved Admin</Badge>;
              }
              return <Badge variant="outline">App User</Badge>;
            },
          },
        ),
        columnHelper.accessor((row) => (row.twoFactorEnabled ? "enabled" : "off"), {
          id: "twoFactorEnabled",
          sortFn: "alphanumeric",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="2FA" />
          ),
          cell: ({ row }) => (
            <Badge variant={row.original.twoFactorEnabled ? "outline" : "secondary"}>
              {row.original.twoFactorEnabled ? "Protected" : "Off"}
            </Badge>
          ),
        }),
        columnHelper.accessor("createdAt", {
          id: "createdAt",
          sortFn: "datetime",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Joined" />
          ),
          cell: ({ row }) => (
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatDate(row.original.createdAt)}
            </span>
          ),
        }),
        columnHelper.display({
          id: "actions",
          enableSorting: false,
          enableHiding: false,
          header: () => <span>Actions</span>,
          cell: ({ row }) => {
            const u = row.original;
            const isSelf = u.id === currentUserId;
            const isBanned = u.banned;
            const isAppUser = !u.banned && u.role !== "admin";
            const busy = busyId === u.id;

            return (
              <div className="inline-flex items-center justify-end gap-1.5">
                {isBanned ? (
                  <Button
                    type="button"
                    size="xs"
                    isDisabled={busy}
                    onPress={() => runUserAction("approve", u.id)}
                  >
                    Approve
                  </Button>
                ) : null}

                <DropdownMenuTrigger>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Open actions for ${u.name}`}
                    isDisabled={busy}
                  >
                    <DotsThreeIcon className="size-4" />
                  </Button>
                  <DropdownMenu placement="bottom end">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Account Actions</DropdownMenuLabel>
                      <DropdownMenuItem
                        onAction={() => {
                          void navigator.clipboard.writeText(u.email);
                          toast.success(`Copied ${u.email}`);
                        }}
                      >
                        <CopyIcon />
                        Copy email address
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {isBanned || isAppUser ? (
                        <DropdownMenuItem
                          onAction={() => runUserAction("approve", u.id)}
                        >
                          <CheckCircleIcon />
                          {isAppUser ? "Grant Admin Access" : "Approve & Grant Admin"}
                        </DropdownMenuItem>
                      ) : null}
                      {!isSelf && !isBanned ? (
                        <DropdownMenuItem
                          onAction={() => runUserAction("revoke", u.id)}
                        >
                          <WarningIcon />
                          {isAppUser ? "Suspend App Access" : "Revoke Admin Access"}
                        </DropdownMenuItem>
                      ) : null}
                      {!isSelf ? (
                        <DropdownMenuItem
                          variant="destructive"
                          onAction={() => runUserAction("delete", u.id)}
                        >
                          <TrashIcon />
                          Delete Account
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuGroup>
                  </DropdownMenu>
                </DropdownMenuTrigger>
              </div>
            );
          },
        }),
      ]),
    [busyId, currentUserId, runUserAction],
  );

  const table = useTable({
    features: dataTableFeatures,
    columns,
    data: filteredByStatus,
    getRowId: (row) => row.id,
    enableRowSelection: (row) => row.original.id !== currentUserId,
    state: {
      sorting,
      globalFilter,
      columnVisibility,
      rowSelection,
      pagination,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
  });

  const selectedRows = table.getFilteredSelectedRowModel().rows;

  async function runBulkAction(action: "approve" | "revoke") {
    if (selectedRows.length === 0) return;
    setBulkBusy(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      for (const row of selectedRows) {
        if (row.original.id === currentUserId) continue;
        await fetch("/api/admin/users", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, userId: row.original.id }),
        });
      }
      const message =
        action === "approve"
          ? `Approved ${selectedRows.length} selected account(s).`
          : `Revoked access for ${selectedRows.length} selected account(s).`;
      setFeedback(message);
      toast.success(message);
      setRowSelection({});
      await fetchUsers();
    } finally {
      setBulkBusy(false);
    }
  }

  const pendingCount = users.filter((u) => u.banned).length;
  const appUserCount = users.filter((u) => !u.banned && u.role !== "admin").length;
  const approvedCount = users.filter((u) => !u.banned && u.role === "admin").length;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 text-foreground">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3.5">
          <MireluneLogo size="lg" className="hidden sm:inline-flex" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
              Access Control
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              Users &amp; Admin Approvals
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Filter, audit, approve, revoke, or create administrator accounts with role gating.
            </p>
          </div>
        </div>

        <DialogTrigger isOpen={dialogOpen} onOpenChange={setDialogOpen}>
          <Button type="button">
            <UserPlusIcon />
            Add Administrator
          </Button>
          <Dialog>
            <DialogHeader>
              <DialogTitle>Create Administrator</DialogTitle>
              <DialogDescription>
                Add an already-approved admin directly without waiting for self-registration.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateAdmin} className="flex flex-col gap-4">
              <Field>
                <FieldLabel htmlFor="create-admin-name">Full Name</FieldLabel>
                <Input
                  id="create-admin-name"
                  type="text"
                  required
                  placeholder="Alex Rivera"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="create-admin-username">
                  Username <span className="font-normal text-muted-foreground">(optional)</span>
                </FieldLabel>
                <Input
                  id="create-admin-username"
                  type="text"
                  placeholder="alex"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="create-admin-email">Email</FieldLabel>
                <Input
                  id="create-admin-email"
                  type="email"
                  required
                  placeholder="admin@example.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="create-admin-password">Password</FieldLabel>
                <Input
                  id="create-admin-password"
                  type="password"
                  required
                  minLength={8}
                  placeholder="At least 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </Field>
              <DialogFooter className="pt-2">
                <DialogClose>Cancel</DialogClose>
                <Button type="submit" isDisabled={creating}>
                  {creating ? "Creating..." : "Create Admin"}
                </Button>
              </DialogFooter>
            </form>
          </Dialog>
        </DialogTrigger>
      </header>

      <section className="grid gap-4 sm:grid-cols-4">
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Total Accounts</span>
              <UsersIcon className="size-4 text-primary" />
            </CardTitle>
            <CardDescription className="text-2xl font-semibold text-foreground tabular-nums">
              {users.length}
            </CardDescription>
          </CardHeader>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Approved Admins</span>
              <ShieldCheckIcon className="size-4 text-primary" />
            </CardTitle>
            <CardDescription className="text-2xl font-semibold text-foreground tabular-nums">
              {approvedCount}
            </CardDescription>
          </CardHeader>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-sm text-muted-foreground">
              <span>App Users</span>
              <UsersIcon className="size-4 text-primary" />
            </CardTitle>
            <CardDescription className="text-2xl font-semibold text-foreground tabular-nums">
              {appUserCount}
            </CardDescription>
          </CardHeader>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Pending Approval</span>
              <WarningIcon className="size-4 text-primary" />
            </CardTitle>
            <CardDescription className="text-2xl font-semibold text-foreground tabular-nums">
              {pendingCount}
            </CardDescription>
          </CardHeader>
        </Card>
      </section>

      {errorMsg ? (
        <Alert variant="destructive">
          <XCircleIcon />
          <AlertTitle>Action Failed</AlertTitle>
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      ) : null}

      {feedback ? (
        <Alert>
          <CheckCircleIcon className="text-primary" />
          <AlertTitle>Updated</AlertTitle>
          <AlertDescription>{feedback}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Accounts Directory</CardTitle>
          <CardDescription>
            Sort columns, filter pending registrations, toggle visible fields, and manage admin roles.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <LoadingScreen label="Loading accounts..." />
          ) : (
            <DataTable
              table={table}
              ariaLabel="Accounts directory"
              rowHeaderColumnId="name"
              emptyState={
                <span className="text-sm text-muted-foreground">
                  No user accounts match the current filter.
                </span>
              }
              toolbar={
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <InputGroup className="w-full sm:w-64">
                      <InputGroupAddon>
                        <MagnifyingGlassIcon />
                      </InputGroupAddon>
                      <InputGroupInput
                        type="search"
                        value={globalFilter}
                        onChange={(e) => setGlobalFilter(e.target.value)}
                        placeholder="Search name, email, username..."
                      />
                    </InputGroup>

                    <Select
                      aria-label="Filter users by status"
                      selectedKey={statusFilter}
                      onSelectionChange={(key) => {
                        if (key != null) {
                          setStatusFilter(String(key) as StatusFilter);
                          setPagination((p) => ({ ...p, pageIndex: 0 }));
                        }
                      }}
                      className="w-48"
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem id="all">{`All Statuses (${users.length})`}</SelectItem>
                        <SelectItem id="approved">{`Approved Admins (${approvedCount})`}</SelectItem>
                        <SelectItem id="app">{`App Users (${appUserCount})`}</SelectItem>
                        <SelectItem id="pending">{`Pending Approval (${pendingCount})`}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedRows.length > 0 ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          isDisabled={bulkBusy}
                          onPress={() => runBulkAction("approve")}
                        >
                          Approve ({selectedRows.length})
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          isDisabled={bulkBusy}
                          onPress={() => runBulkAction("revoke")}
                        >
                          Revoke ({selectedRows.length})
                        </Button>
                      </>
                    ) : null}

                    <DataTableViewOptions table={table} labels={COLUMN_LABELS} />

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onPress={() => void fetchUsers()}
                    >
                      <ArrowsClockwiseIcon />
                      Refresh
                    </Button>
                  </div>
                </>
              }
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
