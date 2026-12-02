import express, { Router } from 'express';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import { GeminiError } from '../aiService';
import { AiV2Error, getConversations, getTurns, postConversation, postTurn } from './aiV2Controller';

export const aiV2Router = Router();
export const aiV2PageRouter = Router();

aiV2PageRouter.get('/', (_req, res) => {
    res.render('ai/v2/index');
});

function sendError(res: Response, status: number, code: string, message: string): void {
    res.status(status).json({ success: false, error: { code, message } });
}

aiV2Router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const deployed = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)
        || process.env.NODE_ENV === 'production';
    if (deployed || process.env.AI_V2_DEMO_ENABLED !== 'true') {
        sendError(res, 503, 'DEMO_DISABLED', 'AI質問V2は現在停止しています。');
        return;
    }
    next();
});

const requireJson: RequestHandler = (req, res, next) => {
    if (!req.is('application/json')) {
        next(new AiV2Error(400, 'BAD_REQUEST', '送信形式を確認してください。'));
        return;
    }
    next();
};
const parseJson = express.json({ limit: 16_384 });

aiV2Router.get('/conversations', getConversations);
aiV2Router.post('/conversations', requireJson, parseJson, postConversation);
aiV2Router.get('/conversations/:id/turns', getTurns);
aiV2Router.post('/conversations/:id/turns', requireJson, parseJson, postTurn);

aiV2Router.use((_req, res) => {
    sendError(res, 404, 'NOT_FOUND', '指定されたAI質問V2 APIが見つかりません。');
});

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
        next(error);
    } else if (error instanceof AiV2Error) {
        sendError(res, error.status, error.code, error.message);
    } else if (error instanceof GeminiError && error.code !== 'INTERNAL_ERROR') {
        sendError(res, error.code === 'AI_TIMEOUT' ? 504 : 502, error.code, 'AI回答を取得できませんでした。');
    } else if (error?.type === 'entity.too.large') {
        sendError(res, 413, 'BODY_TOO_LARGE', '送信内容が大きすぎます。');
    } else if (error?.status === 400 || error?.status === 415) {
        sendError(res, 400, 'BAD_REQUEST', '入力または送信形式を確認してください。');
    } else {
        sendError(res, 500, 'INTERNAL_ERROR', '現在処理できません。');
    }
};

aiV2Router.use(handleError);
