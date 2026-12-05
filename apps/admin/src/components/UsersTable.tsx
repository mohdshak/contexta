"use client";

import { useMemo, useState } from "react";
import type { User } from "firebase/auth";
import {
  Ban,
  CheckCircle2,
  Coins,
  Crown,
  Monitor,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { deleteAdminUser, updateAdminUser } from "@/lib/client-api";
import type { AdminPlanId, AdminUserRecord } from "@/lib/types";

interface UsersTableProps {
  authUser: User;
  users: AdminUserRecord[];
  onChanged: () => Promise<void>;
}

type UserFilter = "all" | "paid" | "free" | "desktop";

const PLAN_BADGE: Record<AdminPlanId, string> = {
  free: "Free",
  plus: "Plus",
  pro: "Pro",
  max: "Max",
};

export function UsersTable({ authUser, users, onChanged }: UsersTableProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<UserFilter>("all");
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === "paid" && u.plan === "free") return false;
      if (filter === "free" && u.plan !== "free") return false;
      if (filter === "desktop" && !u.desktopOnline && !u.desktopConnected) return false;
      if (!q) return true;
      return u.email.toLowerCase().includes(q) || u.uid.toLowerCase().includes(q);
    });
  }, [users, search, filter]);

  async function runUserAction(uid: string, fn: () => Promise<unknown>) {
    setActionError(null);
    setBusyUid(uid);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyUid(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by email or Firebase UID..."
            className="w-full rounded-xl border border-slate-800 bg-slate-900/80 pl-10 pr-4 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-1 text-xs">
          {(
            [
              ["all", "All"],
              ["paid", "Paid"],
              ["free", "Free"],
              ["desktop", "Desktop Linked"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                filter === id
                  ? "bg-indigo-500 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {actionError}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400 bg-slate-950/60">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Credits</th>
              <th className="px-4 py-3">Desktop</th>
              <th className="px-4 py-3">Captures</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  No users match the current filter.
                </td>
              </tr>
            ) : (
              filtered.map((u) => {
                const isBusy = busyUid === u.uid;
                const isSelf = u.uid === authUser.uid;
                return (
                  <tr key={u.uid} className="hover:bg-white/[0.02] transition">
                    <td className="px-4 py-3">
                      <div className="font-medium text-white flex items-center gap-2">
                        <span>{u.email}</span>
                        {u.disabled && (
                          <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] text-rose-300">
                            Disabled
                          </span>
                        )}
                        {isSelf && (
                          <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] text-indigo-300">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {u.uid}
                        {u.stripeCustomerId ? ` · ${u.stripeCustomerId}` : ""}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      {u.plan !== "free" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                          <Crown className="h-3 w-3" />
                          {PLAN_BADGE[u.plan]}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-[11px] text-slate-300">
                          Free
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-slate-300">
                      <div className="flex items-center gap-1.5 font-medium text-white">
                        <Coins className="h-3 w-3 text-amber-400" />
                        <span>{u.totalCreditsRemaining.toLocaleString()}</span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {u.subscriptionCreditsRemaining.toLocaleString()} plan +{" "}
                        {u.topupCreditsRemaining.toLocaleString()} add-on
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      {u.desktopOnline ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-300">
                          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                          Online now
                        </span>
                      ) : u.desktopConnected ? (
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          <Monitor className="h-3.5 w-3.5 text-slate-400" />
                          Linked (idle)
                        </span>
                      ) : (
                        <span className="text-slate-500">Not connected</span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-slate-300">
                      {u.captureCount} <span className="text-slate-500">({u.activePersona})</span>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <select
                          disabled={isBusy}
                          value={u.plan}
                          onChange={(e) =>
                            void runUserAction(u.uid, () =>
                              updateAdminUser(authUser, u.uid, {
                                plan: e.target.value as AdminPlanId,
                              })
                            )
                          }
                          aria-label={`Select plan for ${u.email}`}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                        >
                          <option value="free">Free</option>
                          <option value="plus">Plus</option>
                          <option value="pro">Pro</option>
                          <option value="max">Max</option>
                        </select>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runUserAction(u.uid, () =>
                              updateAdminUser(authUser, u.uid, { addTopupCredits: 100 })
                            )
                          }
                          title="Grant +100 non-expiring add-on credits"
                          className="inline-flex items-center gap-0.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition"
                        >
                          <Plus className="h-3 w-3" />
                          100 cr
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runUserAction(u.uid, () =>
                              updateAdminUser(authUser, u.uid, { resetQuota: true })
                            )
                          }
                          title="Refill monthly plan credits"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-50 transition"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>

                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void runUserAction(u.uid, () =>
                                  updateAdminUser(authUser, u.uid, { disabled: !u.disabled })
                                )
                              }
                              title={u.disabled ? "Re-enable user" : "Disable user"}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-50 transition"
                            >
                              {u.disabled ? (
                                <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Ban className="h-3 w-3 text-amber-400" />
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Delete ${u.email} from Firebase Auth & Firestore?`
                                  )
                                ) {
                                  void runUserAction(u.uid, () =>
                                    deleteAdminUser(authUser, u.uid)
                                  );
                                }
                              }}
                              title="Delete account"
                              className="inline-flex items-center rounded-lg border border-rose-500/30 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/15 disabled:opacity-50 transition"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

