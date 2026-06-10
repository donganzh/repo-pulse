import type { Insights } from "../insights/compute.js";
import type { Narrative } from "./narrator.js";

export interface EvidenceIssue {
  index: number;
  metric_path: string;
  problem: string;
}

const PATH_SEGMENT_RE = /^[A-Za-z0-9_]+(\[\d+\])?$/;

function resolvePath(root: unknown, path: string): unknown {
  let current: unknown = root;
  for (const segment of path.split(".")) {
    if (!PATH_SEGMENT_RE.test(segment)) return undefined;
    const bracket = segment.indexOf("[");
    const key = bracket === -1 ? segment : segment.slice(0, bracket);
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
    if (bracket !== -1) {
      const idx = Number(segment.slice(bracket + 1, -1));
      if (!Array.isArray(current)) return undefined;
      current = current[idx];
    }
  }
  return current;
}

function valuesMatch(
  cited: number | string | boolean | null,
  actual: unknown,
): boolean {
  if (cited === null) return actual === null;
  if (typeof cited === "string") return actual === cited;
  if (typeof cited === "boolean") return actual === cited;
  if (typeof actual !== "number") return false;
  const tolerance = Math.max(Math.abs(actual) * 0.01, 0.01);
  return Math.abs(actual - cited) <= tolerance;
}

/**
 * Every evidence item must point at a real scalar in the insights payload
 * and cite its value faithfully — the guardrail that stops the model from
 * inventing numbers.
 */
export function validateEvidence(
  narrative: Narrative,
  insights: Insights,
): EvidenceIssue[] {
  const issues: EvidenceIssue[] = [];
  narrative.evidence.forEach((item, index) => {
    const actual = resolvePath(insights, item.metric_path);
    if (actual === undefined) {
      issues.push({
        index,
        metric_path: item.metric_path,
        problem: "path does not exist in the insights payload",
      });
      return;
    }
    if (typeof actual === "object" && actual !== null) {
      issues.push({
        index,
        metric_path: item.metric_path,
        problem: "path must point to a scalar value, not an object or array",
      });
      return;
    }
    if (!valuesMatch(item.value, actual)) {
      issues.push({
        index,
        metric_path: item.metric_path,
        problem: `cited value ${JSON.stringify(item.value)} does not match actual ${JSON.stringify(actual)}`,
      });
    }
  });
  return issues;
}

export function formatIssues(issues: EvidenceIssue[]): string {
  return issues
    .map((i) => `evidence[${i.index}] (${i.metric_path}): ${i.problem}`)
    .join("; ");
}
