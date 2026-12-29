"use client";

import { useState } from "react";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { Field, Select } from "@/components/ui/primitives";
import { museKeyCreateAction } from "@/app/actions/chat";
import { NewKey } from "@/components/admin/connector-key-form";
import { MUSE_KEY_DAYS, MUSE_SCOPE_KEYS, MUSE_SCOPES } from "@/domain/connector";

export function MuseKeyForm() {
  const [token, setToken] = useState<string | null>(null);
  if (token) return <NewKey token={token} onDone={() => setToken(null)} />;
  return (
    <ActionForm action={museKeyCreateAction} successToast={false} onSuccess={(d) => setToken((d as { token: string }).token)} className="space-y-5">
      <fieldset>
        <legend className="mb-1 text-[13px] font-medium text-ink-2">Muse may</legend>
        {MUSE_SCOPE_KEYS.map((s) => (
          <label key={s} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl py-2">
            <input type="checkbox" name="scopes" value={s} defaultChecked className="mt-0.5 h-5 w-5 shrink-0 accent-ink" />
            <span className="min-w-0 text-sm"><span className="block">{MUSE_SCOPES[s]}</span><code className="block text-[12px] text-ink-3 [overflow-wrap:anywhere]">{s}</code></span>
          </label>
        ))}
        <FieldError name="scopes" />
      </fieldset>
      <Field label="Lasts for" htmlFor="muse-days">
        <Select id="muse-days" name="days" defaultValue="30">{MUSE_KEY_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</Select>
        <FieldError name="days" />
      </Field>
      <SubmitButton className="min-h-11">Create key for Muse</SubmitButton>
    </ActionForm>
  );
}
