import { NextResponse } from 'next/server';
import pool from '@/lib/db/mysql';
import { requireRole, toErrorResponse } from '@/lib/auth/mysql-account';
import { sendReactionMessage } from '@/lib/whatsapp/meta-api';
import { decrypt } from '@/lib/whatsapp/encryption';
import { resolveContactSendTarget } from '@/lib/whatsapp/wa-identity';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

/**
 * POST /api/whatsapp/react
 *
 * Body: { message_id: <internal UUID>, emoji: <single emoji or "" to remove> }
 *
 * Sends the reaction to Meta and mirrors it into `message_reactions`
 * (delete on empty emoji). Customer-side reactions are handled by the
 * webhook — this route only writes `actor_type = 'agent'` rows.
 */
export async function POST(request: Request) {
  try {
    // Reacting is a write operation (`canSendMessages`), and it pushes the
    // reaction to Meta before mirroring it locally — so, as on /send, a
    // missing role check let a read-only viewer put a visible reaction on
    // the customer's message even though RLS blocked the local mirror.
    const { accountId, userId } = await requireRole('agent');

    const limit = checkRateLimit(`react:${userId}`, RATE_LIMITS.react);
    if (!limit.success) {
      return rateLimitResponse(limit);
    }

    const body = await request.json();
    const { message_id, emoji } = body as {
      message_id?: string;
      emoji?: string;
    };

    if (!message_id || typeof emoji !== 'string') {
      return NextResponse.json(
        { error: 'message_id and emoji are required' },
        { status: 400 }
      );
    }

    // Resolve target message + its conversation; verify ownership.
    let targetMessage:
      | {
          id: string;
          message_id: string | null;
          conversation_id: string;
          phone: string | null;
          wa_user_id: string | null;
        }
      | undefined;
    try {
      const [rows] = await pool.execute(
        `SELECT m.id, m.message_id, m.conversation_id, c.phone, c.wa_user_id
         FROM messages m
         JOIN conversations cv ON cv.id = m.conversation_id
         JOIN contacts c ON c.id = cv.contact_id
         WHERE m.id = ? AND cv.account_id = ?
         LIMIT 1`,
        [message_id, accountId]
      );
      targetMessage = (rows as (typeof targetMessage)[])[0];
    } catch (error) {
      console.error('[whatsapp/react] MySQL message lookup failed:', error);
      return NextResponse.json(
        { error: 'Failed to load message' },
        { status: 500 }
      );
    }

    if (!targetMessage) {
      return NextResponse.json({ error: 'Message not found' }, { status: 404 });
    }

    if (!targetMessage.message_id) {
      // No Meta ID yet — usually a sending/failed agent message. We can't
      // tell Meta to react to a message it never received.
      return NextResponse.json(
        {
          error: 'Cannot react to a message that has not been sent to WhatsApp',
        },
        { status: 400 }
      );
    }

    // Phone number, or the business-scoped user ID for a contact Meta
    // never gave us a number for (issue #519).
    const sendTarget = resolveContactSendTarget(targetMessage);
    if (!sendTarget) {
      return NextResponse.json(
        { error: 'Contact has no phone number or WhatsApp user ID' },
        { status: 400 }
      );
    }

    // WhatsApp config + access token. Account-scoped post-multi-user.
    let config: { phone_number_id: string; access_token: string } | undefined;
    try {
      const [rows] = await pool.execute(
        'SELECT phone_number_id, access_token FROM whatsapp_config WHERE account_id = ? LIMIT 1',
        [accountId]
      );
      config = (rows as (typeof config)[])[0];
    } catch (error) {
      console.error('[whatsapp/react] MySQL config lookup failed:', error);
      return NextResponse.json(
        { error: 'Failed to load WhatsApp configuration.' },
        { status: 500 }
      );
    }

    if (!config) {
      return NextResponse.json(
        { error: 'WhatsApp not configured.' },
        { status: 400 }
      );
    }

    const accessToken = decrypt(config.access_token);

    try {
      await sendReactionMessage({
        phoneNumberId: config.phone_number_id,
        accessToken,
        to: sendTarget.target,
        targetMessageId: targetMessage.message_id,
        emoji,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unknown Meta API error';
      console.error('[whatsapp/react] Meta send failed:', message);
      return NextResponse.json(
        { error: `Meta API error: ${message}` },
        { status: 502 }
      );
    }

    // Mirror into DB. Empty emoji = removal.
    if (emoji === '') {
      try {
        await pool.execute(
          `DELETE FROM message_reactions
           WHERE message_id = ? AND actor_type = 'agent' AND actor_id = ?`,
          [targetMessage.id, userId]
        );
      } catch (error) {
        console.error('[whatsapp/react] MySQL delete failed:', error);
        return NextResponse.json(
          { error: 'Reaction sent to Meta but DB delete failed' },
          { status: 500 }
        );
      }
    } else {
      // Upsert. The unique constraint (message_id, actor_type, actor_id)
      // lets us swap emoji in a single statement.
      try {
        await pool.execute(
          `INSERT INTO message_reactions
             (id, message_id, conversation_id, actor_type, actor_id, emoji)
           VALUES (UUID(), ?, ?, 'agent', ?, ?)
           ON DUPLICATE KEY UPDATE emoji = VALUES(emoji)`,
          [targetMessage.id, targetMessage.conversation_id, userId, emoji]
        );
      } catch (error) {
        console.error('[whatsapp/react] MySQL upsert failed:', error);
        return NextResponse.json(
          { error: 'Reaction sent to Meta but DB upsert failed' },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    // requireRole throws Unauthorized/Forbidden; toErrorResponse maps
    // those to 401/403 and collapses anything else to a generic 500.
    console.error('Error in WhatsApp react POST:', error);
    return toErrorResponse(error);
  }
}
