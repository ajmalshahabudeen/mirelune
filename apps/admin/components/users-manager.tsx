"use client";

import { useCallback, useEffect, useState } from "react";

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
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
      <header className="flex flex-col gap-2 border-b border-zinc-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">
            Access Control
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white">
            Users &amp; Admin Approvals
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Approve pending sign-ups into the admin role or directly create administrator accounts.
          </p>
        </div>
        <div className="text-xs">
          <span
            className={`rounded-full border px-3 py-1 font-medium ${
              pendingCount > 0
                ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
            }`}
          >
            {pendingCount} Pending Approval
          </span>
        </div>
      </header>

      {errorMsg ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {errorMsg}
        </div>
      ) : null}

      {feedback ? (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {feedback}
        </div>
      ) : null}

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
        <h2 className="text-lg font-semibold text-white">Create Administrator</h2>
        <p className="mt-1 text-xs text-zinc-400">
          Add an already-approved admin directly without waiting for a self-registration request.
        </p>

        <form onSubmit={handleCreateAdmin} className="mt-4 grid gap-3 sm:grid-cols-5">
          <input
            type="text"
            required
            placeholder="Full Name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500"
          />
          <input
            type="text"
            placeholder="Username (optional)"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500"
          />
          <input
            type="email"
            required
            placeholder="Email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Password (8+ chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500"
          />
          <button
            type="submit"
            disabled={creating}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {creating ? "Adding..." : "Add Admin"}
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
        <h2 className="text-lg font-semibold text-white">Accounts ({users.length})</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-xs uppercase text-zinc-500">
                <th className="py-2.5 pr-4">User</th>
                <th className="py-2.5 pr-4">Username</th>
                <th className="py-2.5 pr-4">Role</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-zinc-500">
                    Loading accounts...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-zinc-500">
                    No users found.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.id === currentUserId;
                  const isPending = u.banned || u.role !== "admin";
                  return (
                    <tr key={u.id} className="hover:bg-zinc-950/50">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-white">
                          {u.name} {isSelf ? <span className="text-xs text-emerald-400">(You)</span> : null}
                        </p>
                        <p className="text-xs text-zinc-400">{u.email}</p>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-zinc-400">
                        {u.username || "—"}
                      </td>
                      <td className="py-3 pr-4">
                        <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-200">
                          {u.role || "user"}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        {isPending ? (
                          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                            {u.banReason || "Pending Approval"}
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                            Approved Admin
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {isPending ? (
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() => runUserAction("approve", u.id)}
                              className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                            >
                              Approve &amp; Grant Admin
                            </button>
                          ) : !isSelf ? (
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() => runUserAction("revoke", u.id)}
                              className="rounded-lg border border-amber-500/40 px-3 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/10 disabled:opacity-50"
                            >
                              Revoke
                            </button>
                          ) : null}

                          {!isSelf ? (
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() => runUserAction("delete", u.id)}
                              className="rounded-lg border border-rose-500/40 px-3 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
                            >
                              Delete
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
