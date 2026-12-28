"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/server/errors";
import { buttonClass } from "./primitives";
import { cn } from "@/lib/utils";

type Action = (prev: ActionResult<unknown> | null, fd: FormData) => Promise<ActionResult<unknown>>;

const ErrorsCtx = createContext<Record<string, string[]>>({});
export const useFieldError = (name: string) => useContext(ErrorsCtx)[name]?.[0];

/** Latest action result, for children that must react to a failed submit (e.g. resetting Turnstile). */
const ResultCtx = createContext<ActionResult<unknown> | null>(null);
export const useFormResult = () => useContext(ResultCtx);

/**
 * Progressive-enhancement form around a server action. Shows a toast with the
 * result, exposes field errors to <FieldError>, optionally resets or redirects.
 *
 * React resets a form after running its `action`, which wipes typed text when the
 * submit fails and puts selects back to the value they had before the save. So the
 * submit handler runs the action itself (React then skips the reset, and
 * useFormStatus still reports pending). Forms that should clear use `resetOnSuccess`.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess,
  successToast = true,
  redirectTo,
  onSuccess,
  onError,
  confirm,
  ...rest
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  successToast?: boolean;
  redirectTo?: string;
  onSuccess?: (data: unknown) => void;
  onError?: () => void;
  confirm?: string;
} & Omit<ComponentProps<"form">, "action" | "onSubmit" | "onError">) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      if (successToast && state.message) toast.success(state.message);
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.(state.data);
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    } else {
      toast.error(state.error);
      onError?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return (
    <ResultCtx value={state}>
    <ErrorsCtx value={state && !state.ok ? (state.fieldErrors ?? {}) : {}}>
      <form
        ref={ref}
        action={formAction}
        className={className}
        onSubmit={(e) => {
          e.preventDefault();
          if (confirm && !window.confirm(confirm)) return;
          const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
          startTransition(() => formAction(fd));
        }}
        {...rest}
      >
        {children}
      </form>
    </ErrorsCtx>
    </ResultCtx>
  );
}

export function FieldError({ name, id }: { name: string; id?: string }) {
  const err = useFieldError(name);
  return err ? (
    <p id={id ?? `${name}-error`} role="alert" className="mt-1 text-[13px] text-danger">
      {err}
    </p>
  ) : null;
}

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
  size = "md",
  className,
  disabled,
  ...props
}: ComponentProps<"button"> & { pendingText?: string; variant?: Parameters<typeof buttonClass>[0]; size?: Parameters<typeof buttonClass>[1] }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || disabled} className={buttonClass(variant, size, cn(className))} {...props}>
      {pending && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {pending ? (pendingText ?? children) : children}
    </button>
  );
}
