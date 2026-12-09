import type { RequestHandler } from 'express';

export const showChat: RequestHandler = (_req, res) => {
    res.render('chat/index', { title: 'リアルタイムチャット' });
};

export function validateChatMessage(payload: unknown) {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
    const { username, comment } = payload as Record<string, unknown>;
    if (typeof username !== 'string' || typeof comment !== 'string') return null;
    const name = username.trim();
    const text = comment.trim();
    const invalid = /[\u0000\uD800-\uDFFF]/u;
    if (!name || !text || invalid.test(name) || invalid.test(text)) return null;
    if (Array.from(name).length > 30 || Array.from(text).length > 500) return null;
    return { username: name, comment: text };
}
