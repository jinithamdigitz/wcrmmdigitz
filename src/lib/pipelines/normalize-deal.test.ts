import { describe, expect, it } from "vitest";
import { normalizePipelineDeal } from "./normalize-deal";

describe("normalizePipelineDeal", () => {
  it("keeps deals with MySQL DECIMAL values and converts values to numbers", () => {
    const rows = [
      { id: "deal-1", title: "hh", value: "555.00" },
      { id: "deal-2", title: "aa", value: "0.00" },
      { id: "deal-3", title: "aa", value: "0.00" },
      { id: "deal-4", title: "new deal", value: "9999999999.99" },
    ].map((row, index) =>
      normalizePipelineDeal({
        ...row,
        user_id: "user-1",
        pipeline_id: "pipeline-1",
        stage_id: "new-lead",
        contact_id: `contact-${index + 1}`,
        created_at: "2026-11-04 11:38:52.754",
      }),
    );

    expect(rows).toHaveLength(4);
    expect(rows.every((deal) => deal?.stage_id === "new-lead")).toBe(true);
    expect(rows.map((deal) => deal?.value)).toEqual([
      555,
      0,
      0,
      9999999999.99,
    ]);
  });

  it("rejects malformed or incomplete deal rows", () => {
    expect(normalizePipelineDeal({ value: "invalid" })).toBeNull();
    expect(
      normalizePipelineDeal({
        id: "deal-1",
        value: "10.00",
      }),
    ).toBeNull();
  });
});
