import type { Insights } from "../insights/compute.js";
import type { Narrative, NarrativeGenerator } from "./narrator.js";

export class FakeNarrator implements NarrativeGenerator {
  readonly calls: Array<{ insights: Insights; feedback?: string }> = [];
  private readonly queue: Array<Narrative | Error>;

  constructor(...responses: Array<Narrative | Error>) {
    this.queue = responses;
  }

  async generate(insights: Insights, feedback?: string): Promise<Narrative> {
    this.calls.push(
      feedback === undefined ? { insights } : { insights, feedback },
    );
    const next = this.queue.shift();
    if (next === undefined) {
      throw new Error(
        "FakeNarrator queue exhausted — test set up too few responses",
      );
    }
    if (next instanceof Error) throw next;
    return next;
  }
}
