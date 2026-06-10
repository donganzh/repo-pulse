import { type FormEvent, useState } from "react";
import type { RepoWindow } from "../api";

const SLUG_PATTERN = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

export function Header({ onLoad }: { onLoad: (target: RepoWindow) => void }) {
  const [slug, setSlug] = useState("");
  const [from, setFrom] = useState(() => isoDaysAgo(30));
  const [to, setTo] = useState(() => isoDaysAgo(0));
  const [problem, setProblem] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const match = SLUG_PATTERN.exec(slug.trim());
    const owner = match?.[1];
    const repo = match?.[2];
    if (owner === undefined || repo === undefined) {
      setProblem("Repository must be owner/repo, e.g. vitejs/vite");
      return;
    }
    if (from === "" || to === "") {
      setProblem("Pick both dates");
      return;
    }
    if (from > to) {
      setProblem("“from” must be on or before “to”");
      return;
    }
    setProblem(null);
    onLoad({ owner, repo, from, to });
  }

  return (
    <header className="masthead">
      <div className="masthead-row">
        <h1 className="brand">
          repo<span className="brand-mark">·</span>pulse
        </h1>
        <p className="tagline">collaboration telemetry — every claim cited</p>
      </div>
      <form className="controls" onSubmit={submit}>
        <label className="field field-repo">
          <span className="field-label">repository</span>
          <input
            name="repo"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="owner/repo"
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span className="field-label">from</span>
          <input
            type="date"
            name="from"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">to</span>
          <input
            type="date"
            name="to"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <button type="submit" className="load-btn">
          scan
        </button>
      </form>
      {problem !== null && (
        <p className="form-problem" role="alert">
          {problem}
        </p>
      )}
    </header>
  );
}
