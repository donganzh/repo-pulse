import { fmtInt } from "../format";
import type { Insights } from "../types";
import { MetricBar } from "./MetricBar";

export function IssueClosers({ flow }: { flow: Insights["issue_flow"] }) {
  const rows = flow.top_closers;
  const max = rows.reduce((m, r) => Math.max(m, r.closed), 0);
  return (
    <section className="board closers">
      <h2 className="section-label">
        <span className="section-index">03</span> issue closers
      </h2>
      {rows.length === 0 ? (
        <p className="closers-empty">no issues closed by humans in window</p>
      ) : (
        <ol className="closers-list">
          {rows.map((c) => (
            <li key={c.login} className="closer">
              <span className="login">{c.login}</span>
              <span className="num closer-count">
                {fmtInt(c.closed)}
                <MetricBar value={c.closed} max={max} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
