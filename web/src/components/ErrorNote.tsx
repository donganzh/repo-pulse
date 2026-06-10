import { ProblemError } from "../api";

export function ErrorNote({ error }: { error: unknown }) {
  if (error instanceof ProblemError) {
    const { status, title, detail } = error.problem;
    return (
      <div className="problem" role="alert">
        <span className="problem-status">{status}</span>
        <div className="problem-text">
          <p className="problem-title">{title}</p>
          {detail !== undefined && <p className="problem-detail">{detail}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="problem" role="alert">
      <span className="problem-status">×</span>
      <div className="problem-text">
        <p className="problem-title">Request failed</p>
        <p className="problem-detail">
          {error instanceof Error
            ? error.message
            : "Unknown error — is the API running on :3000?"}
        </p>
      </div>
    </div>
  );
}
