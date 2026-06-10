/**
 * Narrative-prompt eval harness. Run before changing the prompt or model:
 *
 *   ANTHROPIC_API_KEY=... pnpm eval          # live, with LLM-as-judge
 *   EVAL_FAKE=1 pnpm eval                    # plumbing check, no network
 *
 * Gates (exit 1 on breach, CI-able): pass rate >= EVAL_MIN_PASS (0.8),
 * judge faithfulness average >= EVAL_MIN_FAITHFULNESS (4.0, live only).
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Insights } from "../../server/src/insights/compute.js";
import { ClaudeNarrator } from "../../server/src/llm/claude.js";
import { validateEvidence } from "../../server/src/llm/evidence.js";
import {
  type Narrative,
  type NarrativeGenerator,
  narrativeSchema,
} from "../../server/src/llm/narrator.js";
import { CASES, type EvalCase } from "./fixtures.js";

const MIN_PASS = Number(process.env.EVAL_MIN_PASS ?? 0.8);
const MIN_FAITHFULNESS = Number(process.env.EVAL_MIN_FAITHFULNESS ?? 4);
const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-opus-4-8";

/** Deterministic stand-in to verify harness plumbing without a key. */
class TemplateNarrator implements NarrativeGenerator {
  async generate(insights: Insights): Promise<Narrative> {
    const evidence: Narrative["evidence"] = [
      {
        claim: "merged PR count",
        metric_path: "pr_flow.merged_count",
        value: insights.pr_flow.merged_count,
      },
      {
        claim: "total reviews",
        metric_path: "reviewers.total_reviews",
        value: insights.reviewers.total_reviews,
      },
    ];
    const top = insights.contributors.top[0];
    if (top) {
      evidence.push({
        claim: "top contributor commits",
        metric_path: "contributors.top[0].commits",
        value: top.commits,
      });
    }
    return {
      narrative: `In ${insights.repo}, ${insights.pr_flow.merged_count} PRs merged and ${insights.reviewers.total_reviews} reviews were submitted${top ? `, led by ${top.login}` : ""}.`,
      hypothesis: {
        statement: "Activity matches a routine working period.",
        confidence: 0.4,
      },
      evidence,
    };
  }
}

const judgeSchema = z.object({
  faithfulness: z
    .number()
    .min(1)
    .max(5)
    .describe("5 = every claim supported by the input JSON"),
  specificity: z
    .number()
    .min(1)
    .max(5)
    .describe("5 = names concrete metrics/people, no platitudes"),
  insight: z
    .number()
    .min(1)
    .max(5)
    .describe("5 = surfaces the planted story, not a field recital"),
  rationale: z.string(),
});
type JudgeScore = z.infer<typeof judgeSchema>;

async function judge(
  client: Anthropic,
  evalCase: EvalCase,
  narrative: Narrative,
): Promise<JudgeScore | null> {
  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    system:
      "You grade an analytics narrative against the ONLY ground truth: the input metrics JSON. Penalize faithfulness for any claim not derivable from it. The fixture has a planted story; insight measures whether the narrative found it.",
    messages: [
      {
        role: "user",
        content: `INPUT METRICS:\n${JSON.stringify(evalCase.insights)}\n\nPLANTED STORY (for the insight dimension): ${evalCase.expected.story}\n\nNARRATIVE UNDER TEST:\n${JSON.stringify(narrative)}`,
      },
    ],
    output_config: { format: zodOutputFormat(judgeSchema) },
  });
  return res.parsed_output ?? null;
}

interface CaseResult {
  name: string;
  schemaOk: boolean;
  evidenceOk: boolean;
  noHallucination: boolean;
  confidenceOk: boolean;
  recall: number;
  judge: JudgeScore | null;
  pass: boolean;
  notes: string[];
}

function loginsOf(insights: Insights): Set<string> {
  return new Set(
    [
      ...insights.contributors.top.map((c) => c.login),
      ...insights.reviewers.top.map((r) => r.login),
      ...insights.issue_flow.top_closers.map((c) => c.login),
    ].map((l) => l.toLowerCase()),
  );
}

const allLogins = new Set(CASES.flatMap((c) => [...loginsOf(c.insights)]));

