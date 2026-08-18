import { describe, expect, it } from "vitest";
import {
  parseBooleanQueryParam,
  parseUnsignedIntQueryParam,
} from "./urlQuery";

describe("parseBooleanQueryParam", () => {
  it("reads 1 / true as on and 0 / false as off", () => {
    expect(parseBooleanQueryParam("?xray=1", "xray")).toBe(true);
    expect(parseBooleanQueryParam("xray=true", "xray")).toBe(true);
    expect(parseBooleanQueryParam("?xray=0", "xray")).toBe(false);
    expect(parseBooleanQueryParam("?xray=false", "xray")).toBe(false);
  });

  it("returns null when the key is missing or not a boolean token", () => {
    expect(parseBooleanQueryParam("", "xray")).toBeNull();
    expect(parseBooleanQueryParam("?xray=yes", "xray")).toBeNull();
    expect(parseBooleanQueryParam("?keydoorxray=1", "xray")).toBeNull();
  });

  it("does not treat a different flag as the requested key", () => {
    expect(parseBooleanQueryParam("?keydoorxray=1", "xray")).toBeNull();
    expect(parseBooleanQueryParam("?xray=1", "keydoorxray")).toBeNull();
    expect(parseBooleanQueryParam("?keydoorxray=0", "keydoorxray")).toBe(false);
  });
});

describe("parseUnsignedIntQueryParam", () => {
  const fallback = 0x5eedface;

  it("returns fallback for missing, empty, or non-numeric values", () => {
    expect(parseUnsignedIntQueryParam("", "seed", fallback)).toBe(fallback);
    expect(parseUnsignedIntQueryParam("?seed=", "seed", fallback)).toBe(
      fallback,
    );
    expect(parseUnsignedIntQueryParam("?seed=abc", "seed", fallback)).toBe(
      fallback,
    );
  });

  it("parses decimal integers as unsigned 32-bit", () => {
    expect(parseUnsignedIntQueryParam("?seed=42", "seed", fallback)).toBe(42);
    expect(parseUnsignedIntQueryParam("?seed=0", "seed", fallback)).toBe(0);
    expect(parseUnsignedIntQueryParam("?seed=-1", "seed", fallback)).toBe(
      0xffffffff,
    );
  });
});
