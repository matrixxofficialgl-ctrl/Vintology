import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { adminCategories } from "@/server/services/admin";
import { categoryAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Categories", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/admin/categories" permission="category.manage">
      {async (actor) => {
        const all = await adminCategories(actor);
        const ordered: typeof all = [];
        const walk = (p: string | null) => all.filter((c) => c.parentId === p).sort((a, b) => a.sortOrder - b.sortOrder).forEach((c) => { ordered.push(c); walk(c.id); });
        walk(null);
        const parents = all.filter((c) => c.depth < 2);
        return (
          <div className="space-y-6">
            <PageHeader title="Categories" description="Up to three levels. Deactivating hides a category from navigation and new listings." />
            <Card className="p-6">
              <h2 className="mb-4 text-xl font-semibold">Add a category</h2>
              <SimpleForm action={categoryAction} resetOnSuccess submit="Add category" fields={[
                { name: "name", label: "Name", required: true },
                { name: "parentId", label: "Parent", type: "select", options: [{ value: "", label: "Top level" }, ...parents.map((p) => ({ value: p.id, label: `${"— ".repeat(p.depth)}${p.name}` }))] },
                { name: "sortOrder", label: "Sort order", type: "number", defaultValue: 0 },
                { name: "isActive", label: "Active", type: "checkbox", defaultValue: true },
              ]} />
            </Card>
            <Card className="divide-y divide-line">
              {ordered.map((c) => (
                <details key={c.id} className="group p-3" style={{ paddingLeft: 12 + c.depth * 24 }}>
                  <summary className="flex cursor-pointer items-center gap-3 text-sm">
                    <span className="font-medium">{c.name}</span>
                    <span className="text-[12px] text-ink-4">/{c.slug} · {c._count.listings} listings · {c._count.children} sub</span>
                    {!c.isActive && <Badge>inactive</Badge>}
                  </summary>
                  <div className="mt-3 max-w-xl">
                    <SimpleForm action={categoryAction} hidden={{ id: c.id, parentId: c.parentId ?? "" }} fields={[
                      { name: "name", label: "Name", required: true, defaultValue: c.name },
                      { name: "sortOrder", label: "Sort order", type: "number", defaultValue: c.sortOrder },
                      { name: "isActive", label: "Active", type: "checkbox", defaultValue: c.isActive },
                    ]} />
                  </div>
                </details>
              ))}
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}
