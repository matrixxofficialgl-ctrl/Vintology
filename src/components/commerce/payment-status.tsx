"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { retryPaymentAction } from "@/app/actions/shop";

/** Re-checks the payment while the buyer waits (the server asks the gateway, not the browser). */
export function PaymentPoll({ everyMs = 6000, maxTries = 20 }: { everyMs?: number; maxTries?: number }) {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => {
      if (++n > maxTries || document.hidden) return;
      router.refresh();
    }, everyMs);
    return () => clearInterval(t);
  }, [router, everyMs, maxTries]);
  return null;
}

export function RetryPaymentButton({ orderId, label = "Try payment again" }: { orderId: string; label?: string }) {
  return (
    <ActionForm action={retryPaymentAction} successToast={false}>
      <input type="hidden" name="orderId" value={orderId} />
      <SubmitButton pendingText="Opening secure checkout…">{label}</SubmitButton>
    </ActionForm>
  );
}
