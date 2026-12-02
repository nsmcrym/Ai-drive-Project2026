BEGIN;

CREATE TABLE ai_conversations (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 50),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE ai_conversation_turns (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversation_id integer NOT NULL REFERENCES ai_conversations (id),
    prompt text NOT NULL CHECK (char_length(prompt) BETWEEN 1 AND 2000),
    response_text text NOT NULL CHECK (response_text ~ '[^[:space:]]'),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ai_conversation_turns_history_idx
    ON ai_conversation_turns (conversation_id, created_at DESC, id DESC);

COMMIT;
