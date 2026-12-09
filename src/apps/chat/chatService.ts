import type { Server as HttpServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Server } from 'socket.io';
import { validateChatMessage } from './chatController';
import { claimChatSeat, getChatHistory, getChatMessagesAfter, releaseChatSeat, renewChatSeat, saveChatMessage } from './chatModel';
import type { Seat } from './chatModel';

type Reply = (result: object) => void;
const roomId = 'default';
const leaseDuration = 30_000;

function reject(ack: Reply, code: string, message: string): void {
    ack({ ok: false, code, message });
}

export function attachChatSocket(httpServer: HttpServer): Server {
    const io = new Server(httpServer);
    io.on('connection', socket => {
        console.info('chat connected');
        let seat: Seat | null = null;
        let joinedUntil = 0;
        let joining = false;
        let sending = false;
        let cursor = '0';
        let syncing = false;

        async function leave(): Promise<void> {
            const previous = seat;
            seat = null;
            joinedUntil = 0;
            await socket.leave(roomId);
            if (previous) {
                try {
                    await releaseChatSeat(previous);
                } catch {
                    console.warn('chat seat release failed');
                }
            }
        }

        async function syncMessages(): Promise<void> {
            const current = seat;
            if (!current || joining || syncing) return;
            syncing = true;
            try {
                const items = performance.now() < joinedUntil
                    ? await getChatMessagesAfter(current, cursor)
                    : null;
                if (seat !== current || !socket.connected) return;
                if (items && performance.now() < joinedUntil) {
                    for (const item of items) {
                        socket.emit('chat:message', item);
                        cursor = item.id;
                    }
                    return;
                }
            } catch {
                console.warn('chat message sync failed');
            } finally {
                syncing = false;
            }
            if (seat === current) {
                await leave();
                socket.emit('chat:unavailable', { code: 'UNAVAILABLE' });
            }
        }

        const syncTimer = setInterval(() => void syncMessages(), 1000);
        syncTimer.unref();

        socket.on('chat:join', async (_payload: unknown, ack: Reply) => {
            if (typeof ack !== 'function') return;
            if (seat && performance.now() < joinedUntil) {
                ack({ ok: true, roomId });
                return;
            }
            if (joining) {
                reject(ack, 'UNAVAILABLE', '入室を処理しています。');
                return;
            }
            joining = true;
            try {
                if (seat) await leave();
                const startedAt = performance.now();
                seat = await claimChatSeat(roomId, randomUUID());
                if (!seat) {
                    reject(ack, 'ROOM_FULL', '満席です。');
                    return;
                }
                if (!socket.connected || performance.now() >= startedAt + leaseDuration) {
                    await leave();
                    reject(ack, 'UNAVAILABLE', '入室できませんでした。');
                    return;
                }
                const current = seat;
                const history = await getChatHistory(current);
                if (!history || !socket.connected || seat !== current || performance.now() >= startedAt + leaseDuration) {
                    await leave();
                    reject(ack, 'UNAVAILABLE', '入室できませんでした。');
                    return;
                }
                cursor = history.cursor;
                joinedUntil = startedAt + leaseDuration;
                ack({ ok: true, roomId });
            } catch {
                await leave();
                console.warn('chat join failed');
                reject(ack, 'UNAVAILABLE', '入室できませんでした。');
            } finally {
                joining = false;
            }
        });

        socket.on('chat:history', async (_payload: unknown, ack: Reply) => {
            if (typeof ack !== 'function') return;
            const current = seat;
            if (!current || performance.now() >= joinedUntil) {
                reject(ack, 'NOT_JOINED', '先に入室してください。');
                return;
            }
            try {
                const history = await getChatHistory(current);
                if (!history || seat !== current || !socket.connected || performance.now() >= joinedUntil) {
                    reject(ack, 'NOT_JOINED', '席の有効期限が切れました。');
                    return;
                }
                ack({ ok: true, items: history.items });
            } catch {
                console.warn('chat history failed');
                reject(ack, 'HISTORY_FAILED', '履歴を取得できませんでした。');
            }
        });

        socket.on('chat:send', async (payload: unknown, ack: Reply) => {
            if (typeof ack !== 'function') return;
            if (!seat || performance.now() >= joinedUntil) {
                reject(ack, 'NOT_JOINED', '先に入室してください。');
                return;
            }
            const input = validateChatMessage(payload);
            if (!input) {
                reject(ack, 'INVALID_INPUT', 'ユーザー名とコメントを確認してください。');
                return;
            }
            if (sending) {
                reject(ack, 'UNAVAILABLE', '前の投稿を処理しています。');
                return;
            }
            sending = true;
            try {
                const item = await saveChatMessage(seat, input.username, input.comment);
                if (!item) {
                    reject(ack, 'NOT_JOINED', '席の有効期限が切れました。');
                    return;
                }
                ack({ ok: true, id: item.id });
                // 別接続・別プロセスも同じカーソル方式で取得する。
                void syncMessages();
            } catch (error) {
                console.warn('chat save failed');
                const code = (error as { code?: unknown } | null)?.code;
                if (typeof code === 'string' && /^(22|23|42)[0-9A-Z]{3}$/.test(code)) {
                    reject(ack, 'SAVE_FAILED', '投稿を保存できませんでした。');
                } else {
                    reject(ack, 'SAVE_RESULT_UNKNOWN', '保存結果を確認できませんでした。再送前に履歴を確認してください。');
                }
            } finally {
                sending = false;
            }
        });

        let renewing = false;
        const renewal = setInterval(async () => {
            const current = seat;
            if (!current || joining || renewing) return;
            renewing = true;
            const startedAt = performance.now();
            try {
                if (await renewChatSeat(current) && performance.now() < startedAt + leaseDuration) {
                    if (seat === current) {
                        joinedUntil = startedAt + leaseDuration;
                    }
                    return;
                }
            } catch {
                console.warn('chat seat renewal failed');
            } finally {
                renewing = false;
            }
            if (seat === current) {
                await leave();
                socket.emit('chat:unavailable', { code: 'UNAVAILABLE' });
            }
        }, 10_000);
        renewal.unref();
        socket.on('disconnect', () => {
            clearInterval(syncTimer);
            clearInterval(renewal);
            void leave();
        });
    });
    return io;
}
