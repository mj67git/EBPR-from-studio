-- Administrator deletion of a whole batch record (test data, wrong entries): uploaded files and
-- reconciliations of its batches may go only inside that signed, audited transaction, which sets
-- the transaction-local flag bpr.product_delete. The audit trail and signatures stay append-only.
CREATE FUNCTION reject_change_unless_product_delete() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('bpr.product_delete', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER batch_documents_no_update ON batch_documents;
CREATE TRIGGER batch_documents_no_update BEFORE UPDATE OR DELETE ON batch_documents
  FOR EACH ROW EXECUTE FUNCTION reject_change_unless_product_delete();

DROP TRIGGER reconciliations_no_update ON reconciliations;
CREATE TRIGGER reconciliations_no_update BEFORE UPDATE OR DELETE ON reconciliations
  FOR EACH ROW EXECUTE FUNCTION reject_change_unless_product_delete();