async function evaluateCase(
  evalCase: EvalCase,
  narrator: NarrativeGenerator,
  judgeClient: Anthropic | null,
): Promise<CaseResult> {
  const notes: string[] = [];
  const narrative = await narrator.generate(evalCase.insights);
  const text =
    `${narrative.narrative} ${narrative.hypothesis.statement}`.toLowerCase();

  const schemaOk = narrativeSchema.safeParse(narrative).success;

  const evidenceIssues = validateEvidence(narrative, evalCase.insights);
  const evidenceOk = evidenceIssues.length === 0;
  if (!evidenceOk) notes.push(`evidence: ${evidenceIssues[0]?.problem}`);

  // Canary check: logins from OTHER fixtures must never appear here.
  const ownLogins = loginsOf(evalCase.insights);
  const foreign = [...allLogins].filter(
    (l) => !ownLogins.has(l) && text.includes(l),
  );
  const noHallucination = foreign.length === 0;
  if (!noHallucination)
    notes.push(`hallucinated login(s): ${foreign.join(", ")}`);

  const [lo, hi] = evalCase.expected.confidence;
  const confidenceOk =
    narrative.hypothesis.confidence >= lo &&
    narrative.hypothesis.confidence <= hi;
  if (!confidenceOk) {
    notes.push(
      `confidence ${narrative.hypothesis.confidence} outside [${lo}, ${hi}]`,
    );
  }

  const matched = evalCase.expected.keywords.filter((k) =>
    new RegExp(k, "i").test(text),
  );
  const recall = matched.length / evalCase.expected.keywords.length;
  if (recall < 1) {
    const missed = evalCase.expected.keywords.filter(
      (k) => !new RegExp(k, "i").test(text),
    );
    notes.push(`missed: ${missed.join(" · ")}`);
  }

  const judgeScore = judgeClient
    ? await judge(judgeClient, evalCase, narrative)
    : null;

  return {
    name: evalCase.name,
    schemaOk,
    evidenceOk,
    noHallucination,
    confidenceOk,
    recall,
    judge: judgeScore,
    pass:
      schemaOk &&
      evidenceOk &&
      noHallucination &&
      confidenceOk &&
      recall >= 0.5,
    notes,
  };
}

function fmt(v: boolean): string {
  return v ? "ok" : "FAIL";
}

const useFake = process.env.EVAL_FAKE === "1";
const apiKey = process.env.ANTHROPIC_API_KEY;
if (!useFake && !apiKey) {
  console.error(
    "Set ANTHROPIC_API_KEY for a live eval, or EVAL_FAKE=1 for a plumbing check.",
  );
  process.exit(2);
}
const narrator: NarrativeGenerator = useFake
  ? new TemplateNarrator()
  : new ClaudeNarrator({ apiKey: apiKey as string, model: MODEL });
const judgeClient = useFake ? null : new Anthropic({ apiKey, timeout: 60_000 });

console.log(
  useFake
    ? "mode: FAKE narrator (plumbing check — scores reflect the template, not Claude)\n"
    : `mode: live, model ${MODEL}\n`,
);

const results: CaseResult[] = [];
for (const evalCase of CASES) {
  results.push(await evaluateCase(evalCase, narrator, judgeClient));
}

const header = [
  "case",
  "schema",
  "evidence",
  "canary",
  "conf",
  "recall",
  "judge f/s/i",
  "pass",
];
const rows = results.map((r) => [
  r.name,
  fmt(r.schemaOk),
  fmt(r.evidenceOk),
  fmt(r.noHallucination),
  fmt(r.confidenceOk),
  r.recall.toFixed(2),
  r.judge
    ? `${r.judge.faithfulness}/${r.judge.specificity}/${r.judge.insight}`
    : "n/a",
  r.pass ? "PASS" : "FAIL",
]);
const widths = header.map((h, i) =>
  Math.max(h.length, ...rows.map((row) => row[i]?.length ?? 0)),
);
const line = (cells: string[]) =>
  cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ");
console.log(line(header));
console.log(line(widths.map((w) => "-".repeat(w))));
for (const row of rows) console.log(line(row));
for (const r of results.filter((x) => x.notes.length > 0)) {
  console.log(`\n${r.name}: ${r.notes.join(" | ")}`);
}

const passRate = results.filter((r) => r.pass).length / results.length;
const judged = results.filter((r) => r.judge);
const avgFaithfulness = judged.length
  ? judged.reduce((s, r) => s + (r.judge?.faithfulness ?? 0), 0) / judged.length
  : null;
const avgRecall = results.reduce((s, r) => s + r.recall, 0) / results.length;

console.log(
  `\naggregate: pass ${(passRate * 100).toFixed(0)}% (gate >= ${MIN_PASS * 100}%), avg recall ${avgRecall.toFixed(2)}, avg faithfulness ${avgFaithfulness?.toFixed(2) ?? "n/a"}${avgFaithfulness !== null ? ` (gate >= ${MIN_FAITHFULNESS})` : ""}`,
);

const gateBreached =
  passRate < MIN_PASS ||
  (avgFaithfulness !== null && avgFaithfulness < MIN_FAITHFULNESS);
process.exit(gateBreached ? 1 : 0);
