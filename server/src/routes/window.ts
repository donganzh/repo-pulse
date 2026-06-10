import { z } from "zod";
import { AppError } from "../errors.js";
import type { DateWindow, RepoRef } from "../github/gateway.js";

const paramsSchema = z.object({
  owner: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,39}$/, "owner contains invalid characters"),
  repo: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,100}$/, "repo contains invalid characters"),
});

const querySchema = z.object({
  from: z.iso.date("from must be a YYYY-MM-DD date").optional(),
  to: z.iso.date("to must be a YYYY-MM-DD date").optional(),
});

const DAY_MS = 86_400_000;
const DEFAULT_WINDOW_DAYS = 30;

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function dayStart(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

export interface WindowOptions {
  maxWindowDays: number;
  now: () => Date;
}

export function parseRepoWindow(
  params: unknown,
  query: unknown,
  opts: WindowOptions,
): { ref: RepoRef; window: DateWindow } {
  const p = paramsSchema.safeParse(params);
  if (!p.success) {
    throw new AppError(
      400,
      "Invalid repository path",
      p.error.issues[0]?.message,
    );
  }
  const q = querySchema.safeParse(query);
  if (!q.success) {
    throw new AppError(
      400,
      "Invalid query",
      q.error.issues.map((i) => i.message).join("; "),
    );
  }

  const to = q.data.to ?? isoDay(opts.now());
  const from =
    q.data.from ??
    isoDay(
      new Date(dayStart(to).getTime() - (DEFAULT_WINDOW_DAYS - 1) * DAY_MS),
    );

  if (from > to) {
    throw new AppError(400, "Invalid query", "from must not be after to");
  }
  const spanDays =
    (dayStart(to).getTime() - dayStart(from).getTime()) / DAY_MS + 1;
  if (spanDays > opts.maxWindowDays) {
    throw new AppError(
      400,
      "Invalid query",
      `window spans ${spanDays} days; maximum is ${opts.maxWindowDays}`,
    );
  }

  return { ref: p.data, window: { from, to } };
}
