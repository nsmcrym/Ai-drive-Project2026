import type { Request, Response } from 'express';
import { createRoom, listRooms } from './roomService';

export function showPage(_req: Request, res: Response): void {
    res.render('chat_v2/index', {
        socketPath: process.env.VERCEL === '1' ? '/api/chat-v2-socket/socket.io' : '/socket.io',
    });
}

export async function getRooms(_req: Request, res: Response): Promise<void> {
    res.set('Cache-Control', 'no-store');
    try {
        res.json({ rooms: await listRooms() });
    } catch {
        console.error('chat_v2 rooms list unavailable');
        res.status(503).json({ message: '一覧を取得できません。時間をおいて再試行してください。' });
    }
}

export async function postRoom(req: Request, res: Response): Promise<void> {
    try {
        const result = await createRoom(req.body);
        switch (result.status) {
            case 'invalid':
                res.status(400).json({ message: '名前とパスワードを入力し、維持時間を1〜60分の整数で指定してください。' });
                return;
            case 'full':
                res.status(409).json({ message: '開催中のルームは最大5部屋です。空きができてから再試行してください。' });
                return;
            default:
                res.status(result.status === 'created' ? 201 : 200).json({ room: result.room });
        }
    } catch {
        console.error('chat_v2 room creation unavailable');
        res.status(503).json({ message: '作成結果を確認できません。一覧を確認してから再試行してください。' });
    }
}
