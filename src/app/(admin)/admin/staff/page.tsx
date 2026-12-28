import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { staffOverview } from "@/server/services/staff";
import { roleCreateAction, roleDeleteAction, roleResetAction, roleUpdateAction, staffRoleAction } from "@/app/actions/admin";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { PERMISSION_GROUPS, PERMISSIONS, type PermissionKey } from "@/domain/permissions";

export const metadata: Metadata = { title: "Staff & roles", robots: { index: false } };

type Overview = Awaited<ReturnType<typeof staffOverview>>;

export default function Page() {
  return (
    <Gate path="/admin/staff" permission="role.manage">
      {async (actor) => {
        const o = await staffOverview(actor);
        const staffRoles = o.roles.filter((r) => r.isStaff);
        const name = (key: string) => o.roles.find((r) => r.key === key)?.name ?? key;
        return (
          <div className="space-y-8">
            <PageHeader
              title="Staff & roles"
              description="Who works on Vintology and what each role can do. Changes apply on the person's next page load. You can't change your own access, and Super Admin always keeps every permission."
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <Card className="p-6">
                <h2 className="mb-4 text-xl font-semibold">Staff ({o.staff.length})</h2>
                {o.staff.length === 0 ? <p className="text-sm text-ink-4">No staff yet.</p> : (
                  <Table>
                    <thead><tr><Th>Person</Th><Th>Roles</Th></tr></thead>
                    <tbody>
                      {o.staff.map((u) => (
                        <tr key={u.id} className="align-top">
                          <Td>
                            <p className="font-medium">{u.name}</p>
                            <p className="text-[12px] text-ink-4">{u.email}{u.status !== "ACTIVE" && <> · <span className="text-danger">{u.status.toLowerCase()}</span></>}</p>
                          </Td>
                          <Td>
                            <div className="flex flex-wrap items-center gap-2">
                              {u.roles.map((r) => (
                                <span key={r.role.key} className="inline-flex items-center gap-1">
                                  <Badge tone={r.role.key.includes("admin") ? "ink" : "neutral"}>{r.role.name}</Badge>
                                  {u.id !== actor.userId && (
                                    <ActionButton action={staffRoleAction} fields={{ userId: u.id, role: r.role.key, grant: "0" }} variant="ghost" confirm={`Remove ${r.role.name} from ${u.name}?`}>
                                      <span aria-label={`Remove ${r.role.name}`}>×</span>
                                    </ActionButton>
                                  )}
                                </span>
                              ))}
                              {u.id === actor.userId && <span className="text-[12px] text-ink-4">(you)</span>}
                            </div>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Card>
              <Card className="h-fit p-6">
                <h2 className="mb-1 text-xl font-semibold">Give staff access</h2>
                <p className="mb-4 text-[13px] text-ink-4">The person needs a Vintology account with a verified email address.</p>
                <SimpleForm
                  action={staffRoleAction}
                  resetOnSuccess
                  submit="Grant role"
                  columns={1}
                  hidden={{ grant: "1" }}
                  fields={[
                    { name: "email", label: "Email address", type: "email", required: true },
                    { name: "role", label: "Role", type: "select", required: true, options: staffRoles.map((r) => ({ value: r.key, label: r.name })) },
                  ]}
                />
              </Card>
            </div>

            <section className="space-y-4">
              <h2 className="text-2xl font-semibold">Roles</h2>
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                {o.roles.map((r) => <RoleCard key={r.key} role={r} />)}
                <Card className="p-6">
                  <h3 className="text-lg font-semibold">New staff role</h3>
                  <p className="mb-4 text-[13px] text-ink-4">For example “Finance assistant” or “Catalogue editor”. Role management stays with Super Admin.</p>
                  <ActionForm action={roleCreateAction} resetOnSuccess className="space-y-4">
                    <NameFields />
                    <PermissionGrid grantable={o.grantable} selected={[]} />
                    <SubmitButton>Create role</SubmitButton>
                  </ActionForm>
                </Card>
              </div>
              <p className="text-[13px] text-ink-4">Built-in staff roles ({name("support")}, {name("moderator")}, {name("admin")}) can be edited and reset to their defaults but not deleted. Custom roles can be deleted once nobody holds them.</p>
            </section>
          </div>
        );

        function RoleCard({ role: r }: { role: Overview["roles"][number] }) {
          const differs = r.defaults && [...r.defaults].sort().join() !== [...r.permissions].sort().join();
          return (
            <Card className="p-6">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-semibold">{r.name}</h3>
                  <p className="text-[12px] text-ink-4">
                    {r.isSystem ? "Built in" : "Custom"} · {r.isStaff ? "staff" : "marketplace"} · {r._count.users} {r._count.users === 1 ? "person" : "people"}
                    {differs && <> · <span className="text-warning">changed from default</span></>}
                  </p>
                  {r.description && <p className="mt-1 text-sm text-ink-3">{r.description}</p>}
                </div>
                <div className="flex gap-2">
                  {r.editable && r.isSystem && differs && <ActionButton action={roleResetAction} fields={{ key: r.key }} variant="ghost" confirm={`Reset ${r.name} to its default permissions?`}>Reset</ActionButton>}
                  {r.deletable && <ActionButton action={roleDeleteAction} fields={{ key: r.key }} variant="ghost" confirm={`Delete the ${r.name} role?`}>Delete</ActionButton>}
                </div>
              </div>
              {r.editable ? (
                <ActionForm action={roleUpdateAction} className="space-y-4">
                  <input type="hidden" name="key" value={r.key} />
                  {r.isSystem ? <input type="hidden" name="name" value={r.name} /> : <NameFields name={r.name} description={r.description} />}
                  {r.isSystem && <input type="hidden" name="description" value={r.description ?? ""} />}
                  <PermissionGrid grantable={o.grantable} selected={r.permissions} />
                  <SubmitButton size="sm">Save {r.name}</SubmitButton>
                </ActionForm>
              ) : (
                <>
                  <p className="mb-2 text-[13px] text-ink-4">{r.key === "super_admin" ? "Always has every permission. Can't be edited." : "Comes with registration and store onboarding. Read-only."}</p>
                  <ul className="flex flex-wrap gap-1.5">{r.permissions.map((p) => <li key={p}><Badge>{PERMISSIONS[p]}</Badge></li>)}</ul>
                </>
              )}
            </Card>
          );
        }
      }}
    </Gate>
  );
}

function NameFields({ name, description }: { name?: string; description?: string | null }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="block text-sm">
        <span className="mb-1 block text-ink-3">Role name</span>
        <input name="name" required minLength={3} maxLength={40} defaultValue={name} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm focus:border-gold focus:outline-none" />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-ink-3">Description (optional)</span>
        <input name="description" maxLength={200} defaultValue={description ?? ""} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm focus:border-gold focus:outline-none" />
      </label>
    </div>
  );
}

function PermissionGrid({ grantable, selected }: { grantable: PermissionKey[]; selected: PermissionKey[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {PERMISSION_GROUPS.map((g) => (
        <fieldset key={g.title}>
          <legend className="mb-1.5 text-[12px] font-medium uppercase tracking-wide text-ink-4">{g.title}</legend>
          <div className="space-y-1">
            {g.keys.map((k) => {
              const allowed = grantable.includes(k);
              return (
                <label key={k} className={`tap flex items-center gap-2 text-sm ${allowed ? "" : "text-ink-4"}`} title={allowed ? undefined : "Reserved for Super Admin"}>
                  <input type="checkbox" name="perm" value={k} defaultChecked={selected.includes(k)} disabled={!allowed} className="h-4 w-4 shrink-0 accent-[var(--color-gold)]" />
                  <span>{PERMISSIONS[k]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
