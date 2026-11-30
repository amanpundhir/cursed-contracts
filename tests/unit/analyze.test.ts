import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/analysis/llm-adapter", () => ({ callLlm: vi.fn() }));

import { analyze, LLM_TIMEOUT_MS } from "@/analysis/analyze";
import { callLlm } from "@/analysis/llm-adapter";
import { LLM_RESPONSE_JSON_SCHEMA } from "@/analysis/prompt";
import { LlmApiError, LlmConfigError, LlmTimeoutError } from "@/analysis/errors";

const mockedCallLlm = vi.mocked(callLlm);

const DOC =
  "Rent is due on the first of each month.\n" +
  "A late fee of $150 applies after the third day of the month.\n" +
  "The landlord may change these terms at any time without notice.";

const Q1 = "A late fee of $150 applies after the third day of the month.";
const Q2 = "The landlord may change these terms at any time without notice.";

function finding(quote: string, extra: Record<string, unknown> = {}) {
  return {
    quote,
    monsterType: "Vampire",
    severity: "Curse",
    explanation: "Explains it.",
    whoItHurts: "You, the renter.",
    rewrites: ["Fairer one", "Fairer two"],
    curseLine: "Pay up, mortal!",
    ...extra,
  };
}

function response(findings: unknown, extra: Record<string, unknown> = {}) {
  return {
    documentTitle: "Lease",
    documentType: "lease",
    otherPartyName: "Hollow Pines",
    findings,
    ...extra,
  };
}

let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mockedCallLlm.mockReset();
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

describe("analyze", () => {
  it("happy path: returns accepted findings and a rejection log", async () => {
    mockedCallLlm.mockResolvedValue(
      response([
        finding(Q1),
        finding(Q2, { monsterType: "Werewolf", severity: "Killer" }),
        finding("This sentence is definitely not in the document at all."),
      ]),
    );
    const result = await analyze(DOC);

    expect(result.documentTitle).toBe("Lease");
    expect(result.documentType).toBe("lease");
    expect(result.otherPartyName).toBe("Hollow Pines");
    expect(result.findings).toHaveLength(2);
    expect(result.findings[0].severity).toBe("Killer"); // sorted
    for (const f of result.findings) {
      expect(DOC.slice(f.startIndex, f.endIndex)).toBe(f.quote);
    }
    expect(result.rejectionLog).toHaveLength(1);
    expect(result.rejectionLog[0].reason).toBe("quote-not-found");

    expect(mockedCallLlm).toHaveBeenCalledTimes(1);
    const [prompt, schema, opts] = mockedCallLlm.mock.calls[0];
    expect(prompt).toContain(`--- CONTRACT TEXT BEGIN ---\n${DOC}\n--- CONTRACT TEXT END ---`);
    expect(schema).toBe(LLM_RESPONSE_JSON_SCHEMA);
    expect(opts).toEqual({ timeoutMs: 30000 });
    expect(LLM_TIMEOUT_MS).toBe(30_000);
  });

  it('maps an unknown documentType to "other"', async () => {
    mockedCallLlm.mockResolvedValue(response([], { documentType: "contract" }));
    expect((await analyze(DOC)).documentType).toBe("other");
  });

  it("puts malformed finding elements in the rejection log", async () => {
    mockedCallLlm.mockResolvedValue(response([null, 42, "text", finding(Q1)]));
    const result = await analyze(DOC);
    expect(result.findings).toHaveLength(1);
    expect(result.rejectionLog).toHaveLength(3);
    expect(result.rejectionLog.every((r) => r.reason === "missing-fields")).toBe(true);
  });

  it.each([
    ["null", null],
    ["a string", "SECRET-MODEL-OUTPUT"],
    ["no findings field", { documentTitle: "SECRET-MODEL-OUTPUT", documentType: "lease", otherPartyName: "x" }],
    ["findings not an array", response("SECRET-MODEL-OUTPUT")],
  ])("throws LlmApiError without leaking output when response is %s", async (_n, value) => {
    mockedCallLlm.mockResolvedValue(value);
    const err = await analyze(DOC).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmApiError);
    expect((err as Error).message).not.toContain("SECRET-MODEL-OUTPUT");
    expect((err as Error).message).not.toContain("Rent is due");
  });

  it("returns at most 25 findings", async () => {
    const lines = Array.from(
      { length: 30 },
      (_, i) => `Clause number ${i} states that the tenant must pay extra fees.`,
    );
    const doc = lines.join("\n");
    mockedCallLlm.mockResolvedValue(
      response(lines.map((l, i) => finding(l, { severity: i % 2 ? "Killer" : "Haunting" }))),
    );
    const result = await analyze(doc);
    expect(result.findings).toHaveLength(25);
    expect(result.findings[0].severity).toBe("Killer");
    expect(result.findings[24].severity).toBe("Haunting");
  });

  it("returns empty arrays for an empty findings list", async () => {
    mockedCallLlm.mockResolvedValue(response([]));
    const result = await analyze(DOC);
    expect(result.findings).toEqual([]);
    expect(result.rejectionLog).toEqual([]);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["LlmTimeoutError", new LlmTimeoutError()],
    ["LlmConfigError", new LlmConfigError("no key")],
    ["LlmApiError", new LlmApiError("boom")],
  ])("propagates %s unchanged", async (_n, error) => {
    mockedCallLlm.mockRejectedValue(error);
    await expect(analyze(DOC)).rejects.toBe(error);
  });

  it("warns once with counts only when something was rejected", async () => {
    mockedCallLlm.mockResolvedValue(
      response([finding("Totally invented clause that is not in the text."), null]),
    );
    await analyze(DOC);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const line = String(warnSpy.mock.calls[0][0]);
    expect(line).toContain("quote-not-found");
    expect(line).toContain("missing-fields");
    expect(line).not.toContain("invented");
    expect(line).not.toContain("Rent is due");
  });

  it("result survives a JSON round trip", async () => {
    mockedCallLlm.mockResolvedValue(
      response([finding(Q1), finding("Not present anywhere in this document, sorry."), null]),
    );
    const result = await analyze(DOC);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });
});
