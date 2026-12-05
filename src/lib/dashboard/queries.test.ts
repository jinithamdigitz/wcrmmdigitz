import { describe, expect, it } from "vitest";
import type {
  DatabaseClient,
  DatabaseQuery,
  DatabaseResult,
} from "@/lib/db-client";
import { loadMetrics, loadPipelineDonut } from "./queries";

function makeClient(results: Record<string, unknown[]>): DatabaseClient {
  return {
    from(table) {
      const result: DatabaseResult = {
        data: results[table] ?? [],
        error: null,
        count: 0,
      };
      const builder: DatabaseQuery = {
        select: () => builder,
        insert: () => builder,
        upsert: () => builder,
        update: () => builder,
        delete: () => builder,
        eq: () => builder,
        neq: () => builder,
        gte: () => builder,
        lt: () => builder,
        in: () => builder,
        is: () => builder,
        like: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: () => Promise.resolve(result),
        single: () => Promise.resolve(result),
        then(onfulfilled, onrejected) {
          return Promise.resolve(result).then(onfulfilled, onrejected);
        },
      };
      return builder;
    },
    rpc: async () => ({ data: null, error: null }),
  };
}

describe("pipeline dashboard queries", () => {
  it("counts and sums MySQL DECIMAL deal values", async () => {
    const metrics = await loadMetrics(
      makeClient({
        deals: [{ value: "555.00" }, { value: "9999999999.99" }],
      }),
    );

    expect(metrics.openDealsCount).toBe(2);
    expect(metrics.openDealsValue).toBe(10000000554.99);
  });

  it("aggregates DECIMAL string values into their matching stages", async () => {
    const pipeline = await loadPipelineDonut(
      makeClient({
        pipeline_stages: [
          {
            id: "new-lead",
            name: "New Lead",
            color: "#3b82f6",
            pipeline_id: "pipeline-1",
            position: 0,
          },
        ],
        deals: [
          { stage_id: "new-lead", value: "555.00", status: "open" },
          { stage_id: "new-lead", value: "0.00", status: "open" },
          { stage_id: "new-lead", value: "9999999999.99", status: "open" },
          { stage_id: "new-lead", value: "invalid", status: "open" },
        ],
      }),
    );

    expect(pipeline.stages).toEqual([
      {
        id: "new-lead",
        name: "New Lead",
        color: "#3b82f6",
        dealCount: 3,
        totalValue: 10000000554.99,
      },
    ]);
    expect(pipeline.totalValue).toBe(10000000554.99);
  });
});
