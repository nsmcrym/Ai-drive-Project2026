import type { Request, Response } from 'express';
import {
    conversationExists, createConversation, listConversations, listTurns, saveTurn, WriteOutcomeUnknown,
} from './aiV2Model';
import { generateConversationAnswer } from './aiV2Service';

export class AiV2Error extends Error {
    constructor(readonly status: number, readonly code: string, message: string) {
        super(message);
    }
}

function validateText(value: unknown, maxLength: number, label: string): string {
    if (typeof value !== 'string' || /[\u0000\uD800-\uDFFF]/u.test(value)) {
        throw new AiV2Error(400, 'BAD_REQUEST', `${label}を確認してください。`);
    }
    const text = value.trim();
    const length = Array.from(text).length;
    if (length < 1 || length > maxLength) {
        throw new AiV2Error(422, 'VALIDATION_ERROR', `${label}は1〜${maxLength}文字で入力してください。`);
    }
    return text;
}

async function databaseOperation<T>(operation: () => Promise<T>, code: string, message: string): Promise<T> {
    try {
        return await operation();
    } catch (error) {
        if (error instanceof WriteOutcomeUnknown) {
            throw new AiV2Error(500, 'WRITE_RESULT_UNKNOWN', '保存結果を確認できませんでした。一覧や履歴を更新してください。');
        }
        throw new AiV2Error(500, code, message);
    }
}

async function checkConversation(value: string): Promise<number> {
    const id = Number(value);
    if (!/^\d+$/.test(value) || id < 1 || id > 2_147_483_647) {
        throw new AiV2Error(400, 'BAD_REQUEST', '会話IDを確認してください。');
    }
    if (!await databaseOperation(() => conversationExists(id), 'READ_FAILED', '会話を確認できませんでした。')) {
        throw new AiV2Error(404, 'CONVERSATION_NOT_FOUND', '会話が見つかりませんでした。');
    }
    return id;
}

export async function getConversations(_req: Request, res: Response): Promise<void> {
    const items = await databaseOperation(listConversations, 'READ_FAILED', '会話一覧を取得できませんでした。');
    res.json({ success: true, items });
}

export async function postConversation(req: Request, res: Response): Promise<void> {
    const title = validateText(req.body?.title, 50, '会話名');
    const item = await databaseOperation(() => createConversation(title), 'CREATE_FAILED', '会話を作成できませんでした。');
    res.status(201).json({ success: true, item });
}

export async function getTurns(req: Request<{ id: string }>, res: Response): Promise<void> {
    const id = await checkConversation(req.params.id);
    const items = await databaseOperation(() => listTurns(id, 20), 'READ_FAILED', '履歴を取得できませんでした。');
    res.json({ success: true, items });
}

export async function postTurn(req: Request<{ id: string }>, res: Response): Promise<void> {
    const prompt = validateText(req.body?.prompt, 2_000, '質問');
    const id = await checkConversation(req.params.id);
    const history = await databaseOperation(() => listTurns(id, 5), 'READ_FAILED', '会話の文脈を取得できませんでした。');
    const responseText = await generateConversationAnswer(history, prompt);
    const item = await databaseOperation(() => saveTurn(id, prompt, responseText), 'SAVE_FAILED', '回答を保存できませんでした。');
    res.status(201).json({ success: true, item });
}
