BEGIN;

CREATE TABLE chat_v2_room_guard (
    id SMALLINT PRIMARY KEY CHECK (id = 1)
);
INSERT INTO chat_v2_room_guard (id) VALUES (1);

CREATE TABLE chat_v2_rooms (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    password_hash TEXT NOT NULL,
    operation_id UUID NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    CHECK (ends_at - created_at BETWEEN INTERVAL '1 minute' AND INTERVAL '60 minutes'),
    CHECK (mod(EXTRACT(EPOCH FROM (ends_at - created_at)), 60) = 0)
);
CREATE INDEX chat_v2_rooms_ends_idx ON chat_v2_rooms (ends_at) WHERE ended_at IS NULL;

CREATE TABLE chat_v2_seats (
    id UUID PRIMARY KEY,
    room_id UUID NOT NULL REFERENCES chat_v2_rooms (id),
    tab_id UUID NOT NULL,
    seat_number SMALLINT NOT NULL CHECK (seat_number BETWEEN 1 AND 5),
    token_hash TEXT NOT NULL,
    connection_generation BIGINT NOT NULL DEFAULT 1 CHECK (connection_generation > 0),
    acquired_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    released_at TIMESTAMPTZ,
    UNIQUE (room_id, id)
);
CREATE UNIQUE INDEX chat_v2_seats_active_number_idx
    ON chat_v2_seats (room_id, seat_number) WHERE released_at IS NULL;
CREATE UNIQUE INDEX chat_v2_seats_active_tab_idx
    ON chat_v2_seats (tab_id) WHERE released_at IS NULL;

CREATE TABLE chat_v2_messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id UUID NOT NULL REFERENCES chat_v2_rooms (id),
    seat_id UUID NOT NULL,
    username TEXT NOT NULL,
    comment TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    operation_id UUID NOT NULL,
    FOREIGN KEY (room_id, seat_id) REFERENCES chat_v2_seats (room_id, id),
    UNIQUE (seat_id, operation_id)
);
CREATE INDEX chat_v2_messages_history_idx
    ON chat_v2_messages (room_id, created_at DESC, id DESC);

CREATE TABLE chat_v2_password_attempts (
    room_id UUID NOT NULL REFERENCES chat_v2_rooms (id),
    source_id TEXT NOT NULL,
    attempt_count INTEGER NOT NULL CHECK (attempt_count >= 0),
    window_started_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (room_id, source_id)
);

COMMIT;
