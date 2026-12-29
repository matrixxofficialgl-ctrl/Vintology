"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, buttonClass } from "@/components/ui/primitives";
import { connectorKeyCreateAction } from "@/app/actions/admin";
import { CONNECTOR_KEY_DAYS, CONNECTOR_SCOPES, type ConnectorScope } from "@/domain/connector";

/** Creates a key and shows it once: only its hash is stored on the server. */
export function ConnectorKeyForm({ scopes }: { scopes: ConnectorScope[] }) {
  const [token, setToken] = useState<string | null>(null);
  const list = useRef<HTMLFieldSetElement>(null);
  const tick = (which: (s: ConnectorScope) => boolean) =>
    list.current?.querySelectorAll<HTMLInputElement>('input[name="scopes"]').forEach((b) => (b.checked = which(b.value as ConnectorScope)));
  if (token) return <NewKey token={token} onDone={() => setToken(null)} />;
  return (
    <ActionForm action={connectorKeyCreateAction} successToast={false} onSuccess={(d) => setToken((d as { token: string }).token)} className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="key-name">
          <Input id="key-name" name="name" required maxLength={60} placeholder="Muse" />
          <FieldError name="name" />
        </Field>
        <Field label="Lasts for" htmlFor="key-days">
          <Select id="key-days" name="days" defaultValue="90">
            {CONNECTOR_KEY_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}
          </Select>
          <FieldError name="days" />
        </Field>
      </div>
      <fieldset ref={list}>
        <legend className="mb-1 text-[13px] font-medium text-ink-2">This key may</legend>
        <div className="mb-2 mt-1 flex flex-wrap gap-2">
          <button type="button" className={buttonClass("outline", "sm", "min-h-11")} onClick={() => tick(() => true)}>Everything below</button>
          <button type="button" className={buttonClass("outline", "sm", "min-h-11")} onClick={() => tick((s) => !CONNECTOR_SCOPES[s].write)}>Only look, not change</button>
        </div>
        {scopes.map((s) => (
          <label key={s} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl py-2">
            <input type="checkbox" name="scopes" value={s} defaultChecked={!CONNECTOR_SCOPES[s].write} className="mt-0.5 h-5 w-5 shrink-0 accent-ink" />
            <span className="text-sm">
              <span className="block font-medium">{CONNECTOR_SCOPES[s].label}</span>
              <span className="block text-ink-3">{CONNECTOR_SCOPES[s].detail}</span>
            </span>
          </label>
        ))}
        <FieldError name="scopes" />
      </fieldset>
      <SubmitButton className="min-h-11">Create key</SubmitButton>
    </ActionForm>
  );
}

/** The only time a new key is visible. */
export function NewKey({ token, onDone }: { token: string; onDone: () => void }) {
  return (
    <div role="status" className="space-y-4">
      <p className="text-[15px]"><strong>Copy this key now.</strong> You won&apos;t be able to see it again.</p>
      <code className="block break-all rounded-xl border border-gold/40 bg-gold-wash p-4 font-mono text-sm">{token}</code>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={buttonClass("primary", "md", "min-h-11")} onClick={() => navigator.clipboard.writeText(token).then(() => toast.success("Key copied."), () => toast.error("Couldn't copy. Select the key and copy it by hand."))}>
          Copy key
        </button>
        <button type="button" className={buttonClass("outline", "md", "min-h-11")} onClick={onDone}>I&apos;ve saved it</button>
      </div>
    </div>
  );
}
