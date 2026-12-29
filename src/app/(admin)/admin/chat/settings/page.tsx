import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { ChatHeader } from "@/components/admin/chat-header";
import { MuseKeyForm } from "@/components/admin/muse-key-form";
import { chatSettingAction, museKeyRevokeAction, museProposalAction } from "@/app/actions/chat";
import { can } from "@/server/auth/actor";
import { chatSettings } from "@/server/services/live-chat";
import { museOverview } from "@/server/services/muse-support";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, Card } from "@/components/ui/primitives";
import { isMuseScope, MUSE_SCOPE_KEYS, MUSE_SCOPES } from "@/domain/connector";
import { CHAT_TEMPLATES, MUSE_TEMPLATES } from "@/domain/live-chat";
import { appUrl } from "@/lib/app-url";
import { formatDate, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Live chat settings", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/admin/chat/settings" permission="support.handle">
      {async (actor) => {
        const owner = can(actor, "role.manage");
        const [s, m] = await Promise.all([chatSettings(), museOverview(actor)]);
        const now = new Date();
        return (
          <>
            <ChatHeader actor={actor} current="/admin/chat/settings" />
            {!owner && <p role="note" className="mb-6 text-[15px] text-ink-3">Only a Super Admin can change what is on this page.</p>}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Card className="space-y-6 p-5 sm:p-6">
                <h2 className="text-2xl font-semibold">Switches</h2>
                <Switch owner={owner} name="enabled" on={s.enabled} title="Live chat on the website" text={{ on: "Customers can chat with the AI and your team.", off: "Customers see the AI assistant without your team." }} confirm={s.enabled ? "Switch the live chat off? Chats that are going on stay in the list, but customers can't start new ones." : "Switch the live chat on for every visitor?"} />
                <Switch owner={owner} name="museSuspended" on={!s.museSuspended} invert title="Muse" text={{ on: "Muse can use its keys.", off: "Muse is suspended. All its keys are refused." }} confirm={s.museSuspended ? "Let Muse work again?" : undefined} />
                <Switch owner={owner} name="museTemplates" on={s.museTemplates} title="Standard answers by Muse" text={{ on: "Muse may send these without approval:", off: "Off: every reply by Muse needs approval. When on, Muse may send only these without it:" }} confirm={s.museTemplates ? undefined : "Let Muse send these standard answers without a person checking each one?"} after={MUSE_TEMPLATES.map((k) => CHAT_TEMPLATES[k].label).join(", ")} />
              </Card>

              <Card className="p-5 sm:p-6">
                <h2 className="mb-1 text-2xl font-semibold">Suggested changes to the AI&apos;s knowledge</h2>
                <p className="mb-4 text-sm text-ink-3">Accepted text is added to the facts in Email support, Settings. The AI repeats it to customers in chats and emails.</p>
                {m.proposals.length === 0 ? <p className="text-sm">No suggestions.</p> : (
                  <ul className="space-y-4">
                    {m.proposals.map((p) => (
                      <li key={p.id} className="rounded-xl bg-paper-2 p-4 text-sm">
                        <h3 dir="auto" className="font-semibold">{p.title}</h3>
                        <p dir="auto" className="mt-1 whitespace-pre-line break-words">{p.body}</p>
                        <p dir="auto" className="mt-1 break-words text-ink-3">Why: {p.reason}</p>
                        {owner && <div className="mt-3 flex flex-wrap gap-2"><ActionButton action={museProposalAction} fields={{ id: p.id, accept: "1" }} size="md" confirm="Let the AI tell customers this?">Accept</ActionButton><ActionButton action={museProposalAction} fields={{ id: p.id, accept: "0" }} variant="ghost" size="md">Reject</ActionButton></div>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="p-5 sm:p-6">
                <h2 className="mb-1 text-2xl font-semibold">Muse&apos;s access</h2>
                <p className="mb-4 text-sm text-ink-3">Muse has its own identity, not anyone&apos;s login. It can work on live chats and nothing else: no accounts, sellers, documents, payments or settings.</p>
                {owner ? <MuseKeyForm /> : <ul className="list-disc space-y-1 pl-5 text-sm">{MUSE_SCOPE_KEYS.map((k) => <li key={k}>{MUSE_SCOPES[k]}</li>)}</ul>}
              </Card>

              <div className="min-w-0 space-y-6">
                <Card className="p-5 sm:p-6">
                  <h2 className="mb-3 text-2xl font-semibold">Keys</h2>
                  {m.keys.length === 0 ? <p className="text-sm">No keys yet, so Muse can&apos;t connect.</p> : (
                    <ul className="divide-y divide-line">
                      {m.keys.map((k) => {
                        const active = !k.revokedAt && k.expiresAt > now;
                        return (
                          <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                            <div className="min-w-0">
                              <p className="flex items-center gap-2 font-medium"><span className="font-mono">…{k.hint}</span><Badge tone={active ? "success" : "neutral"}>{active ? "Active" : k.revokedAt ? "Revoked" : "Expired"}</Badge></p>
                              <p className="text-[13px] text-ink-3">{k.scopes.filter(isMuseScope).length} of {MUSE_SCOPE_KEYS.length} permissions, {k.lastUsedAt ? `last used ${timeAgo(k.lastUsedAt)}` : "never used"}, until {formatDate(k.expiresAt)}</p>
                            </div>
                            {active && owner && <ActionButton action={museKeyRevokeAction} fields={{ id: k.id }} variant="danger" size="md" confirm="Revoke this key? It stops working right away.">Revoke</ActionButton>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="mt-4 border-t border-line pt-4 text-sm">Address for Muse: <code className="font-mono text-[13px] [overflow-wrap:anywhere]">{appUrl()}/api/mcp</code>. Give Muse the key as a Bearer token in its secure prompt, never in a chat. Whatever Muse reads is sent to the service that runs it.</p>
                </Card>
                <Card className="p-5 sm:p-6">
                  <h2 className="mb-3 text-2xl font-semibold">What Muse did</h2>
                  {m.log.length === 0 ? <p className="text-sm">Nothing yet.</p> : (
                    <ol className="max-h-96 divide-y divide-line overflow-y-auto text-sm" tabIndex={0} aria-label="What Muse did">
                      {m.log.map((l) => {
                        const a = (l.after ?? {}) as { tool?: string; ok?: boolean };
                        return <li key={l.id} className="flex flex-wrap justify-between gap-x-4 py-2"><span className="[overflow-wrap:anywhere]">{(a.tool ?? l.action).replaceAll("_", " ")}{(a.ok === false || l.action === "muse.refused") && <span className="text-danger"> (refused)</span>}</span><time dateTime={l.createdAt.toISOString()} className="text-ink-3">{formatDate(l.createdAt, true)}</time></li>;
                      })}
                    </ol>
                  )}
                </Card>
              </div>
            </div>
          </>
        );
      }}
    </Gate>
  );
}

/** `invert`: the stored setting means the opposite of what the switch shows. */
function Switch({ owner, name, on, invert, title, text, after, confirm }: { owner: boolean; name: string; on: boolean; invert?: boolean; title: string; text: { on: string; off: string }; after?: string; confirm?: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 max-w-md">
        <h3 className="flex flex-wrap items-center gap-2 font-semibold">{title}<Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge></h3>
        <p className="mt-1 text-sm text-ink-3">{on ? text.on : text.off}{after && ` ${after}.`}</p>
      </div>
      {owner && <ActionButton action={chatSettingAction} fields={{ key: name, on: on === !!invert ? "1" : "0" }} variant={on ? "danger" : "primary"} size="md" confirm={confirm}>{on ? (invert ? "Suspend" : "Switch off") : (invert ? "Allow again" : "Switch on")}</ActionButton>}
    </div>
  );
}
