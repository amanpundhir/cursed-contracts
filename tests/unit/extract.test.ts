// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ExtractionError } from "@/analysis/errors";
import { classifyFile, extractText, extractFromFile } from "@/analysis/extract";
import {
  MAX_EXTRACTED_BYTES,
  MSG_EMPTY_DOCUMENT,
  MSG_SCANNED_PDF,
  MSG_TOO_LONG,
  MSG_UNSUPPORTED_TYPE,
  utf8ByteLength,
} from "@/lib/constants";

type MockItem = { str: string; hasEOL?: boolean };
const state: { pages: MockItem[][]; reject: boolean } = { pages: [], reject: false };

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: () => ({
    promise: state.reject
      ? Promise.reject(new Error("corrupt"))
      : Promise.resolve({
          numPages: state.pages.length,
          getPage: async (n: number) => ({
            getTextContent: async () => ({ items: state.pages[n - 1] }),
          }),
        }),
  }),
}));

const pdfFile = () => new File([new Uint8Array([1, 2, 3])], "c.pdf", { type: "application/pdf" });

async function expectCode(p: Promise<unknown>, code: string, message: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(ExtractionError);
  expect((err as ExtractionError).code).toBe(code);
  expect((err as ExtractionError).message).toBe(message);
}

beforeEach(() => {
  state.pages = [];
  state.reject = false;
});

describe("classifyFile", () => {
  it("accepts pdf by MIME", () => {
    expect(classifyFile(new File(["x"], "a", { type: "application/pdf" }))).toBe("pdf");
  });
  it("accepts pdf by extension with empty MIME", () => {
    expect(classifyFile(new File(["x"], "a.pdf"))).toBe("pdf");
  });
  it("accepts txt by MIME and by extension, case-insensitive", () => {
    expect(classifyFile(new File(["x"], "a", { type: "text/plain" }))).toBe("txt");
    expect(classifyFile(new File(["x"], "a.txt"))).toBe("txt");
    expect(classifyFile(new File(["x"], "A.TXT"))).toBe("txt");
    expect(classifyFile(new File(["x"], "A.PDF"))).toBe("pdf");
  });
  it.each([
    ["a.png", "image/png"],
    ["a.docx", ""],
    ["a.zip", "application/zip"],
  ])("rejects %s (%s)", (name, type) => {
    try {
      classifyFile(new File(["x"], name, { type }));
      expect.unreachable();
    } catch (e) {
      expect((e as ExtractionError).code).toBe("unsupported-type");
      expect((e as ExtractionError).message).toBe(MSG_UNSUPPORTED_TYPE);
    }
  });
});

describe("extractText: pdf", () => {
  it("empty page list -> scanned-pdf", async () => {
    await expectCode(extractText({ type: "pdf", file: pdfFile() }), "scanned-pdf", MSG_SCANNED_PDF);
  });
  it("whitespace-only text -> scanned-pdf", async () => {
    state.pages = [[{ str: "   " }, { str: "\n" }]];
    await expectCode(extractText({ type: "pdf", file: pdfFile() }), "scanned-pdf", MSG_SCANNED_PDF);
  });
  it("joins items with spaces and pages with newlines", async () => {
    state.pages = [
      [{ str: "Tenant shall pay" }, { str: "rent monthly." }],
      [{ str: "Landlord may enter" }, { str: "at any time.", hasEOL: true }],
    ];
    const text = await extractText({ type: "pdf", file: pdfFile() });
    expect(text).toContain("Tenant shall pay rent monthly.");
    expect(text).toContain("\nLandlord may enter at any time.");
  });
  it("corrupt PDF -> scanned-pdf", async () => {
    state.reject = true;
    await expectCode(extractText({ type: "pdf", file: pdfFile() }), "scanned-pdf", MSG_SCANNED_PDF);
  });
  it("aborts with too-long when pages exceed the cap", async () => {
    const big = "word ".repeat(2000);
    state.pages = Array.from({ length: 30 }, () => [{ str: big }]);
    await expectCode(extractText({ type: "pdf", file: pdfFile() }), "too-long", MSG_TOO_LONG);
  });
  it("extractFromFile classifies then extracts", async () => {
    state.pages = [[{ str: "This is a readable contract clause." }]];
    expect(await extractFromFile(pdfFile())).toContain("readable contract");
  });
});

describe("extractText: paste and txt", () => {
  it("returns paste text unchanged", async () => {
    const t = "Hello contract text here.";
    expect(await extractText({ type: "paste", text: t })).toBe(t);
  });
  it("empty / whitespace paste -> empty-document", async () => {
    await expectCode(extractText({ type: "paste", text: "" }), "empty-document", MSG_EMPTY_DOCUMENT);
    await expectCode(extractText({ type: "paste", text: " \n\t " }), "empty-document", MSG_EMPTY_DOCUMENT);
  });
  it("accepts exactly the cap, rejects one byte over", async () => {
    expect(await extractText({ type: "paste", text: "a".repeat(MAX_EXTRACTED_BYTES) })).toHaveLength(
      MAX_EXTRACTED_BYTES
    );
    await expectCode(
      extractText({ type: "paste", text: "a".repeat(MAX_EXTRACTED_BYTES + 1) }),
      "too-long",
      MSG_TOO_LONG
    );
  });
  it("measures UTF-8 bytes, not characters", async () => {
    const text = "é".repeat(MAX_EXTRACTED_BYTES / 2 + 1); // chars < cap, bytes > cap
    expect(text.length).toBeLessThan(MAX_EXTRACTED_BYTES);
    expect(utf8ByteLength(text)).toBeGreaterThan(MAX_EXTRACTED_BYTES);
    await expectCode(extractText({ type: "paste", text }), "too-long", MSG_TOO_LONG);
  });
  it("reads a txt file and strips a BOM", async () => {
    const file = new File(["\uFEFFSmall contract."], "a.txt", { type: "text/plain" });
    expect(await extractText({ type: "txt", file })).toBe("Small contract.");
  });
  it("empty txt -> empty-document", async () => {
    const file = new File([""], "a.txt", { type: "text/plain" });
    await expectCode(extractText({ type: "txt", file }), "empty-document", MSG_EMPTY_DOCUMENT);
  });
  it("rejects a huge txt before reading it", async () => {
    const file = new File([new Uint8Array(MAX_EXTRACTED_BYTES * 4 + 1)], "a.txt", { type: "text/plain" });
    await expectCode(extractText({ type: "txt", file }), "too-long", MSG_TOO_LONG);
  });
});

describe("Req 1.10: server code never imports the extractor", () => {
  it("no file under src/app/api or the server analysis modules imports extract or pdfjs-dist", () => {
    const root = path.resolve(__dirname, "../..");
    const files: string[] = [];
    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name)) files.push(p);
      }
    };
    walk(path.join(root, "src/app/api"));
    for (const f of ["validate.ts", "analyze.ts", "prompt.ts", "llm-adapter.ts"]) {
      const p = path.join(root, "src/analysis", f);
      if (fs.existsSync(p)) files.push(p);
    }
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/analysis\/extract|\.\/extract["']|pdfjs-dist/);
    }
  });
});
