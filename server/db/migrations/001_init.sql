-- Users and authentication -------------------------------------------------

CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username              text NOT NULL,
  full_name             text NOT NULL,
  job_title             text NOT NULL DEFAULT '',
  roles                 text[] NOT NULL DEFAULT '{}',
  password_hash         text NOT NULL,
  must_change_password  boolean NOT NULL DEFAULT true,
  is_active             boolean NOT NULL DEFAULT true,
  failed_login_count    integer NOT NULL DEFAULT 0,
  locked_until          timestamptz,
  password_changed_at   timestamptz NOT NULL DEFAULT now(),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
-- Usernames are unique case-insensitively and never reused (users are deactivated, not deleted)
CREATE UNIQUE INDEX users_username_key ON users (lower(username));

CREATE TABLE sessions (
  token_hash    text PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

-- Master Batch Records and batches ------------------------------------------
-- The full document is kept in `content` (same shape as the TypeScript types); the columns
-- beside it are the ones the database must constrain or index.

CREATE TABLE mbrs (
  id                    text PRIMARY KEY,
  product_id            text NOT NULL,
  version               integer NOT NULL,
  status                text NOT NULL CHECK (status IN ('DRAFT', 'IN_REVIEW', 'EFFECTIVE', 'SUPERSEDED')),
  content               jsonb NOT NULL,
  row_version           integer NOT NULL DEFAULT 1,
  created_by            uuid REFERENCES users (id),
  submitted_by          uuid REFERENCES users (id),
  approved_by           uuid REFERENCES users (id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, version)
);
-- At most one effective and one open (draft / in review) version per product
CREATE UNIQUE INDEX mbrs_one_effective ON mbrs (product_id) WHERE status = 'EFFECTIVE';
CREATE UNIQUE INDEX mbrs_one_open ON mbrs (product_id) WHERE status IN ('DRAFT', 'IN_REVIEW');

CREATE TABLE batches (
  id            text PRIMARY KEY,
  product_id    text NOT NULL,
  mbr_id        text NOT NULL REFERENCES mbrs (id),
  batch_no      text NOT NULL,
  status        text NOT NULL,
  content       jsonb NOT NULL,
  row_version   integer NOT NULL DEFAULT 1,
  issued_by     uuid REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX batches_batch_no_key ON batches (upper(batch_no));
CREATE INDEX batches_product_id_idx ON batches (product_id);

-- Audit trail (EU GMP Annex 11 §9, 21 CFR 11.10(e)) ---------------------------
-- Append-only: UPDATE / DELETE / TRUNCATE are rejected by triggers. Each row also carries
-- a SHA-256 hash chained to the previous row, so any edit made by bypassing the triggers
-- (e.g. by a superuser) is detectable with GET /api/audit/verify.

CREATE TABLE audit_log (
  id           bigserial PRIMARY KEY,
  at           timestamptz NOT NULL,
  user_id      uuid REFERENCES users (id),
  username     text NOT NULL,
  full_name    text NOT NULL,
  action       text NOT NULL,
  entity_type  text NOT NULL,
  entity_id    text NOT NULL,
  reason       text,
  details      jsonb,
  ip           text,
  prev_hash    text NOT NULL,
  hash         text NOT NULL UNIQUE
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id, id);
CREATE INDEX audit_log_at_idx ON audit_log (at);

CREATE FUNCTION reject_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION reject_change();

-- Electronic signatures (21 CFR 11.50 / 11.70) --------------------------------
-- Signer, meaning and time, linked to the exact record version signed.

CREATE TABLE signatures (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users (id),
  full_name       text NOT NULL,
  meaning         text NOT NULL,
  entity_type     text NOT NULL,
  entity_id       text NOT NULL,
  content_hash    text NOT NULL,
  signed_at       timestamptz NOT NULL DEFAULT now(),
  audit_id        bigint NOT NULL REFERENCES audit_log (id)
);
CREATE INDEX signatures_entity_idx ON signatures (entity_type, entity_id);

CREATE TRIGGER signatures_no_update BEFORE UPDATE OR DELETE ON signatures
  FOR EACH ROW EXECUTE FUNCTION reject_change();
