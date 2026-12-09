import type { PoolClient } from 'pg';
import { pool } from '../../../db';

type MessageRow = {
    id: string;
    room_id: string;
    username: string;
    comment: string;
    created_at: Date;
};

export type Seat = { roomId: string; seatNo: number; leaseId: string };

function toMessage(row: MessageRow) {
    return {
        id: row.id,
        roomId: row.room_id,
        username: row.username,
        comment: row.comment,
        createdAt: row.created_at.toISOString(),
    };
}

async function transaction<T>(
    begin: 'BEGIN' | 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
    operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
    const client = await pool.connect();
    let discardClient = false;
    try {
        await client.query(begin);
        const result = await operation(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch {
            discardClient = true;
        }
        throw error;
    } finally {
        client.release(discardClient);
    }
}

export async function claimChatSeat(roomId: string, leaseId: string): Promise<Seat | null> {
    return transaction('BEGIN', async client => {
        await client.query('INSERT INTO chat_rooms (id) VALUES ($1) ON CONFLICT DO NOTHING', [roomId]);
        await client.query('SELECT id FROM chat_rooms WHERE id = $1 FOR UPDATE', [roomId]);
        await client.query(
            'DELETE FROM chat_room_seats WHERE room_id = $1 AND expires_at <= clock_timestamp()',
            [roomId],
        );
        const { rows } = await client.query<{ seat_no: number }>(
            `INSERT INTO chat_room_seats (room_id, seat_no, lease_id, expires_at)
             SELECT $1, candidate.seat_no, $2, clock_timestamp() + interval '30 seconds'
             FROM generate_series(1, 5) AS candidate(seat_no)
             WHERE NOT EXISTS (
                 SELECT 1 FROM chat_room_seats AS occupied
                 WHERE occupied.room_id = $1 AND occupied.seat_no = candidate.seat_no
             )
             ORDER BY candidate.seat_no LIMIT 1
             RETURNING seat_no`,
            [roomId, leaseId],
        );
        return rows[0] ? { roomId, seatNo: rows[0].seat_no, leaseId } : null;
    });
}

export async function renewChatSeat(seat: Seat): Promise<boolean> {
    const result = await pool.query(
        `UPDATE chat_room_seats SET expires_at = clock_timestamp() + interval '30 seconds'
         WHERE room_id = $1 AND seat_no = $2 AND lease_id = $3 AND expires_at > clock_timestamp()`,
        [seat.roomId, seat.seatNo, seat.leaseId],
    );
    return result.rowCount === 1;
}

export async function releaseChatSeat(seat: Seat): Promise<void> {
    await pool.query(
        'DELETE FROM chat_room_seats WHERE room_id = $1 AND seat_no = $2 AND lease_id = $3',
        [seat.roomId, seat.seatNo, seat.leaseId],
    );
}

export async function saveChatMessage(seat: Seat, username: string, comment: string) {
    return transaction('BEGIN', async client => {
        // 同じルーム内の保存順と同期用IDの順序をそろえる。
        const room = await client.query('SELECT id FROM chat_rooms WHERE id = $1 FOR UPDATE', [seat.roomId]);
        if (room.rowCount === 0) return null;

        const result = await client.query<MessageRow>(
            `INSERT INTO chat_messages (room_id, username, comment)
             SELECT room_id, $4, $5 FROM chat_room_seats
             WHERE room_id = $1 AND seat_no = $2 AND lease_id = $3
               AND expires_at > clock_timestamp()
             RETURNING id::text AS id, room_id, username, comment, created_at`,
            [seat.roomId, seat.seatNo, seat.leaseId, username, comment],
        );
        return result.rows[0] ? toMessage(result.rows[0]) : null;
    });
}

export async function getChatHistory(seat: Seat) {
    return transaction('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', async client => {
        const validSeat = await client.query(
            `SELECT 1 FROM chat_room_seats
             WHERE room_id = $1 AND seat_no = $2 AND lease_id = $3 AND expires_at > clock_timestamp()`,
            [seat.roomId, seat.seatNo, seat.leaseId],
        );
        if (validSeat.rowCount === 0) return null;

        const history = await client.query<MessageRow>(
            `SELECT id::text AS id, room_id, username, comment, created_at
             FROM (
                 SELECT id, room_id, username, comment, created_at
                 FROM chat_messages
                 WHERE room_id = $1
                 ORDER BY created_at DESC, id DESC
                 LIMIT 20
             ) AS latest
             ORDER BY latest.created_at ASC, latest.id ASC`,
            [seat.roomId],
        );
        const cursor = await client.query<{ id: string }>(
            'SELECT COALESCE(MAX(id), 0)::text AS id FROM chat_messages WHERE room_id = $1',
            [seat.roomId],
        );
        return { items: history.rows.map(toMessage), cursor: cursor.rows[0].id };
    });
}

export async function getChatMessagesAfter(seat: Seat, cursor: string) {
    const { rows } = await pool.query<MessageRow | { id: null }>(
        `SELECT batch.id::text AS id, batch.room_id, batch.username, batch.comment, batch.created_at
         FROM chat_room_seats AS active
         LEFT JOIN LATERAL (
             SELECT id, room_id, username, comment, created_at
             FROM chat_messages
             WHERE room_id = active.room_id AND id > $4::bigint
             ORDER BY id ASC LIMIT 100
         ) AS batch ON true
         WHERE active.room_id = $1 AND active.seat_no = $2 AND active.lease_id = $3
           AND active.expires_at > clock_timestamp()
         ORDER BY batch.id ASC`,
        [seat.roomId, seat.seatNo, seat.leaseId, cursor],
    );
    if (rows.length === 0) return null;
    return rows.filter((row): row is MessageRow => row.id !== null).map(toMessage);
}
