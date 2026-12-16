import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../../../db';

export interface Room {
    id: string;
    name: string;
    endsAt: Date;
}

const publicColumns = 'id, name, ends_at AS "endsAt"';
const activeRoom = 'ended_at IS NULL AND ends_at > statement_timestamp()';

export async function listRooms(): Promise<Room[]> {
    const result = await pool.query<Room>(
        `SELECT ${publicColumns} FROM chat_v2_rooms WHERE ${activeRoom} ORDER BY ends_at, id`,
    );
    return result.rows;
}

export async function findCreatedRoom(operationId: string): Promise<Room | undefined> {
    const result = await pool.query<Room>(
        `SELECT ${publicColumns} FROM chat_v2_rooms WHERE operation_id = $1`, [operationId],
    );
    return result.rows[0];
}

export async function withRoomCreationLock<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let discard = false;
    try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        const guard = await client.query('SELECT id FROM chat_v2_room_guard WHERE id = 1 FOR UPDATE');
        if (guard.rowCount !== 1) throw new Error('Chat V2 room guard is missing');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch {
            discard = true;
        }
        throw error;
    } finally {
        client.release(discard);
    }
}

export async function saveRoom(
    client: PoolClient, name: string, hash: string, durationMinutes: number, operationId: string,
): Promise<{ room: Room; created: boolean } | undefined> {
    const existing = await client.query<Room>(
        `SELECT ${publicColumns} FROM chat_v2_rooms WHERE operation_id = $1`, [operationId],
    );
    if (existing.rows[0]) return { room: existing.rows[0], created: false };

    const inserted = await client.query<Room>(
        `INSERT INTO chat_v2_rooms (id, name, password_hash, operation_id, created_at, ends_at)
         SELECT $1, $2, $3, $4, statement_timestamp(),
                statement_timestamp() + $5::integer * INTERVAL '1 minute'
         WHERE (SELECT count(*) FROM chat_v2_rooms WHERE ${activeRoom}) < 5
         RETURNING ${publicColumns}`,
        [randomUUID(), name, hash, operationId, durationMinutes],
    );
    if (inserted.rows[0]) return { room: inserted.rows[0], created: true };
}
