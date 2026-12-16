export function createMessageList(list) {
    const rows = new Map();
    return {
        clear() {
            rows.clear();
            list.replaceChildren();
        },
        add(messages) {
            for (const message of messages) {
                if (rows.has(message.id)) continue;
                const row = document.createElement('li');
                row.textContent = `${message.username}：${message.comment}`;
                const id = BigInt(message.id);
                const next = [...rows].reduce((nearest, candidate) => {
                    const candidateId = BigInt(candidate[0]);
                    return candidateId > id && (!nearest || candidateId < BigInt(nearest[0]))
                        ? candidate : nearest;
                }, null);
                list.insertBefore(row, next?.[1] ?? null);
                rows.set(message.id, row);
            }
        },
    };
}
