(() => {
    const byId = id => document.getElementById(id);
    const list = byId('conversation-list');
    const title = byId('conversation-title');
    const question = byId('question');
    const turns = byId('turns');
    const conversationStatus = byId('conversation-status');
    const conversationError = byId('conversation-error');
    const historyStatus = byId('history-status');
    const historyError = byId('history-error');
    const questionStatus = byId('question-status');
    const questionError = byId('question-error');
    const base = '/api/ai/v2/conversations';
    let busy = false;
    let selectedId = '';

    const messages = new Map([
        ['DEMO_DISABLED', 'AI質問V2は現在停止しています。'],
        ['CONVERSATION_NOT_FOUND', '会話が見つかりませんでした。一覧を更新してください。'],
        ['WRITE_RESULT_UNKNOWN', '保存結果を確認できませんでした。一覧や履歴を更新してください。'],
        ['AI_UNAVAILABLE', 'AI回答を取得できませんでした。'],
        ['AI_TIMEOUT', 'AI回答を取得できませんでした。'],
        ['SAVE_FAILED', '回答を保存できませんでした。'],
        ['BAD_REQUEST', '入力内容を確認してください。'],
        ['BODY_TOO_LARGE', '送信内容が大きすぎます。'],
        ['VALIDATION_ERROR', '入力文字数を確認してください。'],
    ]);

    function updateControls() {
        list.disabled = busy;
        byId('create-button').disabled = busy;
        byId('refresh-conversations').disabled = busy;
        byId('refresh-turns').disabled = busy || !selectedId;
        byId('send-button').disabled = busy || !selectedId;
        title.readOnly = busy;
        question.readOnly = busy;
    }

    async function run(operation) {
        if (busy) return;
        busy = true;
        updateControls();
        try {
            await operation();
        } finally {
            busy = false;
            updateControls();
        }
    }

    async function request(url, body) {
        const signal = AbortSignal.timeout(45_000);
        try {
            const options = body === undefined ? { signal } : {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal,
            };
            const response = await fetch(url, options);
            const data = await response.json();
            if (response.status !== (body === undefined ? 200 : 201) || data?.success !== true) {
                throw new Error(messages.get(data?.error?.code) ?? '');
            }
            return data;
        } catch (error) {
            if (signal.aborted && body !== undefined) {
                throw new Error(messages.get('WRITE_RESULT_UNKNOWN'));
            }
            // 画面に出す文言はこのファイルで定義したものに限定する。
            const message = Array.from(messages.values()).find(value => value === error?.message);
            throw new Error(message);
        }
    }

    function optionFor({ id, title: name }) {
        const option = document.createElement('option');
        option.value = String(id);
        option.textContent = name;
        return option;
    }

    async function loadTurns() {
        if (!selectedId) return;
        const id = selectedId;
        historyError.textContent = '';
        historyStatus.textContent = '履歴を読み込んでいます。';
        try {
            const { items } = await request(`${base}/${id}/turns`);
            if (id !== selectedId) return;
            const entries = items.map(item => {
                if (String(item.conversationId) !== id) throw new Error();
                const entry = document.createElement('li');
                const time = document.createElement('time');
                const prompt = document.createElement('p');
                const response = document.createElement('p');
                time.dateTime = item.createdAt;
                time.textContent = new Date(item.createdAt).toLocaleString('ja-JP');
                prompt.textContent = '質問：' + item.prompt;
                response.textContent = '回答：' + item.responseText;
                entry.append(time, prompt, response);
                return entry;
            });
            turns.replaceChildren(...entries);
            historyStatus.textContent = entries.length ? '' : 'この会話にはまだ履歴がありません。';
        } catch (error) {
            historyStatus.textContent = '';
            historyError.textContent = error.message || '履歴を取得できませんでした。';
        }
    }

    async function selectConversation(id) {
        if (id !== selectedId) {
            selectedId = id;
            turns.replaceChildren();
            question.value = '';
            questionStatus.textContent = '';
            questionError.textContent = '';
        }
        historyError.textContent = '';
        historyStatus.textContent = '';
        list.value = id;
        byId('selected-conversation').textContent = id ? list.selectedOptions[0].textContent : '会話を選択してください';
        await loadTurns();
    }

    async function loadConversations() {
        conversationError.textContent = '';
        conversationStatus.textContent = '会話一覧を読み込んでいます。';
        try {
            const { items } = await request(base);
            list.replaceChildren(optionFor({ id: '', title: '会話を選択' }), ...items.map(optionFor));
            conversationStatus.textContent = items.length ? '' : '保存済みの会話はありません。';
            await selectConversation(items.some(item => String(item.id) === selectedId) ? selectedId : '');
        } catch (error) {
            conversationStatus.textContent = '';
            conversationError.textContent = error.message || '会話一覧を取得できませんでした。';
        }
    }

    byId('create-conversation').addEventListener('submit', event => {
        event.preventDefault();
        void run(async () => {
            conversationError.textContent = '';
            conversationStatus.textContent = '会話を作成しています。';
            try {
                const { item } = await request(base, { title: title.value });
                title.value = '';
                list.insertBefore(optionFor(item), list.options[1] ?? null);
                conversationStatus.textContent = '会話を作成しました。';
                await selectConversation(String(item.id));
            } catch (error) {
                conversationStatus.textContent = '';
                conversationError.textContent = error.message || '会話を作成できませんでした。';
            }
        });
    });
    byId('send-question').addEventListener('submit', event => {
        event.preventDefault();
        if (!selectedId) return;
        void run(async () => {
            questionError.textContent = '';
            questionStatus.textContent = '回答を待っています。';
            try {
                await request(`${base}/${selectedId}/turns`, { prompt: question.value });
                question.value = '';
                questionStatus.textContent = '回答を保存しました。';
                await loadTurns();
            } catch (error) {
                questionStatus.textContent = '';
                questionError.textContent = error.message || '質問の応答を確認できませんでした。';
            }
        });
    });
    list.addEventListener('change', () => void run(() => selectConversation(list.value)));
    byId('refresh-conversations').addEventListener('click', () => void run(loadConversations));
    byId('refresh-turns').addEventListener('click', () => void run(loadTurns));
    void run(loadConversations);
})();
