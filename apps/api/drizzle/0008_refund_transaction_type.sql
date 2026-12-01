-- Splits the user-initiated return ("Devolução") from the system reversal:
-- REFUND is posted by RefundTransaction, REVERSAL stays for the automatic
-- undo of a failed transfer (ReverseInconsistentTransfer).
-- `transactions.reversal_of` is unchanged: it links a REFUND or a REVERSAL to
-- its original transaction (unique, so an original is compensated once).
-- Old REVERSAL rows made by users are reclassified as REFUND by
-- reclassifyUserReversals after the migrations commit, because a new enum
-- value cannot be used in the same transaction that adds it.
ALTER TYPE "public"."transaction_type" ADD VALUE 'REFUND';
