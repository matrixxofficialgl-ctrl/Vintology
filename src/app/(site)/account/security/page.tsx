import type { Metadata } from "next";
import { Monitor } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { listSessions } from "@/server/services/auth";
import { db } from "@/server/db";
import Link from "@/components/ui/link";
import { getSession } from "@/server/auth/session";
import { changePasswordAction, revokeSessionAction } from "@/app/actions/auth";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Security", robots: { index: false } };

function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${br} on ${os}`;
}

export default function SecurityPage() {
  return (
    <Gate path="/account/security">
      {async (actor) => {
        const [sessions, current, account] = await Promise.all([
          listSessions(actor),
          getSession(),
          db.user.findUnique({ where: { id: actor.userId }, select: { passwordHash: true, oauthAccounts: { select: { provider: true } } } }),
        ]);
        const hasPassword = !!account?.passwordHash;
        return (
          <div className="space-y-6">
            <PageHeader title="Security" />
            <Card className="p-6">
              <h2 className="mb-4 text-2xl font-semibold">{hasPassword ? "Change password" : "Set a password"}</h2>
              {!hasPassword ? (
                <p className="max-w-md text-sm text-ink-3">
                  You sign in with Google, so there is no password to change yet. To add one, use{" "}
                  <Link href="/forgot-password" className="font-medium text-gold-ink underline">Forgot password</Link>{" "}
                  and follow the reset link we email you — you can then sign in either way.
                </p>
              ) : (
              <SimpleForm
                action={changePasswordAction}
                resetOnSuccess
                submit="Update password"
                columns={1}
                className="max-w-md"
                fields={[
                  { name: "current", label: "Current password", type: "password", required: true },
                  { name: "password", label: "New password", type: "password", required: true, hint: "At least 10 characters with letters and a number or symbol." },
                  { name: "confirm", label: "Confirm new password", type: "password", required: true },
                ]}
              />
              )}
            </Card>
            <Card className="p-6">
              <h2 className="mb-4 text-2xl font-semibold">Signed-in devices</h2>
              <ul className="divide-y divide-line">
                {sessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span className="flex items-center gap-3">
                      <Monitor className="h-5 w-5 text-ink-4" />
                      <span>
                        <span className="font-medium">{device(s.userAgent)}</span> {s.id === current?.id && <Badge tone="success">This device</Badge>}
                        <span className="block text-[12px] text-ink-4">Active {timeAgo(s.lastSeenAt)}{s.ip ? ` · ${s.ip}` : ""}</span>
                      </span>
                    </span>
                    {s.id !== current?.id && <ActionButton action={revokeSessionAction} fields={{ sessionId: s.id }} variant="ghost">Sign out</ActionButton>}
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="p-6 text-sm text-ink-3">
              <h2 className="mb-2 text-2xl font-semibold text-ink">Two-factor authentication</h2>
              Two-factor sign-in (authenticator app or SMS) is on our roadmap. Your account is protected by strong password hashing, lockout after repeated failures and device sign-out.
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}
