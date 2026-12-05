import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolConnection } from "mysql2/promise";
import mysqlPool from "@/lib/db/mysql";

const DEFAULT_STAGES = [
  { name: "New Lead", color: "#3b82f6", position: 0 },
  { name: "Qualified", color: "#eab308", position: 1 },
  { name: "Proposal Sent", color: "#f97316", position: 2 },
  { name: "Negotiation", color: "#8b5cf6", position: 3 },
  { name: "Won", color: "#22c55e", position: 4 },
] as const;

interface ContactRow {
  id: string;
  name: string | null;
  phone: string;
}

interface ExistingDealRow {
  id: string;
  pipeline_id: string;
  stage_id: string;
  contact_id: string | null;
  conversation_id: string | null;
}

interface PipelineRow {
  id: string;
}

interface StageRow {
  id: string;
}

interface AccountRow {
  owner_user_id: string;
  default_currency: string | null;
}

export interface EnsuredPipelineLead {
  dealId: string;
  pipelineId: string;
  stageId: string;
  created: boolean;
}

export class PipelineLeadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PipelineLeadError";
  }
}

async function findConversationId(
  connection: PoolConnection,
  accountId: string,
  contactId: string,
  requestedConversationId?: string | null,
): Promise<string | null> {
  const [rows] = requestedConversationId
    ? await connection.execute(
        `SELECT id
         FROM conversations
         WHERE id = ? AND account_id = ? AND contact_id = ?
         LIMIT 1`,
        [requestedConversationId, accountId, contactId],
      )
    : await connection.execute(
        `SELECT id
         FROM conversations
         WHERE account_id = ? AND contact_id = ?
         ORDER BY created_at ASC
         LIMIT 1`,
        [accountId, contactId],
      );
  const conversation = (rows as Array<{ id: string }>)[0];
  if (requestedConversationId && !conversation) {
    throw new PipelineLeadError(
      "Conversation does not belong to this contact and account.",
    );
  }
  return conversation?.id ?? null;
}

async function findOrCreateDefaultPipeline(
  connection: PoolConnection,
  accountId: string,
  ownerUserId: string,
): Promise<PipelineRow> {
  let [pipelineRows] = await connection.execute(
    `SELECT id
     FROM pipelines
     WHERE account_id = ?
     ORDER BY created_at ASC, id ASC
     LIMIT 1`,
    [accountId],
  );
  let pipeline = (pipelineRows as PipelineRow[])[0];

  if (!pipeline) {
    const [lockedAccountRows] = await connection.execute(
      `SELECT owner_user_id
       FROM accounts
       WHERE id = ?
       FOR UPDATE`,
      [accountId],
    );
    if (!(lockedAccountRows as Array<{ owner_user_id: string }>)[0]) {
      throw new PipelineLeadError("Account was not found.");
    }

    [pipelineRows] = await connection.execute(
      `SELECT id
       FROM pipelines
       WHERE account_id = ?
       ORDER BY created_at ASC, id ASC
       LIMIT 1
       FOR UPDATE`,
      [accountId],
    );
    pipeline = (pipelineRows as PipelineRow[])[0];

    if (!pipeline) {
      const pipelineId = randomUUID();
      await connection.execute(
        `INSERT INTO pipelines (id, account_id, user_id, name)
         VALUES (?, ?, ?, ?)`,
        [pipelineId, accountId, ownerUserId, "Sales Pipeline"],
      );
      pipeline = { id: pipelineId };

      const newLeadStageId = randomUUID();
      const stageValues = DEFAULT_STAGES.map((stage) => [
        stage.name === "New Lead" ? newLeadStageId : randomUUID(),
        pipelineId,
        stage.name,
        stage.color,
        stage.position,
      ]);
      const placeholders = DEFAULT_STAGES.map(() => "(?, ?, ?, ?, ?)").join(
        ", ",
      );
      await connection.execute(
        `INSERT INTO pipeline_stages (id, pipeline_id, name, color, position)
         VALUES ${placeholders}`,
        stageValues.flat(),
      );
    }
  }

  return pipeline;
}

export async function ensureAccountDefaultPipeline(
  accountId: string,
): Promise<string> {
  const connection = await mysqlPool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [accountRows] = await connection.execute(
      `SELECT owner_user_id
       FROM accounts
       WHERE id = ?
       LIMIT 1`,
      [accountId],
    );
    const account = (accountRows as Array<{ owner_user_id: string }>)[0];
    if (!account) {
      throw new PipelineLeadError("Account was not found.");
    }

    const pipeline = await findOrCreateDefaultPipeline(
      connection,
      accountId,
      account.owner_user_id,
    );

    await connection.commit();
    transactionStarted = false;
    return pipeline.id;
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("[pipeline-leads] Failed to roll back pipeline creation", rollbackError);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}

