import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { listUsers } from "@/server/services/admin";
import { userRoleAction, userStatusAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { ROLE_KEYS, type RoleKey } from "@/domain/permissions";
import { formatDate, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Users", robots: { index: false } };

export default function Page({ searchParams }: { searchParams: Promise<{ q?: string; role?: string }> }) {
  return (
    <Gate path="/admin/users" permission="user.manage">
      {async (actor) => {
        const sp = await searchParams;
        const role = ROLE_KEYS.includes(sp.role as RoleKey) ? (sp.role as RoleKey) : undefined;
        const rows = await listUsers(actor, sp.q?.slice(0, 80), role);
        const canRoles = actor.permissions.has("role.manage");
        return (
          <>
            <PageHeader title="Users" />
            <form className="mb-4 flex flex-wrap gap-2">
              <input name="q" type="search" aria-label="Search users by name or email" defaultValue={sp.q} placeholder="Name or email" className="h-10 rounded-full border border-line bg-white px-4 text-sm" />
              <select name="role" aria-label="Role" defaultValue={role ?? ""} className="h-10 rounded-full border border-line bg-white px-3 text-sm">
                <option value="">All roles</option>
                {ROLE_KEYS.map((r) => <option key={r} value={r}>{r.replace("_", " ")}</option>)}
              </select>
              <button className="h-10 rounded-full bg-ink px-5 text-sm text-paper">Filter</button>
            </form>
            <Table>
              <thead><tr><Th>User</Th><Th>Roles</Th><Th>Status</Th><Th>Last login</Th><Th /></tr></thead>
              <tbody>
                {rows.map((u) => {
                  const roles = u.roles.map((r) => r.role.key);
                  return (
                    <tr key={u.id}>
                      <Td>{u.name}<p className="text-[12px] text-ink-4">{u.email} · joined {formatDate(u.createdAt)}{u.isDemo ? " · demo" : ""}</p></Td>
                      <Td><div className="flex flex-wrap gap-1">{roles.map((r) => <Badge key={r} tone={r.includes("admin") ? "ink" : "neutral"}>{r.replace("_", " ")}</Badge>)}</div></Td>
                      <Td><Badge tone={u.status === "ACTIVE" ? "success" : "danger"}>{u.status.toLowerCase()}</Badge></Td>
                      <Td className="text-[13px]">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : "never"}</Td>
                      <Td>
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {u.id !== actor.userId && (u.status === "ACTIVE"
                            ? <ActionButton action={userStatusAction} fields={{ userId: u.id, status: "SUSPENDED", reason: "Suspended by admin" }} confirm="Suspend this user? They will be signed out everywhere.">Suspend</ActionButton>
                            : <ActionButton action={userStatusAction} fields={{ userId: u.id, status: "ACTIVE" }}>Reactivate</ActionButton>)}
                          {canRoles && u.id !== actor.userId && (["support", "moderator", "admin"] as RoleKey[]).map((r) => (
                            <ActionButton key={r} action={userRoleAction} fields={{ userId: u.id, role: r, grant: roles.includes(r) ? "0" : "1" }} variant="ghost" confirm={`${roles.includes(r) ? "Remove" : "Grant"} ${r} role?`}>
                              {roles.includes(r) ? `− ${r}` : `+ ${r}`}
                            </ActionButton>
                          ))}
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </>
        );
      }}
    </Gate>
  );
}
