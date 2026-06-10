import { fmtInt } from "../format";
import type { Insights } from "../types";
import { MetricBar } from "./MetricBar";

export function WeeklyTrends({ trends }: { trends: Insights["trends"] }) {
  const weeks = trends.weekly;
  if (weeks.length < 2) return null; // a single bucket is not a trend
  const maxCommits = Math.max(...weeks.map((w) => w.commits));

  return (
    <section className="board trend-board" aria-label="Weekly cadence">
      <h2 className="section-label">
        <span className="section-index">04</span> weekly cadence
      </h2>
      <table className="board-table">
        <thead>
          <tr>
            <th scope="col">week of</th>
            <th scope="col">commits</th>
            <th scope="col" className="num">
              prs
            </th>
            <th scope="col" className="num">
              issues
            </th>
            <th scope="col" className="num">
              reviews
            </th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.start}>
              <td className="login">{week.start}</td>
              <td className="trend-commits">
                <span className="num primary-col">{fmtInt(week.commits)}</span>
                <MetricBar value={week.commits} max={maxCommits} />
              </td>
              <td className="num">{fmtInt(week.prs_merged)}</td>
              <td className="num">{fmtInt(week.issues_closed)}</td>
              <td className="num">{fmtInt(week.reviews)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
