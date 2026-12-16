const roomsUrl = '/api/chat/v2/rooms';

export async function fetchRooms() {
    const response = await fetch(roomsUrl);
    if (!response.ok) throw new Error('一覧を取得できません。時間をおいて再試行してください。');
    return (await response.json()).rooms;
}

export async function postRoom(input) {
    const response = await fetch(roomsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    const result = await response.json();
    return { ok: response.ok, status: response.status, message: result.message };
}
