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
        <table className="board-table">
          <thead>
            <tr>
              <th scope="col">login</th>
              <th scope="col" className="num primary-col">
                closed
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.login}>
                <td className="login">
                  <a
                    href={`https://github.com/${c.login}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {c.login}
                  </a>
                </td>
                <td className="num primary-col">
                  {fmtInt(c.closed)}
                  <MetricBar value={c.closed} max={max} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
