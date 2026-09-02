import { describe, expect, it } from "vitest";
import { objectiveOverlayText } from "./objectiveText";

describe("objectiveOverlayText", () => {
  it("starts with finding the exit", () => {
    expect(objectiveOverlayText(false, false)).toBe("Find the exit");
  });

  it("switches to the key once the locked door is discovered", () => {
    expect(objectiveOverlayText(false, true)).toBe("Find the key");
  });

  it("switches to escaping once the key is held, regardless of discovery", () => {
    expect(objectiveOverlayText(true, true)).toBe("Escape");
    expect(objectiveOverlayText(true, false)).toBe("Escape");
  });

  it("uses consistent sentence casing across all states", () => {
    for (const text of [
      objectiveOverlayText(false, false),
      objectiveOverlayText(false, true),
      objectiveOverlayText(true, true),
    ]) {
      expect(text.charAt(0)).toBe(text.charAt(0).toUpperCase());
      expect(text.slice(1)).toBe(text.slice(1).toLowerCase());
    }
  });
});
