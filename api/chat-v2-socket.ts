import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { attachChatV2Socket } from '../src/apps/chat_v2/chatV2Socket';

const server = createServer();
const io = new Server(server, {
    path: '/api/chat-v2-socket/socket.io',
    transports: ['websocket'],
});
attachChatV2Socket(io);

export default server;
