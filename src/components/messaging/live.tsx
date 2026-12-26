"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { sendMessageAction, blockUserAction } from "@/app/actions/shop";

/** Subscribes to the conversation's SSE stream and refreshes on new messages. */
export function LiveRefresh({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  useEffect(() => {
    const es = new EventSource(`/api/conversations/${conversationId}/stream`);
    es.addEventListener("message", () => router.refresh());
    return () => es.close();
  }, [conversationId, router]);
  return null;
}

export function ScrollToBottom({ dep }: { dep: string | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  // Block body: scrollIntoView() returns a Promise in current Chrome; returning it from the
  // effect would make React call it as a cleanup function and crash the page.
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "end" });
  }, [dep]);
  return <div ref={ref} />;
}

export function Composer({ conversationId, disabled }: { conversationId: string; disabled?: boolean }) {
  return (
    <ActionForm action={sendMessageAction} successToast={false} resetOnSuccess className="flex items-end gap-2 border-t border-line p-3">
      <input type="hidden" name="conversationId" value={conversationId} />
      <label htmlFor="msg" className="sr-only">Message</label>
      <textarea
        id="msg"
        name="body"
        rows={1}
        required
        maxLength={2000}
        disabled={disabled}
        placeholder={disabled ? "You can't reply to this conversation." : "Write a message…"}
        className="max-h-40 min-h-11 flex-1 resize-y rounded-2xl border border-line bg-white px-4 py-2.5 text-sm"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <SubmitButton disabled={disabled} aria-label="Send" className="h-11 w-11 !px-0">
        <Send className="h-4 w-4" />
      </SubmitButton>
    </ActionForm>
  );
}

export function BlockToggle({ userId, blocked }: { userId: string; blocked: boolean }) {
  return (
    <ActionForm action={blockUserAction} confirm={blocked ? undefined : "Block this user? They won't be able to message you."}>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="blocked" value={blocked ? "0" : "1"} />
      <button className="text-[13px] text-ink-4 hover:text-danger">{blocked ? "Unblock" : "Block"}</button>
    </ActionForm>
  );
}
