import express, { type ErrorRequestHandler } from 'express';
import { getRooms, postRoom, showPage } from './chatV2Controller';

export const chatV2PageRouter = express.Router();
export const chatV2RoomRouter = express.Router();

const handleJsonError: ErrorRequestHandler = (error, _req, res, next) => {
    if (error.type === 'entity.parse.failed') {
        res.status(400).json({ message: 'JSONの形式を確認してください。' });
    } else if (error.type === 'entity.too.large') {
        res.status(413).json({ message: '入力データが大きすぎます。' });
    } else {
        next(error);
    }
};

chatV2PageRouter.get('/', showPage);
chatV2RoomRouter.get('/', getRooms);
chatV2RoomRouter.post('/', express.json(), handleJsonError, postRoom);
