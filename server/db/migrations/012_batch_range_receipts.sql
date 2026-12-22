CREATE TABLE batch_range_receipts (
  mbr_id text NOT NULL REFERENCES mbrs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  request_id uuid NOT NULL,
  payload_hash text NOT NULL,
  batch_ids text[] NOT NULL,
  PRIMARY KEY (mbr_id, user_id, request_id)
);
