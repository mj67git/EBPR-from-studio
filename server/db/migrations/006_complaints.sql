-- Customer complaints and batch recalls (GMP chapter 8) -----------------------------------
-- Registered by QA; never deleted, closed with an e-signature. The full complaint is kept in
-- `content`; the columns beside it are the ones the database must constrain or index. The
-- batch is referenced by id only: a complaint may be about a batch issued before this system.
CREATE TABLE complaints (
  id            text PRIMARY KEY,
  complaint_no  text NOT NULL UNIQUE,
  shamsi_year   integer NOT NULL,
  seq           integer NOT NULL,
  status        text NOT NULL CHECK (status IN ('OPEN', 'INVESTIGATING', 'CLOSED')),
  batch_id      text,
  content       jsonb NOT NULL,
  row_version   integer NOT NULL DEFAULT 1,
  created_by    uuid REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shamsi_year, seq)
);
CREATE INDEX complaints_batch_idx ON complaints (batch_id);
