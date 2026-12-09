BEGIN;

CREATE TABLE chat_rooms (
    id text PRIMARY KEY
);

CREATE TABLE chat_room_seats (
    room_id text NOT NULL REFERENCES chat_rooms (id),
    seat_no smallint NOT NULL CHECK (seat_no BETWEEN 1 AND 5),
    lease_id uuid NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (room_id, seat_no)
);

CREATE TABLE chat_messages (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id text NOT NULL REFERENCES chat_rooms (id),
    username text NOT NULL CHECK (username ~ '[^[:space:]]'),
    comment text NOT NULL CHECK (comment ~ '[^[:space:]]'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX chat_messages_history_idx
    ON chat_messages (room_id, created_at DESC, id DESC);

CREATE INDEX chat_messages_sync_idx
    ON chat_messages (room_id, id);

COMMIT;
