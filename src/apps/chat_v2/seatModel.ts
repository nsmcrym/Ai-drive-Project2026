import type { PoolClient } from 'pg';
import { pool } from '../../../db';

export interface Seat {
    id: string;
    roomId: string;
    generation: string;
}

export async function roomTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let discard = false;
    try {
        await client.query('BEGIN');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        try { await client.query('ROLLBACK'); } catch { discard = true; }
        throw error;
    } finally {
        client.release(discard);
    }
}

export async function lockRoom(client: PoolClient, roomId: string) {
    const locked = await client.query('SELECT id FROM chat_v2_rooms WHERE id = $1 FOR UPDATE', [roomId]);
    if (locked.rowCount !== 1) return undefined;
    const result = await client.query<{ password_hash: string; active: boolean }>(
        `SELECT password_hash, ended_at IS NULL AND ends_at > statement_timestamp() AS active
         FROM chat_v2_rooms WHERE id = $1`, [roomId],
    );
    return result.rows[0];
}

export async function releaseExpiredSeats(client: PoolClient, tabId: string) {
    await client.query(
        `UPDATE chat_v2_seats s SET released_at = statement_timestamp()
         FROM chat_v2_rooms r WHERE s.room_id = r.id AND s.tab_id = $1
         AND s.released_at IS NULL AND (r.ended_at IS NOT NULL OR r.ends_at <= statement_timestamp())`,
        [tabId],
    );
}

export async function reservePasswordAttempt(client: PoolClient, roomId: string, source: string) {
    const result = await client.query(
        `INSERT INTO chat_v2_password_attempts AS a (room_id, source_id, attempt_count, window_started_at)
         VALUES ($1, $2, 1, statement_timestamp())
         ON CONFLICT (room_id, source_id) DO UPDATE SET
           attempt_count = CASE WHEN a.window_started_at <= statement_timestamp() - INTERVAL '5 minutes'
             THEN 1 ELSE a.attempt_count + 1 END,
           window_started_at = CASE WHEN a.window_started_at <= statement_timestamp() - INTERVAL '5 minutes'
             THEN statement_timestamp() ELSE a.window_started_at END
         WHERE a.attempt_count < 5 OR a.window_started_at <= statement_timestamp() - INTERVAL '5 minutes'
         RETURNING attempt_count`, [roomId, source],
    );
    return result.rowCount === 1;
}

export async function refundPasswordAttempt(client: PoolClient, roomId: string, source: string) {
    await client.query(
        'UPDATE chat_v2_password_attempts SET attempt_count = attempt_count - 1 WHERE room_id = $1 AND source_id = $2',
        [roomId, source],
    );
}

const seatColumns = 'id, room_id AS "roomId", connection_generation::text AS generation';

export async function claimSeat(client: PoolClient, roomId: string, tabId: string, seatId: string, hash: string) {
    const result = await client.query<Seat>(
        `INSERT INTO chat_v2_seats (id, room_id, tab_id, seat_number, token_hash)
         SELECT $3, $1, $2, n, $4 FROM generate_series(1, 5) AS slots(n)
         WHERE NOT EXISTS (
             SELECT 1 FROM chat_v2_seats WHERE room_id = $1 AND seat_number = n AND released_at IS NULL
         )
         AND EXISTS (SELECT 1 FROM chat_v2_rooms WHERE id = $1 AND ended_at IS NULL AND ends_at > statement_timestamp())
         ORDER BY n LIMIT 1
         ON CONFLICT DO NOTHING RETURNING ${seatColumns}`, [roomId, tabId, seatId, hash],
    );
    return result.rows[0];
}

export async function activeTabSeat(client: PoolClient, tabId: string) {
    const result = await client.query('SELECT 1 FROM chat_v2_seats WHERE tab_id = $1 AND released_at IS NULL', [tabId]);
    return result.rowCount === 1;
}

export async function resumeSeat(client: PoolClient, roomId: string, tabId: string, seatId: string, hash: string) {
    const result = await client.query<Seat>(
        `UPDATE chat_v2_seats SET connection_generation = connection_generation + 1
         WHERE id = $1 AND room_id = $2 AND tab_id = $3 AND token_hash = $4 AND released_at IS NULL
         AND EXISTS (SELECT 1 FROM chat_v2_rooms WHERE id = $2 AND ended_at IS NULL AND ends_at > statement_timestamp())
         RETURNING ${seatColumns}`, [seatId, roomId, tabId, hash],
    );
    return result.rows[0];
}

export async function releaseSeat(client: PoolClient, seat: Seat) {
    const result = await client.query(
        `UPDATE chat_v2_seats SET released_at = COALESCE(released_at, statement_timestamp()), token_hash = ''
         WHERE id = $1 AND room_id = $2 AND connection_generation = $3 RETURNING id`,
        [seat.id, seat.roomId, seat.generation],
    );
    return result.rowCount === 1;
}

export async function releaseExpiredRoomSeats() {
    await pool.query(`UPDATE chat_v2_seats s SET released_at = statement_timestamp(), token_hash = ''
        FROM chat_v2_rooms r WHERE r.id = s.room_id AND s.released_at IS NULL
        AND (r.ended_at IS NOT NULL OR r.ends_at <= statement_timestamp())`);
}
