// Play-time wording (design §9; Requirement 13.5).

import { describe, expect, it } from "vitest";
import { formatPlayTime } from "@/lib/format";

describe("formatPlayTime", () => {
  it.each([
    [90, "about 1 min 30 sec"],
    [105, "about 1 min 45 sec"],
    [135, "about 2 min 15 sec"],
    [180, "about 3 min"],
    [45, "about 45 sec"],
    [0, "about 0 sec"],
  ])("%i seconds → %s", (sec, wording) => {
    expect(formatPlayTime(sec)).toBe(wording);
  });
});
