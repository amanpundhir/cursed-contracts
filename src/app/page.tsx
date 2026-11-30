"use client";

// Bare development smoke-test page for the contract-analysis backend (Task 24).
// Unstyled on purpose. The real landing page comes later.
// File reading happens HERE, in the browser: only the extracted text is sent to the server.

import { useState, type ChangeEvent, type FormEvent } from "react";
import { extractFromFile, extractText } from "@/analysis/extract";
import type { AnalysisResult } from "@/lib/types";

const MSG_GENERIC_ERROR = "Something went wrong. Please try again.";

function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : MSG_GENERIC_ERROR;
}

export default function Home() {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [rejectedCount, setRejectedCount] = useState<number | null>(null);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setError("");
    try {
      setText(await extractFromFile(file));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      // Allow choosing the same file again.
      input.value = "";
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setResult(null);
    setRejectedCount(null);
    setLoading(true);
    try {
      // Same browser-side empty/size checks as file uploads, before any network call.
      const checked = await extractText({ type: "paste", text });
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: checked }),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) {
        const message =
          typeof body === "object" && body !== null && "message" in body
            ? (body as { message?: unknown }).message
            : undefined;
        setError(typeof message === "string" && message ? message : MSG_GENERIC_ERROR);
        return;
      }
      const ok = body as { result: AnalysisResult; meta?: { rejectedCount?: number } };
      setResult(ok.result);
      setRejectedCount(ok.meta?.rejectedCount ?? null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ padding: "1rem" }}>
      <h1>Cursed Contracts — analysis test page (dev only)</h1>
      <p>This page is a development smoke test for the analysis API. It is not the real UI.</p>
      <p>Your file never leaves your device. Only its text is sent for analysis.</p>

      <form onSubmit={handleSubmit}>
        <p>
          <label>
            Upload a PDF or text file:{" "}
            <input type="file" accept=".pdf,.txt" onChange={handleFileChange} />
          </label>
        </p>
        <p>
          <label htmlFor="contract-text">Contract text</label>
          <br />
          <textarea
            id="contract-text"
            aria-label="Contract text"
            rows={12}
            cols={80}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </p>
        <button type="submit" disabled={loading}>
          Analyze
        </button>
        {loading && <span> Summoning the spirits…</span>}
      </form>

      <div role="alert">{error}</div>

      {rejectedCount !== null && <p>Rejected findings: {rejectedCount}</p>}
      {result && <pre data-testid="analysis-result">{JSON.stringify(result, null, 2)}</pre>}
    </main>
  );
}
