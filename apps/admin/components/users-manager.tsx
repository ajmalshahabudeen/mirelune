"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircleIcon,
  TrashIcon,
  UserPlusIcon,
  UsersIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Input } from "@workspace/ui/components/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table";
import { LoadingScreen } from "@/components/loading-screen";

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

export function UsersManager() {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  async function runUserAction(
    action: "approve" | "revoke" | "delete",
    userId: string,
  ) {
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
      setFeedback(
        action === "approve"
          ? "User approved and granted administrator access."
          : action === "revoke"
            ? "User access revoked."
            : "User account removed.",
      );
      await fetchUsers();
    } finally {
      setBusyId(null);
    }
  }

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
      setFeedback("Administrator account created and active.");
      await fetchUsers();
    } finally {
      setCreating(false);
    }
  }

  const pendingCount = users.filter((u) => u.banned || u.role !== "admin").length;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10 text-foreground">
      <header className="flex flex-col gap-2 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
            Access Control
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Users &amp; Admin Approvals
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Approve pending sign-ups into the admin role or directly create administrator accounts.
          </p>
        </div>
        <Badge variant={pendingCount > 0 ? "secondary" : "default"}>
          {pendingCount} Pending Approval
        </Badge>
      </header>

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
          <CardTitle className="flex items-center gap-2 text-lg">
            <UserPlusIcon className="text-primary" />
            Create Administrator
          </CardTitle>
          <CardDescription>
            Add an already-approved admin directly without waiting for a self-registration request.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateAdmin} className="grid gap-3 sm:grid-cols-5">
            <Input
              type="text"
              required
              placeholder="Full Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Input
              type="text"
              placeholder="Username (optional)"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
            />
            <Input
              type="email"
              required
              placeholder="Email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
            <Input
              type="password"
              required
              minLength={8}
              placeholder="Password (8+ chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <Button type="submit" isDisabled={creating}>
              <UserPlusIcon />
              {creating ? "Adding..." : "Add Admin"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <UsersIcon className="text-primary" />
            Accounts ({users.length})
          </CardTitle>
          <CardDescription>Manage admin privileges and account approvals</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <LoadingScreen label="Loading accounts..." />
          ) : (
            <Table aria-label="Registered accounts">
              <TableHeader>
                <TableHead id="user" isRowHeader>
                  User
                </TableHead>
                <TableHead id="username">Username</TableHead>
                <TableHead id="role">Role</TableHead>
                <TableHead id="status">Status</TableHead>
                <TableHead id="actions" className="text-right">
                  Actions
                </TableHead>
              </TableHeader>
              <TableBody
                renderEmptyState={() => (
                  <span className="text-sm text-muted-foreground">No users found.</span>
                )}
              >
                {users.map((u) => {
                  const isSelf = u.id === currentUserId;
                  const isPending = u.banned || u.role !== "admin";
                  return (
                    <TableRow key={u.id} id={u.id}>
                      <TableCell>
                        <div className="flex items-center gap-2 font-medium">
                          <span>{u.name}</span>
                          {isSelf ? <Badge variant="secondary">You</Badge> : null}
                        </div>
                        <p className="text-xs text-muted-foreground">{u.email}</p>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {u.username || "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono">
                          {u.role || "user"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={isPending ? "secondary" : "default"}>
                          {isPending ? u.banReason || "Pending Approval" : "Approved Admin"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-2">
                          {isPending ? (
                            <Button
                              type="button"
                              size="xs"
                              isDisabled={busyId === u.id}
                              onPress={() => runUserAction("approve", u.id)}
                            >
                              Approve &amp; Grant Admin
                            </Button>
                          ) : !isSelf ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              isDisabled={busyId === u.id}
                              onPress={() => runUserAction("revoke", u.id)}
                            >
                              Revoke
                            </Button>
                          ) : null}

                          {!isSelf ? (
                            <Button
                              type="button"
                              variant="destructive"
                              size="xs"
                              isDisabled={busyId === u.id}
                              onPress={() => runUserAction("delete", u.id)}
                            >
                              <TrashIcon />
                              Delete
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