export async function ensureContactPipelineLead(
  accountId: string,
  userId: string,
  contactId: string,
  conversationId?: string | null,
): Promise<EnsuredPipelineLead> {
  const connection = await mysqlPool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [contactRows] = await connection.execute(
      `SELECT id, name, phone
       FROM contacts
       WHERE id = ? AND account_id = ?
       FOR UPDATE`,
      [contactId, accountId],
    );
    const contact = (contactRows as ContactRow[])[0];
    if (!contact) {
      throw new PipelineLeadError("Contact was not found in this account.");
    }

    const resolvedConversationId = await findConversationId(
      connection,
      accountId,
      contactId,
      conversationId,
    );

    const [existingRows] = await connection.execute(
      `SELECT id, pipeline_id, stage_id, contact_id, conversation_id
       FROM deals
       WHERE account_id = ?
         AND (
           contact_id = ?
           OR (? IS NOT NULL AND conversation_id = ?)
         )
       ORDER BY (contact_id = ?) DESC, created_at ASC, id ASC
       LIMIT 1
       FOR UPDATE`,
      [
        accountId,
        contactId,
        resolvedConversationId,
        resolvedConversationId,
        contactId,
      ],
    );
    const existing = (existingRows as ExistingDealRow[])[0];
    if (existing) {
      if (
        (!existing.contact_id || !existing.conversation_id) &&
        (existing.contact_id === null || resolvedConversationId)
      ) {
        await connection.execute(
          `UPDATE deals
           SET contact_id = COALESCE(contact_id, ?),
               conversation_id = COALESCE(conversation_id, ?)
           WHERE id = ? AND account_id = ?
             AND (contact_id IS NULL OR conversation_id IS NULL)`,
          [contactId, resolvedConversationId, existing.id, accountId],
        );
      }
      await connection.commit();
      transactionStarted = false;
      return {
        dealId: existing.id,
        pipelineId: existing.pipeline_id,
        stageId: existing.stage_id,
        created: false,
      };
    }

    const [accountRows] = await connection.execute(
      `SELECT owner_user_id, default_currency
       FROM accounts
       WHERE id = ?
       LIMIT 1`,
      [accountId],
    );
    const account = (accountRows as AccountRow[])[0];
    if (!account) {
      throw new PipelineLeadError("Account was not found.");
    }

    const pipeline = await findOrCreateDefaultPipeline(
      connection,
      accountId,
      account.owner_user_id,
    );

    const [lockedPipelineRows] = await connection.execute(
      `SELECT id
       FROM pipelines
       WHERE id = ? AND account_id = ?
       FOR UPDATE`,
      [pipeline.id, accountId],
    );
    if (!(lockedPipelineRows as PipelineRow[])[0]) {
      throw new PipelineLeadError("Default pipeline was not found.");
    }

    const [stageRows] = await connection.execute(
      `SELECT id
       FROM pipeline_stages
       WHERE pipeline_id = ? AND LOWER(TRIM(name)) = 'new lead'
       ORDER BY position ASC, id ASC
       LIMIT 1
       FOR UPDATE`,
      [pipeline.id],
    );
    let stage = (stageRows as StageRow[])[0];

    if (!stage) {
      const [positionRows] = await connection.execute(
        `SELECT COALESCE(MIN(position), 0) - 1 AS position
         FROM pipeline_stages
         WHERE pipeline_id = ?`,
        [pipeline.id],
      );
      const position =
        (positionRows as Array<{ position: number }>)[0]?.position ?? -1;
      const stageId = randomUUID();
      await connection.execute(
        `INSERT INTO pipeline_stages (id, pipeline_id, name, color, position)
         VALUES (?, ?, 'New Lead', '#3b82f6', ?)`,
        [stageId, pipeline.id, position],
      );
      stage = { id: stageId };
    }

    const dealId = randomUUID();
    const title = (contact.name?.trim() || contact.phone || "New Lead").slice(
      0,
      255,
    );
    await connection.execute(
      `INSERT INTO deals (
         id, account_id, user_id, pipeline_id, stage_id, contact_id,
         conversation_id, title, value, currency, status
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'open')`,
      [
        dealId,
        accountId,
        userId,
        pipeline.id,
        stage.id,
        contactId,
        resolvedConversationId,
        title,
        account.default_currency || "USD",
      ],
    );

    await connection.commit();
    transactionStarted = false;
    return {
      dealId,
      pipelineId: pipeline.id,
      stageId: stage.id,
      created: true,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("[pipeline-leads] Failed to roll back lead creation", rollbackError);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}
