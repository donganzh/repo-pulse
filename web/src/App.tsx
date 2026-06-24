import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchInsights, fetchNarrative, type RepoWindow } from "./api";
import { DataQuality } from "./components/DataQuality";
import { ErrorNote } from "./components/ErrorNote";
import { Header } from "./components/Header";
import { IssueClosers } from "./components/IssueClosers";
import { Leaderboards } from "./components/Leaderboards";
import { NarrativePanel } from "./components/NarrativePanel";
import { InsightsSkeleton } from "./components/Skeletons";
import { StatStrip } from "./components/StatStrip";
import { WeeklyTrends } from "./components/WeeklyTrends";
import type { Insights } from "./types";

export function App() {
  const [target, setTarget] = useState<RepoWindow | null>(null);

  return (
    <div className="page">
      <Header onLoad={setTarget} />
      {target === null ? (
        <Intro />
      ) : (
        <Dashboard
          key={`${target.owner}/${target.repo}@${target.from}..${target.to}`}
          target={target}
        />
      )}
    </div>
  );
}

function Dashboard({ target }: { target: RepoWindow }) {
  const [narrativeOn, setNarrativeOn] = useState(false);

  const insights = useQuery({
    queryKey: ["insights", target],
    queryFn: () => fetchInsights(target),
  });

  const narrative = useQuery({
    queryKey: ["narrative", target],
    queryFn: () => fetchNarrative(target),
    enabled: narrativeOn,
    staleTime: Number.POSITIVE_INFINITY,
  });

  const generate = () => {
    if (narrativeOn) {
      void narrative.refetch();
    } else {
      setNarrativeOn(true);
    }
  };

  return (
    <main className="layout">
      <section className="insights" aria-label="Insights">
        <p className="folio">
          <strong>
            <a
              href={`https://github.com/${target.owner}/${target.repo}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {target.owner}/{target.repo}
            </a>
          </strong>
          <span>
            {target.from} → {target.to}
          </span>
        </p>
        {insights.isPending ? (
          <InsightsSkeleton />
        ) : insights.isError ? (
          <ErrorNote error={insights.error} />
        ) : isEmptyWindow(insights.data) ? (
          <EmptyWindow data={insights.data} />
        ) : (
          <>
            <StatStrip data={insights.data} />
            <Leaderboards data={insights.data} />
            <IssueClosers flow={insights.data.issue_flow} />
            <WeeklyTrends trends={insights.data.trends} />
            <DataQuality meta={insights.data.meta} />
          </>
        )}
      </section>
      <NarrativePanel
        requested={narrativeOn}
        pending={narrativeOn && (narrative.isPending || narrative.isFetching)}
        error={narrative.error}
        data={narrative.data}
        onGenerate={generate}
      />
    </main>
  );
}

function isEmptyWindow(data: Insights): boolean {
  return (
    data.contributors.total_commits === 0 &&
    data.reviewers.total_reviews === 0 &&
    data.pr_flow.merged_count === 0 &&
    data.issue_flow.closed_count === 0
  );
}

function Intro() {
  return (
    <main className="intro">
      <p className="intro-mark" aria-hidden="true">
        &gt;_
      </p>
      <p className="intro-line">
        Point it at a repository to chart who ships, who reviews, and how fast
        work moves.
      </p>
      <p className="intro-hint">
        try <code>vitejs/vite</code> or <code>fastify/fastify</code> over the
        default 30-day window
      </p>
    </main>
  );
}

function EmptyWindow({ data }: { data: Insights }) {
  return (
    <div className="empty-window">
      <p className="empty-title">A quiet window.</p>
      <p className="empty-detail">
        No commits, merged PRs, closed issues or submitted reviews in{" "}
        <strong>{data.repo}</strong> between {data.period.from} and{" "}
        {data.period.to}. Widen the dates and load again.
      </p>
    </div>
  );
}
