import type {
  ActivityProvider,
  DateWindow,
  RepoRef,
} from "../providers/types.js";

interface SyncLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export interface SyncWorkerOptions {
  provider: ActivityProvider;
  repos: RepoRef[];
  intervalSeconds: number;
  /** Trailing window to keep warm — matches the /insights default. */
  windowDays: number;
  logger: SyncLogger;
  now?: () => Date;
}

const DAY_MS = 86_400_000;

export class SyncWorker {
  private timer: NodeJS.Timeout | undefined;
  private readonly now: () => Date;

  constructor(private readonly opts: SyncWorkerOptions) {
    this.now = opts.now ?? (() => new Date());
  }

  private window(): DateWindow {
    const today = this.now();
    const from = new Date(
      today.getTime() - (this.opts.windowDays - 1) * DAY_MS,
    );
    return {
      from: from.toISOString().slice(0, 10),
      to: today.toISOString().slice(0, 10),
    };
  }

  /** One failed repo must not block the rest — log and continue. */
  async runOnce(): Promise<void> {
    const window = this.window();
    for (const ref of this.opts.repos) {
      try {
        const activity = await this.opts.provider.fetchActivity(ref, window);
        this.opts.logger.info(
          {
            repo: `${ref.owner}/${ref.repo}`,
            window,
            commits: activity.commits.length,
            pulls: activity.pulls.length,
            issues: activity.issues.length,
          },
          "sync: warmed",
        );
      } catch (err) {
        this.opts.logger.warn(
          {
            repo: `${ref.owner}/${ref.repo}`,
            reason: err instanceof Error ? err.message : "unknown",
          },
          "sync: failed",
        );
      }
    }
  }

  start(): void {
    if (this.opts.repos.length === 0) return;
    void this.runOnce();
    this.timer = setInterval(
      () => void this.runOnce(),
      this.opts.intervalSeconds * 1000,
    );
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
