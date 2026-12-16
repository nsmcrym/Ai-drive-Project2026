import { createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import {
    activeTabSeat, claimSeat, lockRoom, refundPasswordAttempt, releaseExpiredSeats,
    releaseSeat, reservePasswordAttempt, resumeSeat, roomTransaction,
} from './seatModel';
import type { Seat } from './seatModel';

const deriveKey = promisify(scrypt);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
    return typeof value === 'string' && uuid.test(value);
}

export function fields(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export class ChatFailure extends Error {
    constructor(readonly code: string, message: string) { super(message); }
}

export async function admit(payload: unknown, source: string, resume: boolean): Promise<Seat> {
    const { roomId, tabId, seatId, token, password } = fields(payload);
    if (!isUuid(roomId) || !isUuid(tabId) || !isUuid(seatId) ||
        typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token) ||
        (!resume && (typeof password !== 'string' || !password.trim()))) {
        throw new ChatFailure('INVALID_INPUT', '入室情報を確認してください。');
    }
    const hash = createHash('sha256').update(token).digest('hex');
    const result = await roomTransaction(async client => {
        await releaseExpiredSeats(client, tabId);
        const room = await lockRoom(client, roomId);
        if (!room?.active) return new ChatFailure('ROOM_ENDED', 'このルームは終了しました。');
        if (resume) {
            return await resumeSeat(client, roomId, tabId, seatId, hash)
                ?? new ChatFailure('INVALID_SEAT', '入室情報が無効です。');
        }
        if (!await reservePasswordAttempt(client, roomId, source)) {
            return new ChatFailure('RATE_LIMITED', '試行回数の上限です。時間をおいて再試行してください。');
        }
        const [scheme, salt, stored] = room.password_hash.split(':');
        if (scheme !== 'scrypt' || !/^[0-9a-f]{32}$/.test(salt) || !/^[0-9a-f]{128}$/.test(stored)) {
            throw new Error('Invalid room password hash format');
        }
        const key = await deriveKey(password as string, Buffer.from(salt, 'hex'), 64) as Buffer;
        if (!timingSafeEqual(key, Buffer.from(stored, 'hex'))) {
            return new ChatFailure('INVALID_PASSWORD', 'パスワードが一致しません。');
        }
        await refundPasswordAttempt(client, roomId, source);
        const seat = await claimSeat(client, roomId, tabId, seatId, hash);
        if (seat) return seat;
        if (await activeTabSeat(client, tabId)) {
            return new ChatFailure('TAB_ALREADY_JOINED', 'このタブは入室済みです。先に退出してください。');
        }
        if (!(await lockRoom(client, roomId))?.active) {
            return new ChatFailure('ROOM_ENDED', 'このルームは終了しました。');
        }
        return new ChatFailure('ROOM_FULL', 'このルームは満席です。');
    });
    if (result instanceof ChatFailure) throw result;
    return result;
}

export async function leave(seat: Seat): Promise<void> {
    await roomTransaction(async client => {
        await lockRoom(client, seat.roomId);
        if (!await releaseSeat(client, seat)) throw new ChatFailure('INVALID_SEAT', '入室情報が無効です。');
    });
}
