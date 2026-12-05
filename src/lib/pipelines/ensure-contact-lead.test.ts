import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getConnection: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/mysql", () => ({
  default: { getConnection: mocks.getConnection },
}));

import { ensureContactPipelineLead } from "./ensure-contact-lead";

function makeConnection(options?: {
  pipelineExists?: boolean;
  existingDeal?: {
    id: string;
    pipeline_id: string;
    stage_id: string;
    contact_id: string | null;
    conversation_id: string | null;
  };
  stageExists?: boolean;
}) {
  const state = {
    pipelineId: options?.pipelineExists === false ? null : "pipeline-1",
    newLeadStageId: null as string | null,
  };
  const execute = vi.fn(async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
    if (normalized.includes("from contacts")) {
      return [[{ id: "contact-1", name: "Ada", phone: "+14155550123" }], []];
    }
    if (normalized.includes("from conversations")) {
      return [[{ id: "conversation-1" }], []];
    }
    if (normalized.includes("from deals")) {
      return [options?.existingDeal ? [options.existingDeal] : [], []];
    }
    if (normalized.includes("from accounts")) {
      return [[{ owner_user_id: "owner-1", default_currency: "INR" }], []];
    }
    if (normalized.startsWith("insert into pipelines")) {
      state.pipelineId = String(params[0]);
      return [{ affectedRows: 1 }, []];
    }
    if (normalized.includes("from pipelines")) {
      return state.pipelineId &&
        (!normalized.includes("where id = ?") ||
          params[0] === state.pipelineId)
        ? [[{ id: state.pipelineId }], []]
        : [[], []];
    }
    if (
      normalized.includes("from pipeline_stages") &&
      normalized.includes("min(position)")
    ) {
      return [[{ position: -1 }], []];
    }
    if (normalized.includes("from pipeline_stages")) {
      if (state.newLeadStageId) {
        return [[{ id: state.newLeadStageId }], []];
      }
      return [
        options?.stageExists === false ? [] : [{ id: "new-lead-stage" }],
        [],
      ];
    }
    if (normalized.startsWith("insert into pipeline_stages")) {
      state.newLeadStageId = String(params[0]);
      return [
        {
          affectedRows:
            normalized.match(/\(\?, \?, \?, \?, \?\)/g)?.length ?? 1,
        },
        [],
      ];
    }
    return [{ affectedRows: 1 }, []];
  });

  const connection = {
    beginTransaction: vi.fn().mockResolvedValue(undefined),
    execute,
    commit: vi.fn().mockResolvedValue(undefined),
    rollback: vi.fn().mockResolvedValue(undefined),
    release: vi.fn(),
  };
  mocks.getConnection.mockResolvedValue(connection);
  return connection;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ensureContactPipelineLead", () => {
  it("creates a New Lead deal scoped and linked to the account contact", async () => {
    const connection = makeConnection();

    await expect(
      ensureContactPipelineLead(
        "account-1",
        "user-1",
        "contact-1",
        "conversation-1",
      ),
    ).resolves.toEqual({
      dealId: expect.any(String),
      pipelineId: "pipeline-1",
      stageId: "new-lead-stage",
      created: true,
    });

    const insert = connection.execute.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO deals"),
    );
    expect(insert?.[0]).toContain("conversation_id");
    expect(insert?.[1]).toEqual([
      expect.any(String),
      "account-1",
      "user-1",
      "pipeline-1",
      "new-lead-stage",
      "contact-1",
      "conversation-1",
      "Ada",
      "INR",
    ]);
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });

  it("reuses an existing deal without changing its pipeline or stage", async () => {
    const connection = makeConnection({
      existingDeal: {
        id: "existing-deal",
        pipeline_id: "other-pipeline",
        stage_id: "qualified-stage",
        contact_id: "contact-1",
        conversation_id: "conversation-1",
      },
    });

    await expect(
      ensureContactPipelineLead("account-1", "user-1", "contact-1"),
    ).resolves.toEqual({
      dealId: "existing-deal",
      pipelineId: "other-pipeline",
      stageId: "qualified-stage",
      created: false,
    });
    expect(
      connection.execute.mock.calls.some(([sql]) =>
        sql.includes("INSERT INTO deals"),
      ),
    ).toBe(false);
    expect(connection.commit).toHaveBeenCalledOnce();
  });

  it("reuses a conversation-linked deal and fills its missing contact link", async () => {
    const connection = makeConnection({
      existingDeal: {
        id: "existing-deal",
        pipeline_id: "pipeline-1",
        stage_id: "qualified-stage",
        contact_id: null,
        conversation_id: "conversation-1",
      },
    });

    await expect(
      ensureContactPipelineLead("account-1", "user-1", "contact-1"),
    ).resolves.toMatchObject({
      dealId: "existing-deal",
      stageId: "qualified-stage",
      created: false,
    });

    const update = connection.execute.mock.calls.find(([sql]) =>
      sql.includes("SET contact_id = COALESCE"),
    );
    expect(update?.[1]).toEqual([
      "contact-1",
      "conversation-1",
      "existing-deal",
      "account-1",
    ]);
  });

  it("creates the New Lead stage when the default pipeline lacks one", async () => {
    const connection = makeConnection({ stageExists: false });

    const result = await ensureContactPipelineLead(
      "account-1",
      "user-1",
      "contact-1",
    );

    expect(result.created).toBe(true);
    const stageInsert = connection.execute.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO pipeline_stages"),
    );
    expect(stageInsert?.[1]).toEqual([
      expect.any(String),
      "pipeline-1",
      -1,
    ]);
  });

  it("creates the default pipeline and its stages when an account has none", async () => {
    const connection = makeConnection({ pipelineExists: false });

    const result = await ensureContactPipelineLead(
      "account-1",
      "user-1",
      "contact-1",
    );

    expect(result.created).toBe(true);
    const pipelineInsert = connection.execute.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO pipelines"),
    );
    expect(pipelineInsert?.[1]).toEqual([
      expect.any(String),
      "account-1",
      "owner-1",
      "Sales Pipeline",
    ]);
    const stagesInsert = connection.execute.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO pipeline_stages"),
    );
    expect(stagesInsert?.[1]).toHaveLength(25);
    expect(stagesInsert?.[1]?.slice(1, 5)).toEqual([
      pipelineInsert?.[1]?.[0],
      "New Lead",
      "#3b82f6",
      0,
    ]);
  });
});
