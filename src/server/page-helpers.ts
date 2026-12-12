import "server-only";
import { notFound } from "next/navigation";
import { AppError } from "./errors";

/** Map service-level NOT_FOUND / FORBIDDEN to a 404 page (never leak existence). */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }
}
