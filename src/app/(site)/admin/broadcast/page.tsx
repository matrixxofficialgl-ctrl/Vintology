import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { broadcastAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { Card, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Broadcast", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/admin/broadcast" permission="marketing.manage">
      {() => (
        <>
          <PageHeader title="Broadcast notification" description="Sends an in-app notification to every active user. Use sparingly." />
          <Card className="max-w-2xl p-6">
            <SimpleForm action={broadcastAction} resetOnSuccess columns={1} submit="Send to all users" fields={[{ name: "title", label: "Title", required: true, maxLength: 100 }, { name: "body", label: "Message", type: "textarea", required: true, maxLength: 500 }]} />
          </Card>
        </>
      )}
    </Gate>
  );
}
