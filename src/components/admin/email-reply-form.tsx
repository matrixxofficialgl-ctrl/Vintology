"use client";

import { useId } from "react";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { emailReplyAction } from "@/app/actions/email";

/** One text, two buttons. dir="auto" shows Urdu from right to left while typing. */
export function EmailReplyForm({ ticketId, replyId, seenEmailId, body, to }: { ticketId: string; replyId?: string; seenEmailId?: string; body?: string; to: string }) {
  const id = useId();
  return (
    <ActionForm action={emailReplyAction} resetOnSuccess={!replyId} className="grid gap-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      {replyId && <input type="hidden" name="replyId" value={replyId} />}
      {seenEmailId && <input type="hidden" name="seenEmailId" value={seenEmailId} />}
      <div>
        <label htmlFor={id} className="mb-1 block text-[13px] font-medium">Reply to <span className="break-all">{to}</span></label>
        <textarea id={id} name="body" dir="auto" required rows={replyId ? 14 : 8} maxLength={8000} defaultValue={body} aria-describedby={`${id}-error`} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-[15px] leading-6 focus:border-gold focus:outline-none" />
        <FieldError name="body" id={`${id}-error`} />
      </div>
      <div className="flex flex-wrap gap-3">
        <SubmitButton name="send" value="1" className="min-h-11">Approve and send</SubmitButton>
        <SubmitButton name="send" value="0" variant="outline" className="min-h-11">Save draft</SubmitButton>
      </div>
    </ActionForm>
  );
}
