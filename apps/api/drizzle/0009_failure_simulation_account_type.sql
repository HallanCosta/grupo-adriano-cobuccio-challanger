-- System account `99999999-9` whose settlement always fails, used to
-- demonstrate an automatic reversal by inconsistency. The account itself is
-- created by seedSystemLedger after the migrations commit, because a new enum
-- value cannot be used in the same transaction that adds it.
ALTER TYPE "public"."account_type" ADD VALUE 'FAILURE_SIMULATION';
