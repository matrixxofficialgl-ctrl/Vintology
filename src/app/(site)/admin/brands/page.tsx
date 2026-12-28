import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { adminBrands } from "@/server/services/brands";
import { brandActiveAction, brandDeleteAction, brandMergeAction, brandSaveAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, Card, PageHeader, Table, Td, Th } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Brands", robots: { index: false } };

export default function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  return (
    <Gate path="/admin/brands" permission="category.manage">
      {async (actor) => {
        const q = (await searchParams).q?.trim().slice(0, 60) || undefined;
        const [rows, all] = await Promise.all([adminBrands(actor, q), q ? adminBrands(actor) : null]);
        const options = (all ?? rows).map((b) => ({ value: b.id, label: `${b.name}${b.isActive ? "" : " (inactive)"} · ${b._count.listings}` }));
        return (
          <div className="space-y-6">
            <PageHeader
              title="Brands"
              description="Sellers pick a brand when listing; shoppers filter by it. Inactive brands are hidden from new listings and filters, but listings that already use them keep them."
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-6">
                <h2 className="mb-4 text-xl font-semibold">Add a brand</h2>
                <SimpleForm
                  action={brandSaveAction}
                  resetOnSuccess
                  submit="Add brand"
                  fields={[
                    { name: "name", label: "Name", required: true, maxLength: 60 },
                    { name: "slug", label: "URL name (optional)", placeholder: "made from the name", maxLength: 70 },
                  ]}
                />
              </Card>
              <Card className="p-6">
                <h2 className="mb-1 text-xl font-semibold">Merge duplicates</h2>
                <p className="mb-4 text-[13px] text-ink-4">Moves every listing to the brand you keep, then removes the duplicate. This can&apos;t be undone (it is recorded in the audit log).</p>
                <SimpleForm
                  action={brandMergeAction}
                  resetOnSuccess
                  submit="Merge brands"
                  fields={[
                    { name: "from", label: "Duplicate to remove", type: "select", required: true, options: [{ value: "", label: "Choose…" }, ...options] },
                    { name: "into", label: "Brand to keep", type: "select", required: true, options: [{ value: "", label: "Choose…" }, ...options] },
                  ]}
                />
              </Card>
            </div>

            <Card className="p-6">
              <form className="mb-4 flex gap-2" action="/admin/brands">
                <label htmlFor="brand-q" className="sr-only">Search brands</label>
                <input id="brand-q" name="q" defaultValue={q} placeholder="Search brands" className="h-10 w-full max-w-xs rounded-full border border-line bg-white px-4 text-sm focus:border-gold focus:outline-none" />
                <button className="h-10 rounded-full border border-line px-4 text-sm hover:bg-paper-2">Search</button>
                {q && <Link href="/admin/brands" className="self-center text-sm text-ink-3 underline">Clear</Link>}
              </form>
              {rows.length === 0 ? (
                <p className="text-sm text-ink-4">{q ? "No brands match." : "No brands yet."}</p>
              ) : (
                <Table>
                  <thead>
                    <tr><Th>Brand</Th><Th>URL name</Th><Th className="text-right">Listings</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr>
                  </thead>
                  <tbody>
                    {rows.map((b) => (
                      <tr key={b.id} className="align-top">
                        <Td>
                          <details>
                            <summary className="cursor-pointer font-medium">{b.name}</summary>
                            <div className="mt-3 max-w-md">
                              <SimpleForm
                                action={brandSaveAction}
                                hidden={{ id: b.id }}
                                submit="Save"
                                columns={1}
                                fields={[
                                  { name: "name", label: "Name", required: true, defaultValue: b.name, maxLength: 60 },
                                  { name: "slug", label: "URL name", defaultValue: b.slug, maxLength: 70, hint: "Changing it changes the brand's filter links." },
                                  { name: "isActive", label: "Active", type: "checkbox", defaultValue: b.isActive },
                                ]}
                              />
                            </div>
                          </details>
                        </Td>
                        <Td className="font-mono text-[12px]">{b.slug}</Td>
                        <Td className="text-right tabular-nums">{b._count.listings}</Td>
                        <Td>{b.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                        <Td className="text-right">
                          <div className="flex justify-end gap-2">
                            <ActionButton action={brandActiveAction} fields={{ id: b.id, active: b.isActive ? "0" : "1" }} variant="ghost">
                              {b.isActive ? "Deactivate" : "Activate"}
                            </ActionButton>
                            {b._count.listings === 0 && (
                              <ActionButton action={brandDeleteAction} fields={{ id: b.id }} variant="ghost" confirm={`Delete ${b.name}?`}>
                                Delete
                              </ActionButton>
                            )}
                          </div>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}
