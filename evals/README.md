# Narrative evals

Run before changing the prompt, schema, or model:

```bash
ANTHROPIC_API_KEY=... pnpm eval     # live run with LLM-as-judge
EVAL_FAKE=1 pnpm eval               # offline plumbing check (template narrator)
```

8 fixtures, each with a planted story (review bottleneck, merge-slowdown
tail, balanced team, sparse data, commit bus-factor, bot-heavy, issue
burndown, truncated window) and unique logins that double as cross-fixture
hallucination canaries.

Per case: schema validity, evidence-chain resolution (same
`validateEvidence` the API uses), canary check, calibrated-confidence
range, keyword recall vs the planted story, and (live only) an LLM judge
scoring faithfulness / specificity / insight 1-5.

**CI gates** (exit 1 on breach): pass rate >= 80% (`EVAL_MIN_PASS`),
average judge faithfulness >= 4.0 (`EVAL_MIN_FAITHFULNESS`).

Calibration: the offline template narrator passes all mechanical checks
but fails recall (0% pass) — by design. If a prompt change makes the fake
pass or a live model fail, the metrics moved, not just the model.

Live run 2026-06-10 (`claude-opus-4-8`): 8/8 PASS — recall 1.00 on every
case, all confidence bands respected (including correctly-low confidence on
sparse/truncated data), zero canary hits, judge faithfulness 5.00 avg /
specificity 5.00 / insight 4.88. Both gates green.

Prompt versions: the system prompt lives in `server/src/llm/claude.ts`;
change it in a branch, run `pnpm eval` live, and compare aggregates before
merging.
