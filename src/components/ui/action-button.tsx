"use client";

import type { ReactNode } from "react";
import { ActionForm, SubmitButton } from "./action-form";
import type { ActionResult } from "@/server/errors";
import type { buttonClass } from "./primitives";

type Action = (prev: ActionResult<unknown> | null, fd: FormData) => Promise<ActionResult<unknown>>;

/** One-click server action with hidden fields. */
export function ActionButton({
  action,
  fields,
  children,
  confirm,
  variant = "outline",
  size = "sm",
  className,
  successToast = true,
}: {
  action: Action;
  fields: Record<string, string>;
  children: ReactNode;
  confirm?: string;
  variant?: Parameters<typeof buttonClass>[0];
  size?: Parameters<typeof buttonClass>[1];
  className?: string;
  successToast?: boolean;
}) {
  return (
    <ActionForm action={action} confirm={confirm} successToast={successToast} className="inline-block">
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SubmitButton variant={variant} size={size} className={className}>
        {children}
      </SubmitButton>
    </ActionForm>
  );
}
