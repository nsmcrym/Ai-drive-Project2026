import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import { admit, ChatFailure, fields, leave } from './membershipService';
import { history, post } from './messageService';
import { releaseExpiredRoomSeats } from './seatModel';
import type { Seat } from './seatModel';

const instanceId = randomUUID();
type Ack = (result: object) => void;

export function attachChatV2Socket(io: Server): void {
    const namespace = io.of('/chat-v2');
    let sweeping = false;
    const sweep = setInterval(async () => {
        if (sweeping || namespace.sockets.size === 0) return;
        sweeping = true;
        try { await releaseExpiredRoomSeats(); } catch {
            console.warn('chat_v2 expiry sync unavailable');
        } finally { sweeping = false; }
    }, 5000);
    sweep.unref();
    io.httpServer.once('close', () => clearInterval(sweep));

    namespace.on('connection', socket => {
        const origin = socket.handshake.headers.origin;
        try {
            if (origin && new URL(origin).host !== socket.handshake.headers.host) {
                socket.disconnect();
                return;
            }
        } catch {
            socket.disconnect();
            return;
        }
        console.info('chat_v2 connected', { instanceId, socketId: socket.id });
        let seat: Seat | undefined;
        let cursor: string | undefined;
        let busy = false;
        let degraded = false;

        function requireSeat(payload: unknown): Seat {
            if (!seat || fields(payload).roomId !== seat.roomId) {
                throw new ChatFailure('INVALID_SEAT', 'このルームへの入室が必要です。');
            }
            return seat;
        }

        function reportFailure(error: unknown, current: Seat | undefined) {
            if (error instanceof ChatFailure) {
                if (current && seat === current && ['ROOM_ENDED', 'INVALID_SEAT'].includes(error.code)) {
                    seat = undefined;
                    cursor = undefined;
                    socket.emit('room:ended', { roomId: current.roomId, code: error.code, message: error.message });
                }
                return { ok: false, code: error.code, message: error.message };
            }
            console.warn('chat_v2 DB operation unavailable', { instanceId });
            return { ok: false, code: 'UNAVAILABLE', message: '処理結果を確認できません。通信の復旧後に確認してください。' };
        }

        function onRequest(event: string, work: (payload: unknown) => Promise<object>) {
            socket.on(event, async (payload: unknown, ack: Ack) => {
                if (typeof ack !== 'function') return;
                if (busy) {
                    ack({ ok: false, code: 'BUSY', message: '処理中です。少し待って再試行してください。' });
                    return;
                }
                busy = true;
                const current = seat;
                try {
                    ack({ ok: true, ...await work(payload) });
                } catch (error) {
                    ack(reportFailure(error, current));
                } finally {
                    busy = false;
                }
            });
        }

        async function enter(payload: unknown, resume: boolean) {
            if (seat) throw new ChatFailure('ALREADY_JOINED', '先に現在のルームを退出してください。');
            seat = await admit(payload, socket.handshake.address, resume);
            cursor = undefined;
            return { roomId: seat.roomId, seatId: seat.id };
        }

        onRequest('room:join', payload => enter(payload, false));
        onRequest('room:resume', payload => enter(payload, true));
        onRequest('room:history', async payload => {
            const current = requireSeat(payload);
            const messages = await history(current);
            cursor = messages.at(-1)?.id ?? '0';
            return { roomId: current.roomId, messages };
        });
        onRequest('room:post', async payload => {
            if (degraded) throw new ChatFailure('UNAVAILABLE', '同期を復旧してから投稿してください。');
            return { id: await post(requireSeat(payload), payload) };
        });
        onRequest('room:leave', async payload => {
            await leave(requireSeat(payload));
            seat = undefined;
            cursor = undefined;
            degraded = false;
            return {};
        });

        // Every instance reads committed messages from the same Neon database.
        let polling = false;
        const timer = setInterval(async () => {
            const current = seat;
            const after = cursor;
            if (!current || after === undefined || busy || polling) return;
            polling = true;
            try {
                const messages = await history(current, after);
                if (seat !== current || cursor !== after || busy) return;
                for (const message of messages) socket.emit('room:message', { roomId: current.roomId, message });
                cursor = messages.at(-1)?.id ?? after;
                if (degraded) socket.emit('room:sync', { roomId: current.roomId, available: true });
                degraded = false;
            } catch (error) {
                if (seat !== current || cursor !== after || busy) return;
                const result = reportFailure(error, current);
                if (result.code === 'UNAVAILABLE' && !degraded) {
                    degraded = true;
                    socket.emit('room:sync', { roomId: current.roomId, available: false });
                }
            } finally {
                polling = false;
            }
        }, 1500);
        timer.unref();
        socket.once('disconnect', () => {
            clearInterval(timer);
            seat = undefined;
            cursor = undefined;
        });
    });
}
