-- Batch record change requests (form TEM-QA-SOP-001/F.07.00) -----------------------
-- Registered by QA from the paper form; a new product or MBR version is opened only on an
-- approved request. The full request is kept in `content`; the columns beside it are the
-- ones the database must constrain or index.
CREATE TABLE change_requests (
  id            text PRIMARY KEY,
  request_no    text NOT NULL UNIQUE,
  shamsi_year   integer NOT NULL,
  seq           integer NOT NULL,
  status        text NOT NULL CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED')),
  product_id    text,
  -- Version opened on the request; a discarded draft is unlinked before it is deleted
  mbr_id        text REFERENCES mbrs (id),
  content       jsonb NOT NULL,
  row_version   integer NOT NULL DEFAULT 1,
  created_by    uuid REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shamsi_year, seq)
);
CREATE INDEX change_requests_product_idx ON change_requests (product_id);
-- A version is opened on one request only
CREATE UNIQUE INDEX change_requests_one_per_mbr ON change_requests (mbr_id) WHERE mbr_id IS NOT NULL;
