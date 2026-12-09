import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { emptyUsage, usageCostCents } from "../../src/server/agent/pricing";

const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

describe("usageCostCents", () => {
  test("no usage costs nothing", () => {
    assert.equal(usageCostCents("claude-opus-5-5", emptyUsage()), 0);
  });

  test("Opus 5.5 list prices per million tokens", () => {
    const u = emptyUsage();
    close(usageCostCents("claude-opus-5-5", { ...u, inputTokens: 1_000_000 }), 400);
    close(usageCostCents("claude-opus-5-5", { ...u, outputTokens: 1_000_000 }), 2000);
    close(usageCostCents("claude-opus-5-5", { ...u, cacheReadTokens: 1_000_000 }), 20);
    // Cache writes are 1.25x input.
    close(usageCostCents("claude-opus-5-5", { ...u, cacheWriteTokens: 1_000_000 }), 500);
  });

  test("web searches are $10 per thousand", () => {
    close(usageCostCents("claude-opus-5-5", { ...emptyUsage(), webSearches: 3 }), 3);
  });

  test("a mixed run adds up", () => {
    const usage = { inputTokens: 1200, outputTokens: 350, cacheReadTokens: 5000, cacheWriteTokens: 4000, webSearches: 1 };
    // dollars = (1200*4 + 350*20 + 5000*0.2 + 4000*5) / 1e6 + 0.01
    const dollars = (4800 + 7000 + 1000 + 20000) / 1e6 + 0.01;
    close(usageCostCents("claude-opus-5-5", usage), dollars * 100);
  });

  test("other models use their own prices", () => {
    const u = { ...emptyUsage(), inputTokens: 1_000_000, outputTokens: 1_000_000 };
    close(usageCostCents("claude-sonnet-5-5", u), 200 + 1000);
    close(usageCostCents("claude-haiku-5-5", u), 10 + 50);
    close(usageCostCents("claude-fable-5-2", u), 800 + 4000);
  });

  test("unknown models are priced as Opus 5.5", () => {
    const u = { ...emptyUsage(), inputTokens: 1234, outputTokens: 567 };
    assert.equal(usageCostCents("claude-something-new", u), usageCostCents("claude-opus-5-5", u));
  });

  test("returns unrounded cents (fits numeric(14,4) for small runs)", () => {
    const c = usageCostCents("claude-opus-5-5", { ...emptyUsage(), inputTokens: 1 });
    close(c, 0.0004);
  });
});
