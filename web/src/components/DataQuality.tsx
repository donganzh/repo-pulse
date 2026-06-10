import { fmtInt } from "../format";
import type { Insights } from "../types";

export function DataQuality({ meta }: { meta: Insights["meta"] }) {
  const notes: string[] = [];
  if (meta.truncated.commits) notes.push("commit list truncated at fetch cap");
  if (meta.truncated.pulls) notes.push("pull list truncated at fetch cap");
  if (meta.truncated.issues) notes.push("issue list truncated at fetch cap");
  if (meta.truncated.reviews) notes.push("review list truncated at fetch cap");
  if (meta.bots.commits > 0)
    notes.push(`${fmtInt(meta.bots.commits)} bot commits excluded`);
  if (meta.bots.reviews > 0)
    notes.push(`${fmtInt(meta.bots.reviews)} bot reviews excluded`);

  return (
    <footer className="data-quality">
      <span className="dq-meta">
        generated {meta.generated_at}
        {meta.default_branch !== null &&
          ` · default branch ${meta.default_branch}`}
      </span>
      {notes.length > 0 && (
        <span className="dq-flags">
          <span className="dq-dagger" aria-hidden="true">
            †
          </span>{" "}
          {notes.join(" · ")}
        </span>
      )}
    </footer>
  );
}
