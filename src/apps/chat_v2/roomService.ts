import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { findCreatedRoom, saveRoom, withRoomCreationLock } from './roomModel';

const deriveKey = promisify(scrypt);
const operationIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function createRoom(input: unknown) {
    if (!input || typeof input !== 'object') return { status: 'invalid' } as const;
    const { name, password, durationMinutes, operationId } = input as Record<string, unknown>;
    if (
        typeof name !== 'string' || !name.trim() || name.includes('\u0000') ||
        typeof password !== 'string' || !password.trim() ||
        typeof durationMinutes !== 'number' || !Number.isInteger(durationMinutes) ||
        durationMinutes < 1 || durationMinutes > 60 ||
        typeof operationId !== 'string' || !operationIdPattern.test(operationId)
    ) {
        return { status: 'invalid' } as const;
    }

    const existing = await findCreatedRoom(operationId);
    if (existing) return { status: 'replayed', room: existing } as const;

    const salt = randomBytes(16);
    const key = await deriveKey(password, salt, 64) as Buffer;
    const hash = `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
    const result = await withRoomCreationLock(client =>
        saveRoom(client, name.trim(), hash, durationMinutes, operationId),
    );
    if (!result) return { status: 'full' } as const;
    return { status: result.created ? 'created' : 'replayed', room: result.room } as const;
}

export { listRooms } from './roomModel';
