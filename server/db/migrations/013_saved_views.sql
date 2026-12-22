CREATE TABLE saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  screen text NOT NULL CHECK (screen IN ('ledger', 'monitor')),
  name text NOT NULL,
  params jsonb NOT NULL,
  search text NOT NULL,
  UNIQUE (user_id, screen, name)
);
