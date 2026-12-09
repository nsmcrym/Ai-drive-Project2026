(() => {
    const status = document.getElementById('chat-status');
    const error = document.getElementById('chat-error');
    const form = document.getElementById('chat-form');
    const fields = document.getElementById('chat-fields');
    const username = document.getElementById('chat-username');
    const comment = document.getElementById('chat-comment');
    const joinButton = document.getElementById('chat-join');
    const messages = document.getElementById('chat-messages');
    const historyButton = document.getElementById('chat-history-retry');
    const historyStatus = document.getElementById('chat-history-status');
    if (typeof io !== 'function') {
        status.textContent = 'Socket.IOのクライアントを読み込めませんでした。';
        return;
    }

    const socket = io();
    const shown = new Map();
    let pendingHistory = null;
    let roomId = null;
    let connection = 0;

    function renderMessages() {
        const ordered = [...shown.values()].sort((a, b) => {
            const time = a.createdAt.localeCompare(b.createdAt);
            if (time) return time;
            return BigInt(a.id) < BigInt(b.id) ? -1 : 1;
        });
        messages.replaceChildren(...ordered.map(item => {
            const row = document.createElement('li');
            row.textContent = item.username + '：' + item.comment;
            return row;
        }));
    }

    function resetHistory() {
        pendingHistory = null;
        historyButton.disabled = true;
        historyStatus.textContent = '';
        shown.clear();
        messages.replaceChildren();
    }

    function loadHistory() {
        if (!roomId || pendingHistory) return;
        const currentConnection = connection;
        const buffer = new Map();
        pendingHistory = buffer;
        historyButton.disabled = true;
        historyStatus.textContent = '履歴を取得しています。';
        socket.timeout(5000).emit('chat:history', {}, (timeout, result) => {
            if (currentConnection !== connection || pendingHistory !== buffer) return;
            pendingHistory = null;
            if (result?.code === 'NOT_JOINED') {
                roomId = null;
                fields.disabled = true;
                joinButton.disabled = !socket.connected;
                resetHistory();
                historyStatus.textContent = '履歴を見るには再入室してください。';
                return;
            }
            const success = !timeout && result?.ok && Array.isArray(result.items);
            if (success) {
                shown.clear();
                for (const item of result.items) shown.set(item.id, item);
            }
            for (const [id, item] of buffer) shown.set(id, item);
            renderMessages();
            historyStatus.textContent = success
                ? (shown.size ? '' : '履歴はまだありません。')
                : '履歴を取得できませんでした。履歴を更新してください。';
            historyButton.disabled = false;
        });
    }

    function join() {
        if (!socket.connected) return;
        const currentConnection = connection;
        joinButton.disabled = true;
        fields.disabled = true;
        resetHistory();
        status.textContent = '入室しています。';
        error.textContent = '';
        socket.timeout(5000).emit('chat:join', {}, (timeout, result) => {
            if (currentConnection !== connection || !socket.connected) return;
            if (timeout || !result?.ok) {
                status.textContent = result?.code === 'ROOM_FULL' ? '満席です。' : '入室できませんでした。';
                joinButton.disabled = false;
                return;
            }
            roomId = result.roomId;
            fields.disabled = false;
            status.textContent = '入室しました。';
            loadHistory();
        });
    }

    joinButton.addEventListener('click', join);
    historyButton.addEventListener('click', loadHistory);
    socket.on('connect', join);
    socket.on('connect_error', () => {
        status.textContent = 'Socket.IOに接続できませんでした。';
    });
    socket.on('disconnect', () => {
        connection++;
        roomId = null;
        resetHistory();
        fields.disabled = true;
        joinButton.disabled = true;
        status.textContent = 'Socket.IOとの接続が切れました。';
    });
    socket.on('chat:unavailable', () => {
        connection++;
        roomId = null;
        resetHistory();
        fields.disabled = true;
        joinButton.disabled = !socket.connected;
        status.textContent = '接続を確認して、再入室してください。';
    });
    socket.on('chat:message', item => {
        if (item.roomId !== roomId) return;
        if (pendingHistory) {
            pendingHistory.set(item.id, item);
            return;
        }
        if (shown.has(item.id)) return;
        shown.set(item.id, item);
        renderMessages();
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (!socket.connected || !roomId || fields.disabled) return;
        const currentConnection = connection;
        fields.disabled = true;
        error.textContent = '';
        socket.timeout(5000).emit('chat:send', { username: username.value, comment: comment.value }, (timeout, result) => {
            if (currentConnection !== connection) return;
            fields.disabled = !socket.connected;
            if (result?.ok && !timeout) {
                comment.value = '';
            } else if (result?.code === 'NOT_JOINED') {
                roomId = null;
                resetHistory();
                fields.disabled = true;
                joinButton.disabled = !socket.connected;
                error.textContent = '席の有効期限が切れました。再入室してください。';
            } else {
                error.textContent = timeout ? '投稿結果を確認できませんでした。' : result?.message || '投稿できませんでした。';
            }
        });
    });
})();
