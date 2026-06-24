import { fmtInt } from "../format";
import type { Insights } from "../types";
import { MetricBar } from "./MetricBar";

export function Leaderboards({ data }: { data: Insights }) {
  return (
    <div className="leaderboards">
      <ContributorsTable data={data} />
      <ReviewersTable data={data} />
    </div>
  );
}

function ContributorsTable({ data }: { data: Insights }) {
  const rows = data.contributors.top;
  const max = rows.reduce((m, r) => Math.max(m, r.commits), 0);
  return (
    <section className="board">
      <h2 className="section-label">
        <span className="section-index">01</span> contributors
      </h2>
      <table className="board-table">
        <thead>
          <tr>
            <th scope="col">login</th>
            <th scope="col" className="num primary-col">
              commits
            </th>
            <th scope="col" className="num">
              +
            </th>
            <th scope="col" className="num">
              −
            </th>
            <th scope="col" className="num">
              days
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className="board-empty" colSpan={5}>
                no commits in window
              </td>
            </tr>
          )}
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
                {fmtInt(c.commits)}
                <MetricBar value={c.commits} max={max} />
              </td>
              <td className="num delta-add">+{fmtInt(c.additions)}</td>
              <td className="num delta-del">−{fmtInt(c.deletions)}</td>
              <td className="num">{fmtInt(c.active_days)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ReviewersTable({ data }: { data: Insights }) {
  const rows = data.reviewers.top;
  const max = rows.reduce((m, r) => Math.max(m, r.reviews), 0);
  return (
    <section className="board">
      <h2 className="section-label">
        <span className="section-index">02</span> reviewers
      </h2>
      <table className="board-table">
        <thead>
          <tr>
            <th scope="col">login</th>
            <th scope="col" className="num primary-col">
              reviews
            </th>
            <th scope="col" className="num">
              appr
            </th>
            <th scope="col" className="num">
              chg req
            </th>
            <th scope="col" className="num">
              PRs
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className="board-empty" colSpan={5}>
                no reviews in window
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.login}>
              <td className="login">
                <a
                  href={`https://github.com/${r.login}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {r.login}
                </a>
              </td>
              <td className="num primary-col">
                {fmtInt(r.reviews)}
                <MetricBar value={r.reviews} max={max} />
              </td>
              <td className="num">{fmtInt(r.approvals)}</td>
              <td className="num">{fmtInt(r.changes_requested)}</td>
              <td className="num">{fmtInt(r.prs_reviewed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
