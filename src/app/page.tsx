// Landing_Page (Requirements 5 and 6). Server Component with no data access,
// so `next build` prerenders it as a static shell: title, one-liner,
// how-it-works and notices are all in the shell (Requirement 29.4).
// The sample cards and the upload form are the two client islands.
// The Comfort_Controls are in the site header from the root layout (Requirement 5.7).
//
// The dark manor look is pure CSS plus a few inline SVG wisps (ManorBackdrop),
// all aria-hidden: no Three.js on this page, so it stays a fast static shell.
// The mist, candle glow and wisps drift slowly and stand still under
// prefers-reduced-motion and Reduced scares (globals.css).
import { PRIVACY_NOTICE } from "@/lib/constants";
import PageHeading from "./_components/PageHeading";
import SampleCards from "./_components/SampleCards";
import UploadForm from "./_components/UploadForm";
const ONE_LINER = "Every bad clause is a ghost. Fix it, or it haunts you forever.";
const STEPS = [
  { title: "Pick or bring a contract", text: "Choose a cursed sample or upload your own." },
  { title: "Face its ghosts", text: "Walk Fine Print Manor and meet every bad clause." },
  { title: "Get The Reckoning", text: "See every curse, with rewrites and an email to send." },
] as const;

/** Where the three wisps drift, in viewport units (decorative only). */
const WISPS = [
  { id: "a", style: { left: "6%", top: "22%", width: "7.5rem", animationDelay: "0s" } },
  { id: "b", style: { right: "7%", top: "48%", width: "6rem", animationDelay: "-9s" } },
  { id: "c", style: { left: "42%", top: "78%", width: "5rem", animationDelay: "-17s" } },
] as const;

/** A hooded shroud that tapers into nothing, with a dark face void. */
function Wisp({ id, style }: (typeof WISPS)[number]) {
  const fade = `cc-wisp-fade-${id}`;
  return (
    <svg className="cc-wisp" style={style} viewBox="0 0 120 200" fill="none">
      <defs>
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.9" />
          <stop offset="0.65" stopColor="currentColor" stopOpacity="0.45" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${fade})`}
        d="M60 6C36 6 22 26 22 52v38c0 30-6 56-16 80 9-5 16 0 21 9 6-9 13-12 20-5 5-9 15-9 20 0 7-7 14-4 20 5 5-9 12-14 21-9-10-24-16-50-16-80V52C98 26 84 6 60 6Z"
      />
      <ellipse cx="60" cy="56" rx="19" ry="23" fill="#07060a" fillOpacity="0.85" />
      <circle cx="53" cy="56" r="1.6" fill="#f4e7c8" fillOpacity="0.8" />
      <circle cx="67" cy="56" r="1.6" fill="#f4e7c8" fillOpacity="0.8" />
    </svg>
  );
}

/** Fixed, decorative layers behind the page: candle glow, drifting mist, wisps, vignette. */
function ManorBackdrop() {
  return (
    <div aria-hidden="true" className="cc-manor-backdrop">
      <div className="cc-candle-glow cc-candle-glow--left" />
      <div className="cc-candle-glow cc-candle-glow--right" />
      <div className="cc-mist cc-mist--high" />
      {WISPS.map((wisp) => (
        <Wisp key={wisp.id} {...wisp} />
      ))}
      <div className="cc-mist" />
      <div className="cc-manor-vignette" />
    </div>
  );
}

export default function LandingPage() {
  return (
    <main className="relative mx-auto flex w-full max-w-5xl flex-col gap-12 px-4 py-10">
      <ManorBackdrop />
      <section className="cc-manor-hero flex flex-col items-center gap-4 px-6 py-12 text-center">
        <span aria-hidden="true" className="cc-hairline w-40" />
        <PageHeading className="cc-manor-title text-5xl text-[var(--cc-sunrise)] sm:text-6xl">
          Cursed Contracts
        </PageHeading>
        <p className="cc-body max-w-2xl text-xl text-[var(--cc-text)]">{ONE_LINER}</p>
        <span aria-hidden="true" className="cc-hairline w-40" />
      </section>
      <section aria-labelledby="how-heading" className="flex flex-col gap-4">
        <h2 id="how-heading" className="cc-section-title text-2xl">
          How it works
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="cc-manor-card p-5">
              <p className="cc-display text-lg text-[var(--cc-sunrise)]">
                {i + 1}. {step.title}
              </p>
              <p className="cc-body text-sm text-[var(--cc-muted)]">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="samples-heading" className="flex flex-col gap-4">
        <h2 id="samples-heading" className="cc-section-title text-2xl">
          Pick a cursed contract
        </h2>
        <SampleCards />
      </section>
      <section aria-labelledby="upload-heading" className="cc-manor-panel flex flex-col gap-4 p-6">
        <h2 id="upload-heading" className="cc-section-title text-2xl">
          Bring your own contract
        </h2>
        <p className="cc-body text-[var(--cc-muted)]">{PRIVACY_NOTICE}</p>
        <UploadForm />
      </section>
      <p className="cc-body cc-manor-panel p-4 text-sm text-[var(--cc-muted)]">
        Comfort notice: the house contains flashing lights and sudden sounds. You can turn on
        &ldquo;Reduced scares&rdquo; at the top of the page at any time.
      </p>
    </main>
  );
}
