import { describe, expect, it } from "bun:test";
import { festiveAt, festiveNote } from "../src";

const at = (iso: string) => Date.parse(iso);

describe("festiveAt", () => {
  it("is Christmas on December 24 and 25 where the host lives, São Paulo by default", () => {
    // Midnight in São Paulo is 03:00 UTC.
    expect(festiveAt({}, at("2026-12-24T02:59:59Z"))).toBeNull();
    expect(festiveAt({}, at("2026-12-24T03:00:00Z"))).toBe("natal");
    expect(festiveAt({}, at("2026-12-26T02:59:59Z"))).toBe("natal");
    expect(festiveAt({}, at("2026-12-26T03:00:00Z"))).toBeNull();
    expect(festiveAt({ timezone: "Asia/Tokyo" }, at("2026-12-23T15:00:00Z"))).toBe("natal");
    expect(festiveAt({ timezone: "Asia/Tokyo" }, at("2026-12-25T15:00:00Z"))).toBeNull();
    expect(festiveAt({ timezone: "Nowhere/Else" }, at("2026-12-24T12:00:00Z"))).toBe("natal");
  });

  it("stays off when the owner turned it off", () => {
    expect(festiveAt({ christmas: false }, at("2026-12-24T12:00:00Z"))).toBeNull();
    expect(festiveAt({ christmas: true }, at("2026-07-24T12:00:00Z"))).toBeNull();
  });

  it("tells the host which day it is", () => {
    expect(festiveNote("natal", at("2026-12-25T01:00:00Z"), undefined)).toContain("Christmas Eve");
    expect(festiveNote("natal", at("2026-12-25T12:00:00Z"), undefined)).toContain("Christmas Day");
  });
});
