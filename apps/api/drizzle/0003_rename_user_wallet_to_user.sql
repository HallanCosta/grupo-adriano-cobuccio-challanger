-- drizzle-kit would drop and recreate the enum, which fails to recast existing
-- USER_WALLET rows to the new type. Rename the value in place instead; rows
-- keep the same internal enum ordinal and just change their label.
ALTER TABLE "accounts" DROP CONSTRAINT "accounts_owner_matches_type";--> statement-breakpoint
ALTER TYPE "public"."account_type" RENAME VALUE 'USER_WALLET' TO 'USER';--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_owner_matches_type" CHECK ((type = 'USER' AND user_id IS NOT NULL) OR (type <> 'USER' AND user_id IS NULL));
