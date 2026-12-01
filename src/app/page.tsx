// Landing_Page (Requirements 5 and 6). Server Component with no data access,
// so `next build` prerenders it as a static shell: title, one-liner,
// how-it-works and notices are all in the shell (Requirement 29.4).
// The sample cards and the upload form are the two client islands.
// The Comfort_Controls are in the site header from the root layout (Requirement 5.7).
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

export default function LandingPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-4 py-10">
      <section className="flex flex-col gap-4 text-center">
        <PageHeading className="text-5xl text-[var(--cc-sunrise)] sm:text-6xl">
          Cursed Contracts
        </PageHeading>
        <p className="cc-body text-xl">{ONE_LINER}</p>
      </section>

      <section aria-labelledby="how-heading" className="flex flex-col gap-4">
        <h2 id="how-heading" className="text-2xl">
          How it works
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="rounded-lg border border-white/10 p-4">
              <p className="cc-display text-lg text-[var(--cc-sunrise)]">
                {i + 1}. {step.title}
              </p>
              <p className="cc-body text-sm text-[var(--cc-muted)]">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="samples-heading" className="flex flex-col gap-4">
        <h2 id="samples-heading" className="text-2xl">
          Pick a cursed contract
        </h2>
        <SampleCards />
      </section>

      <section aria-labelledby="upload-heading" className="flex flex-col gap-4">
        <h2 id="upload-heading" className="text-2xl">
          Bring your own contract
        </h2>
        <p className="cc-body text-[var(--cc-muted)]">{PRIVACY_NOTICE}</p>
        <UploadForm />
      </section>

      <p className="cc-body rounded-md border border-white/10 p-4 text-sm text-[var(--cc-muted)]">
        Comfort notice: the house contains flashing lights and sudden sounds. You can turn on
        &ldquo;Reduced scares&rdquo; at the top of the page at any time.
      </p>
    </main>
  );
}
