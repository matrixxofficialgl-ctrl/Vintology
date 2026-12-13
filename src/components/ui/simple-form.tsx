"use client";

import { useId, type ReactNode } from "react";
import { ActionForm, FieldError, SubmitButton } from "./action-form";
import type { ActionResult } from "@/server/errors";
import { cn } from "@/lib/utils";

type Action = (prev: ActionResult<unknown> | null, fd: FormData) => Promise<ActionResult<unknown>>;

export type FieldSpec = {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "number" | "textarea" | "select" | "date" | "password" | "checkbox" | "url";
  required?: boolean;
  defaultValue?: string | number | boolean | null;
  options?: (string | { value: string; label: string })[];
  placeholder?: string;
  hint?: string;
  wide?: boolean;
  rows?: number;
  maxLength?: number;
};

const base = "w-full rounded-xl border border-line bg-white px-3 text-sm focus:border-gold focus:outline-none";

/** Declarative form for admin/seller/account settings. Server validates everything. */
export function SimpleForm({ action, fields, hidden = {}, submit = "Save", resetOnSuccess, className, columns = 2, footer }: { action: Action; fields: FieldSpec[]; hidden?: Record<string, string>; submit?: string; resetOnSuccess?: boolean; className?: string; columns?: 1 | 2; footer?: ReactNode }) {
  const uid = useId(); // unique per form, so several forms on one page don't share field ids
  return (
    <ActionForm action={action} resetOnSuccess={resetOnSuccess} className={cn("grid gap-4", columns === 2 && "sm:grid-cols-2", className)}>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {fields.map((f) => {
        const id = `${uid}-${f.name}`;
        const dv = f.defaultValue === null || f.defaultValue === undefined ? undefined : String(f.defaultValue);
        if (f.type === "checkbox")
          return (
            <label key={f.name} className={cn("flex items-center gap-2 text-sm", (f.wide || columns === 1) && "sm:col-span-2")}>
              <input type="checkbox" name={f.name} defaultChecked={!!f.defaultValue} className="h-4 w-4 accent-[var(--color-gold)]" /> {f.label}
            </label>
          );
        return (
          <div key={f.name} className={cn(f.wide && "sm:col-span-2")}>
            <label htmlFor={id} className="mb-1 block text-[13px] font-medium">
              {f.label}
              {!f.required && <span className="font-normal text-ink-4"> (optional)</span>}
            </label>
            {f.type === "textarea" ? (
              <textarea id={id} name={f.name} required={f.required} defaultValue={dv} rows={f.rows ?? 4} maxLength={f.maxLength} placeholder={f.placeholder} className={cn(base, "py-2")} />
            ) : f.type === "select" ? (
              <select id={id} name={f.name} required={f.required} defaultValue={dv} className={cn(base, "h-11")}>
                {f.options?.map((o) => (typeof o === "string" ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
              </select>
            ) : (
              <input id={id} name={f.name} type={f.type ?? "text"} required={f.required} defaultValue={dv} maxLength={f.maxLength} placeholder={f.placeholder} className={cn(base, "h-11")} step={f.type === "number" ? "any" : undefined} />
            )}
            {f.hint && <p className="mt-1 text-[12px] text-ink-4">{f.hint}</p>}
            <FieldError name={f.name} />
          </div>
        );
      })}
      <div className={cn("flex items-center gap-3", columns === 2 && "sm:col-span-2")}>
        <SubmitButton>{submit}</SubmitButton>
        {footer}
      </div>
    </ActionForm>
  );
}
