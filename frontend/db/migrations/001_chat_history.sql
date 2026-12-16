-- Chat history. Everything lives in its own schema so it stays apart from other apps
-- sharing the database. Applied by scripts/migrate.ts (npm run db:migrate).

CREATE TABLE shakespeare_chat.threads (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  owner      uuid        NOT NULL,  -- random per-browser ID from the chat_owner cookie
  title      text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX threads_owner_updated ON shakespeare_chat.threads (owner, updated_at DESC);

CREATE TABLE shakespeare_chat.messages (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id  uuid        NOT NULL REFERENCES shakespeare_chat.threads (id) ON DELETE CASCADE,
  role       text        NOT NULL CHECK (role IN ('user', 'assistant')),
  content    text        NOT NULL CHECK (char_length(content) BETWEEN 1 AND 20000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX messages_thread_created ON shakespeare_chat.messages (thread_id, created_at);
