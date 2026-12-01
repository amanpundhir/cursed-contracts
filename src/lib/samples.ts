// Bundled sample contracts. Each contract text and its pre-computed level are
// inlined into the JavaScript bundle at build time, so playing a sample never
// reads from disk, never calls the network and never calls the AI.

import type { LevelDescription } from "@/lib/types";
import { SAMPLE_SLUGS, type SampleSlug } from "@/lib/types";

import hollowPinesText from "@/samples/hollow-pines/contract.txt?raw";
import hollowPinesLevel from "@/samples/hollow-pines/level.json";
import bloodbankFitnessText from "@/samples/bloodbank-fitness/contract.txt?raw";
import bloodbankFitnessLevel from "@/samples/bloodbank-fitness/level.json";
import spectreSocialText from "@/samples/spectresocial/contract.txt?raw";
import spectreSocialLevel from "@/samples/spectresocial/level.json";
import graveyardShiftText from "@/samples/graveyard-shift/contract.txt?raw";
import graveyardShiftLevel from "@/samples/graveyard-shift/level.json";
import sunnySideText from "@/samples/sunny-side/contract.txt?raw";
import sunnySideLevel from "@/samples/sunny-side/level.json";

export { SAMPLE_SLUGS, type SampleSlug } from "@/lib/types";

export interface Sample {
  slug: SampleSlug;
  displayName: string;
  teaser: string;
  contractText: string;
  level: LevelDescription;
}

// JSON imports widen enum-like strings (for example "Vampire" or "Killer") to
// plain `string`, so TypeScript cannot see that the data matches
// LevelDescription. The double cast is safe because a unit test parses every
// level.json with LevelDescriptionSchema; a bad file fails the tests.
const SAMPLE_DATA: Record<SampleSlug, Omit<Sample, "slug">> = {
  "hollow-pines": {
    displayName: "Hollow Pines Apartments",
    teaser: "A lease that keeps your deposit and never lets you leave.",
    contractText: hollowPinesText,
    level: hollowPinesLevel as unknown as LevelDescription,
  },
  "bloodbank-fitness": {
    displayName: "Bloodbank Fitness",
    teaser: "A gym membership with a very strong grip.",
    contractText: bloodbankFitnessText,
    level: bloodbankFitnessLevel as unknown as LevelDescription,
  },
  spectresocial: {
    displayName: "SpectreSocial",
    teaser: "App terms that watch everything you do.",
    contractText: spectreSocialText,
    level: spectreSocialLevel as unknown as LevelDescription,
  },
  "graveyard-shift": {
    displayName: "Graveyard Shift Staffing",
    teaser: "A freelance contract that wants your weekends too.",
    contractText: graveyardShiftText,
    level: graveyardShiftLevel as unknown as LevelDescription,
  },
  "sunny-side": {
    displayName: "Sunny Side Studio",
    teaser: "A short NDA. Surely nothing lurks here…",
    contractText: sunnySideText,
    level: sunnySideLevel as unknown as LevelDescription,
  },
};

/** All five samples, in SAMPLE_SLUGS order. */
export const SAMPLES: readonly Sample[] = SAMPLE_SLUGS.map((slug) => ({
  slug,
  ...SAMPLE_DATA[slug],
}));

const SAMPLES_BY_SLUG = new Map<SampleSlug, Sample>(
  SAMPLES.map((sample) => [sample.slug, sample]),
);

/** Returns the bundled sample for a slug (the same object that is in SAMPLES). */
export function getSample(slug: SampleSlug): Sample {
  const sample = SAMPLES_BY_SLUG.get(slug);
  if (!sample) throw new Error(`Unknown sample slug: ${slug}`);
  return sample;
}
