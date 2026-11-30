-- Adds REVERSAL to the ledger transaction_type enum and links a reversal
-- to the original transaction (at most one reversal per original).
-- The new enum value is not referenced in this migration so PostgreSQL
-- can apply ADD VALUE and the column in the same transaction.
ALTER TYPE "public"."transaction_type" ADD VALUE 'REVERSAL';

ALTER TABLE "transactions" ADD COLUMN "reversal_of" bigint;

ALTER TABLE "transactions" ADD CONSTRAINT "transactions_reversal_of_unique" UNIQUE("reversal_of");

ALTER TABLE "transactions" ADD CONSTRAINT "transactions_reversal_of_transactions_id_fk" FOREIGN KEY ("reversal_of") REFERENCES "public"."transactions"("id") ON DELETE restrict ON UPDATE no action;
