import { describe, expect, it } from "vitest";
import { createRateLimiter } from "@/lib/rateLimit";

describe("createRateLimiter", () => {
  it("allows up to the limit then blocks with retryAfter", () => {
    const rl = createRateLimiter({ limit: 2, windowMs: 60_000 });
    expect(rl.check("a", 0).allowed).toBe(true);
    expect(rl.check("a", 1000).allowed).toBe(true);
    const third = rl.check("a", 10_000);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBe(50);
  });

  it("tracks keys independently and resets after the window", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000 });
    rl.check("a", 0);
    expect(rl.check("a", 500).allowed).toBe(false);
    expect(rl.check("b", 500).allowed).toBe(true);
    expect(rl.check("a", 1000).allowed).toBe(true);
  });

  it("prunes expired entries once past the threshold", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000, pruneThreshold: 3 });
    for (const k of ["a", "b", "c", "d"]) rl.check(k, 0);
    expect(rl.size()).toBe(4);
    rl.check("e", 5000);
    expect(rl.size()).toBe(1);
  });

  it("reset clears everything", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000 });
    rl.check("a", 0);
    rl.reset();
    expect(rl.size()).toBe(0);
  });
});
