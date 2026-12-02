import { pool } from '../../../../db';
import type { QueryResultRow } from 'pg';

type ConversationRow = { id: number; title: string; created_at: Date };
type TurnRow = {
    id: number;
    conversation_id: number;
    prompt: string;
    response_text: string;
    created_at: Date;
};

function toConversation(row: ConversationRow) {
    return { id: row.id, title: row.title, createdAt: row.created_at.toISOString() };
}

function toTurn(row: TurnRow) {
    return {
        id: row.id,
        conversationId: row.conversation_id,
        prompt: row.prompt,
        responseText: row.response_text,
        createdAt: row.created_at.toISOString(),
    };
}

export class WriteOutcomeUnknown extends Error {}

async function insert<Row extends QueryResultRow>(sql: string, values: unknown[]): Promise<Row> {
    const client = await pool.connect();
    try {
        const { rows } = await client.query<Row>(sql, values);
        if (!rows[0]) throw new WriteOutcomeUnknown();
        return rows[0];
    } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (typeof code === 'string' && /^(22|23|42)[0-9A-Z]{3}$/.test(code)) throw error;
        throw new WriteOutcomeUnknown();
    } finally {
        client.release();
    }
}

export async function listConversations() {
    const { rows } = await pool.query<ConversationRow>(
        'SELECT id, title, created_at FROM ai_conversations ORDER BY created_at DESC, id DESC',
    );
    return rows.map(toConversation);
}

export async function createConversation(title: string) {
    const row = await insert<ConversationRow>(
        'INSERT INTO ai_conversations (title) VALUES ($1) RETURNING id, title, created_at',
        [title],
    );
    return toConversation(row);
}

export async function conversationExists(id: number): Promise<boolean> {
    const { rows } = await pool.query('SELECT 1 FROM ai_conversations WHERE id = $1', [id]);
    return rows.length > 0;
}

const turnColumns = 'id, conversation_id, prompt, response_text, created_at';

export async function listTurns(conversationId: number, limit: 5 | 20) {
    const { rows } = await pool.query<TurnRow>(
        `SELECT ${turnColumns}
         FROM (
             SELECT ${turnColumns}
             FROM ai_conversation_turns
             WHERE conversation_id = $1
             ORDER BY created_at DESC, id DESC
             LIMIT $2
         ) AS latest_turns
         ORDER BY created_at ASC, id ASC`,
        [conversationId, limit],
    );
    return rows.map(toTurn);
}

export async function saveTurn(conversationId: number, prompt: string, responseText: string) {
    const row = await insert<TurnRow>(
        `INSERT INTO ai_conversation_turns (conversation_id, prompt, response_text)
         VALUES ($1, $2, $3) RETURNING ${turnColumns}`,
        [conversationId, prompt, responseText],
    );
    return toTurn(row);
}
