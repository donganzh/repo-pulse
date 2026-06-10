import type { Insights, NarrativeResponse, Problem } from "./types";

export interface RepoWindow {
  owner: string;
  repo: string;
  from: string;
  to: string;
}

export class ProblemError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title);
    this.name = "ProblemError";
  }
}

function isProblem(value: unknown): value is Problem {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { title?: unknown }).title === "string" &&
    typeof (value as { status?: unknown }).status === "number"
  );
}

function buildUrl(w: RepoWindow, resource: "insights" | "narrative"): string {
  const query = new URLSearchParams({ from: w.from, to: w.to });
  const owner = encodeURIComponent(w.owner);
  const repo = encodeURIComponent(w.repo);
  return `/api/v1/repos/${owner}/${repo}/${resource}?${query}`;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw new ProblemError(
      isProblem(body)
        ? body
        : { title: res.statusText || "Request failed", status: res.status },
    );
  }
  return (await res.json()) as T;
}

export function fetchInsights(w: RepoWindow): Promise<Insights> {
  return getJson(buildUrl(w, "insights"));
}

export function fetchNarrative(w: RepoWindow): Promise<NarrativeResponse> {
  return getJson(buildUrl(w, "narrative"));
}
