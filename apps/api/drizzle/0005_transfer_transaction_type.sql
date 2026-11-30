-- Adds TRANSFER to the ledger transaction_type enum (user-to-user transfers).
ALTER TYPE "public"."transaction_type" ADD VALUE 'TRANSFER';
