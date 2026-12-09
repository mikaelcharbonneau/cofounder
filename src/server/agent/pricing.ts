/**
 * Claude API list prices in dollars per million tokens (Anthropic pricing,
 * as listed Nov 2026). Cache writes use the 5-minute rate, 1.25x input.
 * Agent usage is charged to the company's credit at cost.
 */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
};

/** $10 per 1,000 searches. */
const WEB_SEARCH_DOLLARS = 0.01;

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
}

export const emptyUsage = (): UsageTotals => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  webSearches: 0,
});

/** Cost in cents, unrounded. Unknown models are priced as Opus 5.5. */
export function usageCostCents(model: string, usage: UsageTotals): number {
  const price = PRICES[model] ?? PRICES["claude-opus-5-5"];
  const dollars =
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.input * 1.25) /
      1_000_000 +
    usage.webSearches * WEB_SEARCH_DOLLARS;
  return dollars * 100;
}
