import { pool } from '../../../db';
import type { PoolClient } from 'pg';
import type { Seat } from './seatModel';

export interface Message {
    id: string;
    username: string;
    comment: string;
    createdAt: Date;
}

const columns = 'id::text AS id, username, comment, created_at AS "createdAt"';
const roomActive = 'r.ended_at IS NULL AND r.ends_at > statement_timestamp()';

export async function readMessages(seat: Seat, after?: string) {
    const result = await pool.query<Message & { active: boolean; allowed: boolean }>(
        `SELECT ${roomActive} AS active, s.id IS NOT NULL AS allowed, messages.*
         FROM chat_v2_rooms r
         LEFT JOIN chat_v2_seats s ON s.room_id = r.id AND s.id = $2
            AND s.connection_generation = $3 AND s.released_at IS NULL
         LEFT JOIN LATERAL (
             SELECT ${columns} FROM chat_v2_messages m
             WHERE m.room_id = r.id AND s.id IS NOT NULL AND ${roomActive}
             ${after === undefined ? 'ORDER BY m.id DESC LIMIT 20' : 'AND m.id > $4 ORDER BY m.id LIMIT 100'}
         ) messages ON true WHERE r.id = $1
         ORDER BY messages.id::bigint ASC`,
        after === undefined ? [seat.roomId, seat.id, seat.generation] : [seat.roomId, seat.id, seat.generation, after],
    );
    const state = result.rows[0];
    return {
        active: state?.active ?? false,
        allowed: state?.allowed ?? false,
        messages: result.rows.filter(row => row.id !== null).map(({ id, username, comment, createdAt }) =>
            ({ id, username, comment, createdAt })),
    };
}

export async function writeMessage(
    client: PoolClient, seat: Seat, username: string, comment: string, operationId: string,
) {
    const result = await client.query<{ id: string }>(
        `INSERT INTO chat_v2_messages (room_id, seat_id, username, comment, operation_id)
         SELECT r.id, s.id, $4, $5, $6
         FROM chat_v2_rooms r JOIN chat_v2_seats s ON s.room_id = r.id
         WHERE r.id = $1 AND s.id = $2 AND s.connection_generation = $3 AND s.released_at IS NULL
         AND ${roomActive}
         ON CONFLICT (seat_id, operation_id) DO UPDATE SET operation_id = excluded.operation_id
         RETURNING id::text`,
        [seat.roomId, seat.id, seat.generation, username, comment, operationId],
    );
    return result.rows[0]?.id;
}
