import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import type { Actor } from "@/server/auth/actor";
import { can } from "@/server/auth/actor";
import type { PermissionKey as Permission } from "@/domain/permissions";
import { requirePageActor } from "@/server/auth/session";
import { PageSkeleton, Skeleton, TableSkeleton } from "@/components/ui/primitives";

type Render = (actor: Actor) => Promise<ReactNode> | ReactNode;

/**
 * Authenticated page body. Session reads happen inside Suspense (required by
 * Cache Components). Optional permission gate renders a 404 so admin and
 * seller routes don't reveal themselves to unauthorised users.
 */
export function Gate({ path, permission, fallback, children }: { path: string; permission?: Permission; fallback?: ReactNode; children: Render }) {
  return (
    <Suspense fallback={fallback ?? (path.startsWith("/admin") ? <AdminSkeleton /> : <PageSkeleton />)}>
      <Inner path={path} permission={permission} render={children} />
    </Suspense>
  );
}

function AdminSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="mb-8 h-10 w-72 max-w-full" />
      <TableSkeleton />
    </div>
  );
}

async function Inner({ path, permission, render }: { path: string; permission?: Permission; render: Render }) {
  const actor = await requirePageActor(path);
  if (permission && !can(actor, permission)) notFound();
  return <>{await render(actor)}</>;
}
