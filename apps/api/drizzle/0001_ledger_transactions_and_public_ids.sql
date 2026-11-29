CREATE TYPE "public"."transaction_type" AS ENUM('OPENING');--> statement-breakpoint
ALTER TYPE "public"."account_type" ADD VALUE 'SYSTEM_EQUITY';--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "transactions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"public_id" text NOT NULL,
	"type" "transaction_type" NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transactions_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
-- uuid cannot be cast to bigint, and leftover local rows need a public_id.
-- Recreate the PK as identity and backfill acc_ + UUID v7 for existing rows.
ALTER TABLE "accounts" DROP CONSTRAINT "accounts_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "accounts" DROP CONSTRAINT "accounts_pkey";--> statement-breakpoint
ALTER TABLE "accounts" DROP COLUMN "id";--> statement-breakpoint
ALTER TABLE "accounts" DROP COLUMN "balance";--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "accounts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "public_id" text;--> statement-breakpoint
CREATE FUNCTION "uuid_v7"() RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
  unix_ts_ms bigint;
  uuid_bytes bytea;
BEGIN
  unix_ts_ms := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  uuid_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  uuid_bytes := overlay(uuid_bytes placing substring(int8send(unix_ts_ms) from 3 for 6) from 1 for 6);
  uuid_bytes := set_byte(uuid_bytes, 6, (get_byte(uuid_bytes, 6) & 15) | 112);
  uuid_bytes := set_byte(uuid_bytes, 8, (get_byte(uuid_bytes, 8) & 63) | 128);
  RETURN encode(uuid_bytes, 'hex')::uuid;
END;
$$;--> statement-breakpoint
UPDATE "accounts" SET "public_id" = 'acc_' || "uuid_v7"()::text WHERE "public_id" IS NULL;--> statement-breakpoint
DROP FUNCTION "uuid_v7"();--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "public_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_public_id_unique" UNIQUE("public_id");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_system_type_unique" ON "accounts" USING btree ("type") WHERE user_id IS NULL;--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ledger_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"public_id" text NOT NULL,
	"transaction_id" bigint NOT NULL,
	"account_id" bigint NOT NULL,
	"amount" bigint NOT NULL,
	"balance_after" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "ledger_entries_transaction_id_account_id_unique" UNIQUE("transaction_id","account_id"),
	CONSTRAINT "ledger_entries_amount_not_zero" CHECK (amount <> 0)
);
--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_entries_account_id_id_idx" ON "ledger_entries" USING btree ("account_id","id");--> statement-breakpoint
CREATE FUNCTION "forbid_ledger_entry_mutation"() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries are immutable';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "ledger_entries_forbid_update"
  BEFORE UPDATE ON "ledger_entries"
  FOR EACH ROW
  EXECUTE FUNCTION "forbid_ledger_entry_mutation"();--> statement-breakpoint
CREATE TRIGGER "ledger_entries_forbid_delete"
  BEFORE DELETE ON "ledger_entries"
  FOR EACH ROW
  EXECUTE FUNCTION "forbid_ledger_entry_mutation"();
