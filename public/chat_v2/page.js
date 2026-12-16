import { fetchRooms, postRoom } from './rooms.js';
import { setupChat } from './chatSocket.js';

const form = document.querySelector('#create-room');
const nameInput = document.querySelector('#room-name');
const passwordInput = document.querySelector('#room-password');
const durationInput = document.querySelector('#room-duration');
const submit = form.querySelector('button[type="submit"]');
const refresh = document.querySelector('#refresh-rooms');
const list = document.querySelector('#room-list');
const listStatus = document.querySelector('#list-status');
const createStatus = document.querySelector('#create-status');

let operationId;
let listRequest = 0;
const dateFormat = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'short', timeStyle: 'short' });

async function loadRooms() {
    const request = ++listRequest;
    listStatus.textContent = '一覧を取得しています。';
    try {
        const rooms = await fetchRooms();
        if (request !== listRequest) return;
        const items = rooms.map(room => {
            const item = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = room.name;
            button.addEventListener('click', () => selectRoom(room));
            item.append(button, `（終了 ${dateFormat.format(new Date(room.endsAt))}）`);
            return item;
        });
        list.replaceChildren(...items);
        listStatus.textContent = items.length ? '' : '開催中のルームはありません。';
    } catch (error) {
        if (request !== listRequest) return;
        list.replaceChildren();
        listStatus.textContent = '一覧を取得できません。時間をおいて再試行してください。';
    }
}

form.addEventListener('input', () => { operationId = undefined; });
form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = nameInput.value.trim();
    const password = passwordInput.value;
    const durationMinutes = durationInput.valueAsNumber;
    if (!name || !password.trim() || !Number.isInteger(durationMinutes) ||
        durationMinutes < 1 || durationMinutes > 60) {
        createStatus.textContent = '名前とパスワードを入力し、維持時間を1〜60分の整数で指定してください。';
        return;
    }
    const controls = [submit, nameInput, passwordInput, durationInput];
    controls.forEach(control => { control.disabled = true; });
    createStatus.textContent = '作成しています。';
    try {
        operationId ??= crypto.randomUUID();
        const result = await postRoom({ name, password, durationMinutes, operationId });
        if (result.ok) {
            form.reset();
            operationId = undefined;
            createStatus.textContent = 'ルームを作成しました。';
            await loadRooms();
        } else {
            createStatus.textContent = result.message || '作成結果を確認できません。一覧を確認してください。';
            if (result.status === 409 || result.status >= 500) await loadRooms();
        }
    } catch {
        createStatus.textContent = '作成結果を確認できません。一覧を確認してから再試行してください。';
        await loadRooms();
    } finally {
        controls.forEach(control => { control.disabled = false; });
    }
});

refresh.addEventListener('click', loadRooms);
const selectRoom = setupChat(loadRooms);
loadRooms();
