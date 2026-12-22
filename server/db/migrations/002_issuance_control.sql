-- Server-held settings (e.g. the QR signing key, generated on first start)
CREATE TABLE app_settings (
  key         text PRIMARY KEY,
  value       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Printed copies of a batch record ----------------------------------------------
CREATE TABLE issuances (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id          text NOT NULL REFERENCES batches (id),
  copy_no           integer NOT NULL,
  serial            text NOT NULL UNIQUE,
  kind              text NOT NULL CHECK (kind IN ('ORIGINAL', 'REPRINT')),
  status            text NOT NULL CHECK (status IN
                      ('REQUESTED', 'APPROVED', 'REJECTED', 'PRINTING', 'FAILED', 'ISSUED', 'VOIDED', 'RETURNED')),
  -- NULL = the whole document; otherwise the page numbers of a partial reprint
  pages             integer[],
  total_pages       integer,
  reason            text,
  requested_by      uuid NOT NULL REFERENCES users (id),
  requested_at      timestamptz NOT NULL DEFAULT now(),
  approved_by       uuid REFERENCES users (id),
  approved_at       timestamptz,
  rejection_reason  text,
  printed_by        uuid REFERENCES users (id),
  printed_at        timestamptz,
  void_reason       text,
  UNIQUE (batch_id, copy_no)
);
CREATE INDEX issuances_batch_idx ON issuances (batch_id);
-- One original per batch, and one open (requested / approved / printing) request at a time
CREATE UNIQUE INDEX issuances_one_original ON issuances (batch_id) WHERE kind = 'ORIGINAL' AND status <> 'FAILED';
CREATE UNIQUE INDEX issuances_one_open ON issuances (batch_id) WHERE status IN ('REQUESTED', 'APPROVED', 'PRINTING');

-- Scanned / uploaded files of a batch (e.g. the completed record) ---------------
CREATE TABLE batch_documents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id      text NOT NULL REFERENCES batches (id),
  kind          text NOT NULL,
  file_name     text NOT NULL,
  content_type  text NOT NULL,
  size_bytes    integer NOT NULL,
  sha256        text NOT NULL,
  content       bytea NOT NULL,
  uploaded_by   uuid NOT NULL REFERENCES users (id),
  uploaded_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX batch_documents_batch_idx ON batch_documents (batch_id);
-- Records are kept, never replaced
CREATE TRIGGER batch_documents_no_update BEFORE UPDATE OR DELETE ON batch_documents
  FOR EACH ROW EXECUTE FUNCTION reject_change();

-- Page reconciliation of the returned paper record --------------------------------
CREATE TABLE reconciliations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id        text NOT NULL REFERENCES batches (id),
  complete        boolean NOT NULL,
  total_pages     integer NOT NULL,
  missing_pages   integer[] NOT NULL,
  report          jsonb NOT NULL,
  note            text,
  document_id     uuid REFERENCES batch_documents (id),
  performed_by    uuid NOT NULL REFERENCES users (id),
  performed_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reconciliations_batch_idx ON reconciliations (batch_id);
CREATE TRIGGER reconciliations_no_update BEFORE UPDATE OR DELETE ON reconciliations
  FOR EACH ROW EXECUTE FUNCTION reject_change();
