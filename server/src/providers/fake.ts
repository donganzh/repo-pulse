import type {
  ActivityProvider,
  DateWindow,
  RepoActivity,
  RepoRef,
} from "./types.js";

export function emptyActivity(): RepoActivity {
  return {
    defaultBranch: "main",
    commits: [],
    pulls: [],
    issues: [],
    truncated: { commits: false, pulls: false, issues: false },
    stale: { prs: 0, issues: 0, thresholdDays: 14 },
  };
}

export class FakeActivityProvider implements ActivityProvider {
  readonly calls: Array<{ ref: RepoRef; window: DateWindow }> = [];

  constructor(
    private readonly activity: RepoActivity = emptyActivity(),
    private readonly failWith?: Error,
  ) {}

  async fetchActivity(ref: RepoRef, window: DateWindow): Promise<RepoActivity> {
    this.calls.push({ ref, window });
    if (this.failWith) throw this.failWith;
    return this.activity;
  }
}
