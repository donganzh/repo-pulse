import { fmtValue } from "../format";
import type { EvidenceItem, Insights, NarrativeResponse } from "../types";
import { ErrorNote } from "./ErrorNote";
import { NarrativeSkeleton } from "./Skeletons";

interface NarrativePanelProps {
  requested: boolean;
  pending: boolean;
  error: Error | null;
  data: NarrativeResponse | undefined;
  onGenerate: () => void;
}

export function NarrativePanel(props: NarrativePanelProps) {
  return (
    <aside className="narrative-panel" aria-label="Narrative">
      <h2 className="section-label">
        <span className="section-index">¶</span> narrative
      </h2>
      {!props.requested ? (
        <div className="narrative-idle">
          <p className="narrative-pitch">
            The model reads this window's numbers, argues one hypothesis, and
            cites every metric it leans on.
          </p>
          <button
            type="button"
            className="generate-btn"
            onClick={props.onGenerate}
          >
            generate narrative
          </button>
          <p className="cost-note">on demand — each run calls the LLM</p>
        </div>
      ) : props.pending ? (
        <NarrativeSkeleton />
      ) : props.error !== null ? (
        <div className="narrative-failed">
          <ErrorNote error={props.error} />
          <button
            type="button"
            className="generate-btn"
            onClick={props.onGenerate}
          >
            retry
          </button>
        </div>
      ) : props.data !== undefined ? (
        <NarrativeBody data={props.data} />
      ) : null}
    </aside>
  );
}

function NarrativeBody({ data }: { data: NarrativeResponse }) {
  return (
    <div className="narrative-body">
      <p className="narrative-prose">{data.narrative}</p>
      <div className="hypothesis">
        <h3 className="sub-label">hypothesis</h3>
        <p className="hypothesis-statement">{data.hypothesis.statement}</p>
        <ConfidenceMeter value={data.hypothesis.confidence} />
      </div>
      <div className="evidence">
        <h3 className="sub-label">fact-check</h3>
        <p className="evidence-caption">
          Every figure the model cited, verified against the data — ✓ matches; ≠
          flags a mismatch.
        </p>
        <table className="evidence-table">
          <thead>
            <tr>
              <th scope="col">claim</th>
              <th scope="col">source</th>
              <th scope="col" className="num">
                value
              </th>
            </tr>
          </thead>
          <tbody>
            {data.evidence.map((item) => (
              <EvidenceRow
                key={`${item.metric_path}:${item.claim}`}
                item={item}
                insights={data.insights}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ConfidenceMeter({ value }: { value: number }) {
  const clamped = Math.min(Math.max(value, 0), 1);
  const band =
    clamped < 0.4 ? "weak signal" : clamped < 0.65 ? "plausible" : "strong";
  return (
    <div className="confidence">
      <div className="confidence-scale" aria-hidden="true">
        <span
          className="confidence-fill"
          style={{ width: `${clamped * 100}%` }}
        />
        <span className="confidence-tick" style={{ left: "40%" }} />
        <span className="confidence-tick" style={{ left: "65%" }} />
      </div>
      <span className="confidence-readout">
        {clamped.toFixed(2)} · {band}
      </span>
    </div>
  );
}

function EvidenceRow({
  item,
  insights,
}: {
  item: EvidenceItem;
  insights: Insights;
}) {
  const resolved = resolveMetricPath(insights, item.metric_path);
  const matches = valuesMatch(item.value, resolved);
  return (
    <tr>
      <td className="ev-claim">{item.claim}</td>
      <td className="ev-source" title={item.metric_path}>
        {humanizeMetricPath(item.metric_path)}
      </td>
      <td className="num ev-value">
        {fmtValue(item.value)}
        {matches ? (
          <span className="ev-ok" title="matches the insights payload">
            ✓
          </span>
        ) : (
          <span className="ev-bad" title="differs from the insights payload">
            ≠ {fmtValue(resolved)}
          </span>
        )}
      </td>
    </tr>
  );
}

/**
 * Mirrors valuesMatch in server/src/llm/evidence.ts: the server certifies
 * evidence with 1% numeric tolerance (honest rounding), so the badge must
 * agree with its verdict — strict equality here flags server-approved values.
 */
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

/** Resolves paths like "pr_flow.p90_hours_to_merge" or "reviewers.top[0].reviews". */
function resolveMetricPath(insights: Insights, path: string): unknown {
  let current: unknown = insights;
  for (const part of path.split(".")) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)((?:\[\d+\])*)$/.exec(part);
    const key = match?.[1];
    if (key === undefined) return undefined;
    current = indexInto(current, key);
    for (const idx of (match?.[2] ?? "").matchAll(/\[(\d+)\]/g)) {
      current = Array.isArray(current) ? current[Number(idx[1])] : undefined;
    }
  }
  return current;
}

function indexInto(value: unknown, key: string): unknown {
  if (typeof value === "object" && value !== null && key in value) {
    return (value as Record<string, unknown>)[key];
  }
  return undefined;
}

const METRIC_AREA: Record<string, string> = {
  contributors: "contributors",
  reviewers: "reviewers",
  pr_flow: "PRs",
  issue_flow: "issues",
  stale: "stale",
  trends: "trends",
};
const METRIC_ENTITY: Record<string, string> = {
  contributors: "author",
  reviewers: "reviewer",
  issue_flow: "closer",
};
const METRIC_PRIMARY: Record<string, string> = {
  contributors: "commits",
  reviewers: "reviews",
  issue_flow: "closed",
};
const METRIC_FIELD: Record<string, string> = {
  total_commits: "total commits",
  total_authors: "authors",
  review_concentration: "concentration",
  total_reviews: "total reviews",
  merged_count: "merged",
  median_hours_to_merge: "median time to merge",
  p90_hours_to_merge: "p90 time to merge",
  closed_count: "closed",
  median_hours_to_close: "median time to close",
  open_prs: "open PRs",
  open_issues: "open issues",
  threshold_days: "stale threshold",
  additions: "additions",
  deletions: "deletions",
  active_days: "active days",
  approvals: "approvals",
  changes_requested: "changes requested",
  prs_reviewed: "PRs reviewed",
  bots: "bots",
  truncated: "truncated",
};

/**
 * Renders a raw metric_path as a human label for the fact-check "source" column,
 * e.g. "reviewers.top[0].reviews" → "reviewers · top reviewer". The exact path is
 * preserved in the cell's title attribute so traceability is not lost.
 */
function humanizeMetricPath(path: string): string {
  const segs = path.split(".");
  const root = segs[0] ?? "";
  const field = (s: string) => METRIC_FIELD[s] ?? s.replace(/_/g, " ");
  if (root === "meta") {
    return segs
      .slice(1)
      .map((s) => field(s.replace(/\[\d+\]/g, "")))
      .join(" · ");
  }
  const parts = [METRIC_AREA[root] ?? root];
  for (let i = 1; i < segs.length; i++) {
    const seg = segs[i];
    if (seg === undefined) continue;
    const bare = seg.replace(/\[\d+\]/g, "");
    if (bare === "top" || bare === "top_closers") {
      parts.push(`top ${METRIC_ENTITY[root] ?? "item"}`);
      if (segs[i + 1] === METRIC_PRIMARY[root]) i++;
      continue;
    }
    parts.push(field(bare));
  }
  return parts.join(" · ");
}
