import { createMessageList } from './messages.js';

export function setupChat(refreshRooms) {
    const lobby = document.querySelector('#lobby');
    const conversation = document.querySelector('#conversation');
    const joinForm = document.querySelector('#join-room');
    const joinButton = joinForm.querySelector('button');
    const password = document.querySelector('#join-password');
    const sendForm = document.querySelector('#send-message');
    const sendButton = sendForm.querySelector('button');
    const comment = document.querySelector('#message-comment');
    const username = document.querySelector('#message-username');
    const leaveButton = document.querySelector('#leave-room');
    const status = document.querySelector('#chat-status');
    const messages = createMessageList(document.querySelector('#messages'));
    const storageKey = 'chat-v2-seat';
    let membership;
    try { membership = JSON.parse(sessionStorage.getItem(storageKey)); } catch { membership = null; }
    let selected;
    let generation = 0;
    let releaseTabLock;
    let ready = false;
    let working = false;
    let operationId;
    const socket = typeof window.io === 'function' ? window.io('/chat-v2', {
        path: document.body.dataset.socketPath,
        transports: ['websocket'],
        autoConnect: false,
    }) : null;

    function controls() {
        joinButton.disabled = !socket?.connected || working || Boolean(membership);
        sendButton.disabled = !socket?.connected || !ready || working;
        leaveButton.disabled = !socket?.connected || working || !membership;
        password.disabled = working;
        username.disabled = working;
        comment.disabled = working;
    }

    function remember(value) {
        if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
        else sessionStorage.removeItem(storageKey);
        membership = value;
    }

    function request(event, payload) {
        return new Promise((resolve, reject) => {
            if (!socket?.connected) { reject(new Error('接続が切れています。')); return; }
            socket.timeout(8000).emit(event, payload, (error, result) => {
                if (error) reject(new Error('処理結果を確認できません。再接続して確認します。'));
                else resolve(result);
            });
        });
    }

    function reset(message) {
        generation++;
        ready = false;
        working = false;
        remember(null);
        releaseTabLock?.();
        releaseTabLock = undefined;
        messages.clear();
        operationId = undefined;
        comment.value = '';
        password.value = '';
        conversation.hidden = true;
        lobby.hidden = false;
        joinForm.hidden = true;
        status.textContent = message;
        controls();
        refreshRooms();
    }

    function showConversation() {
        document.querySelector('#conversation-title').textContent = membership.name;
        lobby.hidden = true;
        conversation.hidden = false;
        controls();
    }

    async function loadHistory(epoch) {
        const result = await request('room:history', { roomId: membership.roomId });
        if (epoch !== generation || !membership) return;
        if (!result.ok) throw new Error(result.message);
        messages.add(result.messages);
        ready = true;
        status.textContent = '入室しました。';
    }

    function reconnect() {
        if (!socket) return;
        socket.disconnect();
        socket.connect();
    }

    async function lockTab(credential) {
        if (!navigator.locks) return true;
        return new Promise((resolve, reject) => {
            navigator.locks.request(`chat-v2-seat:${credential.seatId}`, { ifAvailable: true }, lock => {
                if (!lock) { resolve(false); return; }
                return new Promise(release => {
                    releaseTabLock = release;
                    resolve(true);
                });
            }).catch(reject);
        });
    }

    async function restore() {
        if (!membership) {
            controls();
            return;
        }
        const epoch = ++generation;
        ready = false;
        working = true;
        showConversation();
        try {
            const result = await request('room:resume', membership);
            if (epoch !== generation) return;
            if (!result.ok) {
                if (['ROOM_ENDED', 'INVALID_SEAT'].includes(result.code)) {
                    reset(result.code === 'ROOM_ENDED' ? result.message : '入室情報を確認できません。必要に応じてもう一度入室してください。');
                    return;
                }
                throw new Error(result.message);
            }
            await loadHistory(epoch);
        } catch (error) {
            if (epoch !== generation) return;
            status.textContent = error.message;
            setTimeout(() => { if (epoch === generation) reconnect(); }, 2000);
        } finally {
            if (epoch === generation) { working = false; controls(); }
        }
    }

    joinForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!selected || joinButton.disabled) return;
        const epoch = ++generation;
        const credential = {
            roomId: selected.id,
            name: selected.name,
            tabId: crypto.randomUUID(),
            seatId: crypto.randomUUID(),
            token: Array.from(crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, '0')).join(''),
        };
        working = true;
        controls();
        try {
            await lockTab(credential);
            remember(credential);
            const result = await request('room:join', { ...credential, password: password.value });
            if (epoch !== generation) return;
            if (!result.ok) {
                if (result.code === 'UNAVAILABLE') {
                    status.textContent = result.message;
                    reconnect();
                    return;
                }
                remember(null);
                releaseTabLock?.();
                releaseTabLock = undefined;
                status.textContent = result.message;
                return;
            }
            password.value = '';
            showConversation();
            await loadHistory(epoch);
        } catch (error) {
            if (epoch !== generation) return;
            status.textContent = error.message;
            if (membership) reconnect();
        } finally {
            if (epoch === generation) { working = false; controls(); }
        }
    });

    sendForm.addEventListener('input', () => { operationId = undefined; });
    sendForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (sendButton.disabled || !membership) return;
        const epoch = generation;
        working = true;
        controls();
        try {
            operationId ??= crypto.randomUUID();
            const result = await request('room:post', {
                roomId: membership.roomId, username: username.value, comment: comment.value, operationId,
            });
            if (epoch !== generation) return;
            if (result.ok) {
                comment.value = '';
                operationId = undefined;
                status.textContent = '投稿しました。';
            } else {
                status.textContent = result.message;
            }
        } catch {
            if (epoch === generation) status.textContent = '保存結果を確認できません。履歴を確認してから再試行してください。';
        } finally {
            if (epoch === generation) { working = false; controls(); }
        }
    });

    leaveButton.addEventListener('click', async () => {
        const epoch = generation;
        working = true;
        controls();
        try {
            const result = await request('room:leave', { roomId: membership.roomId });
            if (epoch !== generation) return;
            if (result.ok) reset('退出しました。');
            else status.textContent = result.message;
        } catch (error) {
            if (epoch === generation) { status.textContent = error.message; reconnect(); }
        } finally {
            working = false;
            controls();
        }
    });

    socket?.on('connect', restore);
    socket?.on('disconnect', () => {
        generation++;
        ready = false;
        working = false;
        status.textContent = '接続が切れました。再接続を待っています。';
        controls();
    });
    socket?.on('connect_error', () => {
        status.textContent = 'チャットに接続できません。';
        controls();
    });
    socket?.on('room:message', ({ roomId, message }) => {
        if (membership?.roomId === roomId) messages.add([message]);
    });
    socket?.on('room:ended', ({ roomId, message }) => {
        if (membership?.roomId === roomId) reset(message);
    });
    socket?.on('room:sync', ({ roomId, available }) => {
        if (membership?.roomId !== roomId) return;
        ready = available;
        status.textContent = available ? '同期を再開しました。' : '同期できません。復旧するまで投稿を停止します。';
        controls();
    });
    if (!socket) status.textContent = 'チャットの通信スクリプトを読み込めませんでした。';
    controls();
    async function start() {
        if (membership) {
            if (await lockTab(membership)) showConversation();
            else reset('この入室情報は別のタブで使用中です。入室するルームを選んでください。');
        }
        socket?.connect();
    }
    start().catch(() => { status.textContent = 'このタブの入室情報を利用できません。'; });

    return room => {
        selected = room;
        document.querySelector('#join-room-name').textContent = room.name;
        joinForm.hidden = false;
        password.value = '';
        password.focus();
        controls();
    };
}
