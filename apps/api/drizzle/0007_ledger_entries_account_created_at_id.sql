-- Speeds up keyset pagination of an account's movements
-- (created_at desc, id desc).
CREATE INDEX "ledger_entries_account_id_created_at_id_idx" ON "ledger_entries" USING btree ("account_id","created_at","id");
