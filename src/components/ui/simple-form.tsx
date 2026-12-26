"use client";

import { useId, type ReactNode } from "react";
import { ActionForm, FieldError, SubmitButton, useFieldError } from "./action-form";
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
      {fields.map((f) => (
        <FormField key={f.name} f={f} id={`${uid}-${f.name}`} fullRow={!!f.wide || columns === 1} />
      ))}
      <div className={cn("flex items-center gap-3", columns === 2 && "sm:col-span-2")}>
        <SubmitButton>{submit}</SubmitButton>
        {footer}
      </div>
    </ActionForm>
  );
}

function FormField({ f, id, fullRow }: { f: FieldSpec; id: string; fullRow: boolean }) {
  const invalid = !!useFieldError(f.name);
  const dv = f.defaultValue === null || f.defaultValue === undefined ? undefined : String(f.defaultValue);
  if (f.type === "checkbox")
    return (
      <label className={cn("flex min-h-11 cursor-pointer items-center gap-2.5 text-sm", fullRow && "sm:col-span-2")}>
        <input type="checkbox" name={f.name} defaultChecked={!!f.defaultValue} className="h-5 w-5 shrink-0 accent-[var(--color-gold)]" /> {f.label}
      </label>
    );
  // read out the hint and any error together with the field
  const common = {
    id,
    name: f.name,
    required: f.required,
    defaultValue: dv,
    "aria-invalid": invalid || undefined,
    "aria-describedby": [f.hint && `${id}-hint`, invalid && `${id}-error`].filter(Boolean).join(" ") || undefined,
  };
  return (
    <div className={cn(f.wide && "sm:col-span-2")}>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium">
        {f.label}
        {!f.required && <span className="font-normal text-ink-4"> (optional)</span>}
      </label>
      {f.type === "textarea" ? (
        <textarea {...common} rows={f.rows ?? 4} maxLength={f.maxLength} placeholder={f.placeholder} className={cn(base, "py-2")} />
      ) : f.type === "select" ? (
        <select {...common} className={cn(base, "h-11")}>
          {f.options?.map((o) => (typeof o === "string" ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
        </select>
      ) : (
        <input {...common} type={f.type ?? "text"} maxLength={f.maxLength} placeholder={f.placeholder} className={cn(base, "h-11")} step={f.type === "number" ? "any" : undefined} />
      )}
      {f.hint && <p id={`${id}-hint`} className="mt-1 text-[12px] text-ink-4">{f.hint}</p>}
      <FieldError name={f.name} id={`${id}-error`} />
    </div>
  );
}
