import { z } from "zod";
import type { Insights } from "../insights/compute.js";

export const narrativeSchema = z.object({
  narrative: z
    .string()
    .min(1)
    .describe("3-5 plain-language sentences on what is notable or unusual"),
  hypothesis: z.object({
    statement: z
      .string()
      .min(1)
      .describe("single most plausible root-cause explanation"),
    confidence: z
      .number()
      .min(0)
      .max(1)
      .describe("calibrated: 0.3 weak signal, 0.5 plausible, 0.7 strong"),
  }),
  evidence: z
    .array(
      z.object({
        claim: z.string().min(1),
        metric_path: z
          .string()
          .min(1)
          .describe(
            'path into the insights payload, e.g. "pr_flow.p90_hours_to_merge" or "reviewers.top[0].reviews"',
          ),
        value: z.union([z.number(), z.string(), z.boolean(), z.null()]),
      }),
    )
    .min(2)
    .max(6),
});

export type Narrative = z.infer<typeof narrativeSchema>;

export interface NarrativeGenerator {
  /** `feedback` carries evidence-validation errors for the single retry. */
  generate(insights: Insights, feedback?: string): Promise<Narrative>;
}
