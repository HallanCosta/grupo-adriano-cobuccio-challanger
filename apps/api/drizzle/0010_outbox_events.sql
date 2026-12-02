-- Transactional outbox: work that must happen after a commit (deferred
-- settlement of transfers to 99999999-9, and the system reversal it may
-- trigger) is written in the same transaction as the transfer and picked up
-- by the outbox worker, so it survives an API restart.
CREATE TYPE "public"."outbox_event_status" AS ENUM('PENDING', 'PROCESSED', 'DEAD');--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "outbox_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "outbox_event_status" DEFAULT 'PENDING' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outbox_events_attempts_not_negative" CHECK (attempts >= 0)
);
--> statement-breakpoint
-- The worker only scans due PENDING rows, oldest first.
CREATE INDEX "outbox_events_pending_available_at_idx" ON "outbox_events" USING btree ("available_at","id") WHERE status = 'PENDING';
