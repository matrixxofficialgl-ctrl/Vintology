import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { ResetForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

type Props = { searchParams: Promise<{ token?: string }> };

export default function Page(props: Props) {
  return (
    <>
      <h1 className="text-4xl font-semibold">Choose a new password</h1>
      <p className="mb-8 mt-2 text-ink-3">Your reset link is valid for 30 minutes and can only be used once.</p>
      <Suspense fallback={<div className="h-40" />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: Props) {
  const { token } = await searchParams;
  if (!token || token.length < 20 || token.length > 100)
    return (
      <p className="rounded-xl bg-danger-wash p-4 text-sm text-danger">
        This link is invalid or incomplete. <Link href="/login" className="underline">Back to sign in</Link>
      </p>
    );
  return <ResetForm token={token} />;
}
