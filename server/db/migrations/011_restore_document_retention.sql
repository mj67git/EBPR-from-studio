-- Remove the product-deletion exception for records from controlled issuance.
DROP TRIGGER batch_documents_no_update ON batch_documents;
CREATE TRIGGER batch_documents_no_update BEFORE UPDATE OR DELETE ON batch_documents
  FOR EACH ROW EXECUTE FUNCTION reject_change();

DROP TRIGGER reconciliations_no_update ON reconciliations;
CREATE TRIGGER reconciliations_no_update BEFORE UPDATE OR DELETE ON reconciliations
  FOR EACH ROW EXECUTE FUNCTION reject_change();

DROP FUNCTION reject_change_unless_product_delete();
