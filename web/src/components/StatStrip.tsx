import { fmtHours, fmtInt, fmtPct } from "../format";
import type { Insights } from "../types";

interface Stat {
  label: string;
  value: string;
  note: string;
}

export function StatStrip({ data }: { data: Insights }) {
  const { contributors, reviewers, pr_flow, issue_flow } = data;
  const stats: Stat[] = [
    {
      label: "merged PRs",
      value: fmtInt(pr_flow.merged_count),
      note: `${fmtInt(contributors.total_commits)} commits · ${fmtInt(contributors.total_authors)} authors`,
    },
    {
      label: "median merge (h)",
      value: fmtHours(pr_flow.median_hours_to_merge),
      note: "created → merged",
    },
    {
      label: "p90 merge (h)",
      value: fmtHours(pr_flow.p90_hours_to_merge),
      note: "slowest decile",
    },
    {
      label: "issues closed",
      value: fmtInt(issue_flow.closed_count),
      note: `median ${fmtHours(issue_flow.median_hours_to_close)} h to close`,
    },
    {
      label: "review concentration",
      value: fmtPct(reviewers.review_concentration),
      note: `top reviewer's share of ${fmtInt(reviewers.total_reviews)} reviews`,
    },
  ];

  return (
    <dl className="stat-strip">
      {stats.map((stat) => (
        <div className="stat" key={stat.label}>
          <dt className="stat-label">{stat.label}</dt>
          <dd className="stat-value">{stat.value}</dd>
          <dd className="stat-note">{stat.note}</dd>
        </div>
      ))}
    </dl>
  );
}
