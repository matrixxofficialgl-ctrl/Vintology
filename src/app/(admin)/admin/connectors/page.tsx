import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { can } from "@/server/auth/actor";
import { listConnectorKeys } from "@/server/services/connector";
import { connectorKeyRevokeAction } from "@/app/actions/admin";
import { ConnectorKeyForm } from "@/components/admin/connector-key-form";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { CONNECTOR_SCOPES, CONNECTOR_SCOPE_KEYS, isConnectorScope } from "@/domain/connector";
import { appUrl } from "@/lib/app-url";
import { formatDate, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Connectors", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/admin/connectors" permission="settings.manage">
      {async (actor) => {
        const keys = await listConnectorKeys(actor);
        const now = new Date();
        const scopes = CONNECTOR_SCOPE_KEYS.filter((s) => can(actor, CONNECTOR_SCOPES[s].permission));
        return (
          <>
            <PageHeader title="Connectors" description="Let Muse, Meta's AI agent, or another MCP-compatible agent help with admin work. Nothing can connect until you create a key." />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
              <Card className="p-5 sm:p-6">
                <h2 className="mb-4 text-2xl font-semibold">New key</h2>
                <ConnectorKeyForm scopes={scopes} />
              </Card>
              <Card className="p-5 sm:p-6">
                <h2 className="mb-4 text-2xl font-semibold">Connect Muse</h2>
                <ol className="list-decimal space-y-3 pl-5 text-sm leading-6">
                  <li>Choose “Everything below” to give Muse all the admin tools, or tick only what it needs. Create the key and copy it.</li>
                  <li>
                    Ask Muse to create a connector to this MCP server:
                    <code className="mt-1 block break-all rounded-lg bg-paper-2 px-3 py-2 font-mono text-[13px]">{appUrl()}/api/mcp</code>
                  </li>
                  <li>When Muse asks for the credential, enter <code className="font-mono text-[13px]">Bearer</code>, a space, then the key. Use its secure prompt, not the chat.</li>
                </ol>
                <p className="mt-4 border-t border-line pt-4 text-[13px] leading-5 text-ink-3">
                  What a key can read, including support conversations, is sent to the service you connect. Keys can never move money, change customer or staff accounts, or change settings, and they stop working if their creator loses access. Every call is in the audit log.
                </p>
              </Card>
            </div>

            <h2 className="mb-3 mt-10 text-2xl font-semibold">Keys</h2>
            {keys.length === 0 ? (
              <p className="text-[15px] text-ink-3">No keys yet.</p>
            ) : (
              <ul className="card divide-y divide-line">
                {keys.map((k) => {
                  const active = !k.revokedAt && k.expiresAt > now;
                  return (
                    <li key={k.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-medium">
                          <span className="break-words">{k.name}</span>
                          <span className="font-mono text-[12px] font-normal text-ink-3">…{k.hint}</span>
                          <Badge tone={active ? "success" : "neutral"}>{active ? "Active" : k.revokedAt ? "Revoked" : "Expired"}</Badge>
                        </p>
                        <p className="mt-1 text-[13px] text-ink-3">{k.scopes.filter(isConnectorScope).map((s) => CONNECTOR_SCOPES[s].label).join(", ")}</p>
                        <p className="text-[13px] text-ink-3">
                          By {k.createdBy.name} · {k.lastUsedAt ? `last used ${timeAgo(k.lastUsedAt)}` : "never used"}{active && ` · expires ${formatDate(k.expiresAt)}`}
                        </p>
                      </div>
                      {active && <ActionButton action={connectorKeyRevokeAction} fields={{ id: k.id }} variant="danger" size="md" confirm={`Revoke “${k.name}”? Anything using it stops working right away.`}>Revoke</ActionButton>}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        );
      }}
    </Gate>
  );
}
