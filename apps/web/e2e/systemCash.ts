import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";

/** Opening reserve seeded for EXTERNAL_CASH, in cents (R$ 3.000.000,00). */
export const SYSTEM_ACCOUNT_OPENING_CENTS = 300_000_000;

const resolveRepoRoot = (): string => {
  const candidates = [
    process.cwd(),
    path.resolve(process.cwd(), ".."),
    path.resolve(process.cwd(), "../.."),
  ];
  const found = candidates.find((dir) =>
    existsSync(path.join(dir, "docker-compose.yml")),
  );
  if (!found) {
    throw new Error(`Could not locate repo root from ${process.cwd()}`);
  }
  return found;
};

const readDotEnv = (repoRoot: string): Record<string, string> => {
  const envPath = path.join(repoRoot, ".env");
  if (!existsSync(envPath)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    values[trimmed.slice(0, separator)] = trimmed.slice(separator + 1);
  }
  return values;
};

export const databaseUrl = (): string => {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = readDotEnv(resolveRepoRoot());
  if (env.DATABASE_URL) return env.DATABASE_URL;
  const user = env.POSTGRES_USER ?? "test";
  const password = env.POSTGRES_PASSWORD ?? "test123";
  const database = env.POSTGRES_DB ?? "test";
  const port = env.POSTGRES_PORT ?? "5432";
  return `postgresql://${user}:${password}@localhost:${port}/${database}`;
};

const resolveApiPackageJson = (): string => {
  const candidates = [
    path.join(resolveRepoRoot(), "apps/api/package.json"),
    path.resolve(process.cwd(), "apps/api/package.json"),
    path.resolve(process.cwd(), "../api/package.json"),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      `Could not locate apps/api/package.json from ${process.cwd()}`,
    );
  }
  return found;
};

type PgClient = {
  connect: () => Promise<void>;
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
  end: () => Promise<void>;
};

const createPgClient = (): PgClient => {
  const requireFromApi = createRequire(resolveApiPackageJson());
  const { Client } = requireFromApi("pg") as { Client: new (config: { connectionString: string }) => PgClient };
  return new Client({ connectionString: databaseUrl() });
};

const latestBalanceSql = (accountType: "EXTERNAL_CASH" | "SYSTEM_EQUITY") => `
  SELECT COALESCE(
    (
      SELECT le.balance_after
      FROM ledger_entries le
      JOIN accounts a ON a.id = le.account_id
      WHERE a.type = '${accountType}' AND a.user_id IS NULL
      ORDER BY le.id DESC
      LIMIT 1
    ),
    0
  )::text AS balance
`;

export const getExternalCashBalanceCents = async (): Promise<number> => {
  const client = createPgClient();
  await client.connect();
  try {
    const result = await client.query(latestBalanceSql("EXTERNAL_CASH"));
    return Number(result.rows[0]?.balance ?? 0);
  } finally {
    await client.end();
  }
};

/**
 * Tops EXTERNAL_CASH back up to at least `minimumCents` with a balanced
 * OPENING against SYSTEM_EQUITY. Safe to run more than once.
 */
export const ensureSystemCashReserve = async (
  minimumCents: number = SYSTEM_ACCOUNT_OPENING_CENTS,
): Promise<void> => {
  const client = createPgClient();
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT id FROM accounts WHERE type = 'EXTERNAL_CASH' AND user_id IS NULL FOR UPDATE`,
    );
    await client.query(
      `SELECT id FROM accounts WHERE type = 'SYSTEM_EQUITY' AND user_id IS NULL FOR UPDATE`,
    );

    const cashResult = await client.query(latestBalanceSql("EXTERNAL_CASH"));
    const equityResult = await client.query(latestBalanceSql("SYSTEM_EQUITY"));
    const cashIdResult = await client.query(
      `SELECT id FROM accounts WHERE type = 'EXTERNAL_CASH' AND user_id IS NULL`,
    );
    const equityIdResult = await client.query(
      `SELECT id FROM accounts WHERE type = 'SYSTEM_EQUITY' AND user_id IS NULL`,
    );

    const cashId = cashIdResult.rows[0]?.id;
    const equityId = equityIdResult.rows[0]?.id;
    if (cashId == null || equityId == null) {
      throw new Error(
        "System accounts are missing. Run `pnpm compose:up` so migrations can seed EXTERNAL_CASH and SYSTEM_EQUITY.",
      );
    }

    const cashBalance = Number(cashResult.rows[0]?.balance ?? 0);
    const equityBalance = Number(equityResult.rows[0]?.balance ?? 0);
    const deficit = minimumCents - cashBalance;
    if (deficit <= 0) {
      await client.query("COMMIT");
      return;
    }

    await client.query(
      `
      WITH ins_tx AS (
        INSERT INTO transactions (public_id, type, metadata)
        VALUES ($1, 'OPENING', $2::jsonb)
        RETURNING id
      ),
      ins_cash AS (
        INSERT INTO ledger_entries (
          public_id, transaction_id, account_id, amount, balance_after
        )
        SELECT $3, ins_tx.id, $4, $6::bigint, $7::bigint
        FROM ins_tx
        RETURNING id
      ),
      ins_equity AS (
        INSERT INTO ledger_entries (
          public_id, transaction_id, account_id, amount, balance_after
        )
        SELECT $5, ins_tx.id, $8, (0 - $6::bigint), $9::bigint
        FROM ins_tx
        RETURNING id
      )
      SELECT
        (SELECT id FROM ins_tx) AS transaction_id,
        (SELECT id FROM ins_cash) AS cash_entry_id,
        (SELECT id FROM ins_equity) AS equity_entry_id
      `,
      [
        randomUUID(),
        JSON.stringify({ source: "system_cash_reserve" }),
        randomUUID(),
        cashId,
        randomUUID(),
        deficit,
        cashBalance + deficit,
        equityId,
        equityBalance - deficit,
      ],
    );
    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The connection may already be aborted.
    }
    throw error;
  } finally {
    await client.end();
  }
};

/** Formats cents as the masked deposit input value, e.g. 300000001 → "3.000.000,01". */
export const formatDepositInputFromCents = (cents: number): string => {
  const negative = cents < 0;
  const absolute = Math.abs(cents);
  const whole = Math.floor(absolute / 100);
  const fraction = absolute % 100;
  return `${negative ? "-" : ""}${whole.toLocaleString("pt-BR")},${String(fraction).padStart(2, "0")}`;
};
