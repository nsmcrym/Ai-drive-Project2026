import { ChatFailure, fields, isUuid } from './membershipService';
import { readMessages, writeMessage } from './messageModel';
import { lockRoom, roomTransaction } from './seatModel';
import type { Seat } from './seatModel';

export async function history(seat: Seat, after?: string) {
    const result = await readMessages(seat, after);
    if (!result.active) throw new ChatFailure('ROOM_ENDED', 'このルームは終了しました。');
    if (!result.allowed) throw new ChatFailure('INVALID_SEAT', '入室情報が無効です。');
    return result.messages;
}

export async function post(seat: Seat, payload: unknown) {
    const { username, comment, operationId } = fields(payload);
    if (typeof username !== 'string' || typeof comment !== 'string' || !isUuid(operationId) ||
        !username.trim() || !comment.trim() || username.includes('\u0000') || comment.includes('\u0000')) {
        throw new ChatFailure('INVALID_INPUT', 'ユーザー名とコメントを入力してください。');
    }
    return roomTransaction(async client => {
        if (!(await lockRoom(client, seat.roomId))?.active) {
            throw new ChatFailure('ROOM_ENDED', 'このルームは終了しました。');
        }
        const id = await writeMessage(client, seat, username.trim(), comment.trim(), operationId);
        if (!id) throw new ChatFailure('INVALID_SEAT', '入室情報が無効か、ルームが終了しました。');
        return id;
    });
}
