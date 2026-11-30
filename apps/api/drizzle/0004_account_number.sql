-- Account numbers: 8-digit body from account_number_seq + hyphen +
-- weighted mod-10 check digit. The SQL function must stay in sync with
-- checkDigitFor in src/modules/ledger/domain/accountNumber.ts.
CREATE SEQUENCE "public"."account_number_seq" INCREMENT BY 1 MINVALUE 10000000 MAXVALUE 99999999 START WITH 10000000 CACHE 1;--> statement-breakpoint
CREATE FUNCTION "public"."account_number_check_digit"(body text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  total integer := 0;
  index integer;
  digit integer;
  weight integer;
BEGIN
  IF body !~ '^[0-9]{8}$' THEN
    RAISE EXCEPTION 'account number body must be exactly 8 digits';
  END IF;
  FOR index IN 1..8 LOOP
    digit := substr(body, index, 1)::integer;
    weight := CASE WHEN index % 2 = 1 THEN 2 ELSE 1 END;
    total := total + digit * weight;
  END LOOP;
  RETURN ((10 - (total % 10)) % 10)::text;
END;
$$;
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "account_number" text;--> statement-breakpoint
UPDATE "accounts" AS account
SET "account_number" = assigned.body || '-' || "public"."account_number_check_digit"(assigned.body)
FROM (
  SELECT id, lpad(nextval('public.account_number_seq')::text, 8, '0') AS body
  FROM "accounts"
) AS assigned
WHERE account.id = assigned.id;--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "account_number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_account_number_unique" UNIQUE("account_number");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_account_number_format" CHECK (account_number ~ '^[0-9]{8}-[0-9]$');
