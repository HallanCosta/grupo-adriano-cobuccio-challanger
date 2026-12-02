import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/*
 * Single source of the database schema, read by drizzle-kit to generate the
 * SQL migrations in `apps/api/drizzle`. Tables live together here because
 * the database is shared by every module.
 */

export const accountType = pgEnum('account_type', [
  'USER',
  'EXTERNAL_CASH',
  'SYSTEM_EQUITY',
  'FAILURE_SIMULATION',
]);

export const transactionType = pgEnum('transaction_type', [
  'OPENING',
  'DEPOSIT',
  'TRANSFER',
  'REFUND',
  'REVERSAL',
]);

/** 8-digit bodies for `accounts.account_number` (10_000_000–99_999_999). */
export const accountNumberSeq = pgSequence('account_number_seq', {
  startWith: 10_000_000,
  minValue: 10_000_000,
  maxValue: 99_999_999,
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('users_email_unique').on(table.email),
    // Emails are stored normalized, so the unique constraint is
    // case-insensitive in practice even under concurrent requests.
    check('users_email_normalized', sql`email = lower(btrim(email))`),
  ],
);

export const accounts = pgTable(
  'accounts',
  {
    id: bigint('id', { mode: 'bigint' })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    publicId: text('public_id').notNull(),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    type: accountType('type').notNull(),
    accountNumber: text('account_number').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('accounts_public_id_unique').on(table.publicId),
    unique('accounts_account_number_unique').on(table.accountNumber),
    check(
      'accounts_account_number_format',
      sql`account_number ~ '^[0-9]{8}-[0-9]$'`,
    ),
    // One account per user. NULLs (system accounts) don't collide.
    unique('accounts_user_id_unique').on(table.userId),
    // At most one system account of each type (EXTERNAL_CASH, SYSTEM_EQUITY,
    // FAILURE_SIMULATION).
    uniqueIndex('accounts_system_type_unique')
      .on(table.type)
      .where(sql`user_id IS NULL`),
    check(
      'accounts_owner_matches_type',
      sql`(type = 'USER' AND user_id IS NOT NULL) OR (type <> 'USER' AND user_id IS NULL)`,
    ),
  ],
);

export const transactions = pgTable(
  'transactions',
  {
    id: bigint('id', { mode: 'bigint' })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    publicId: text('public_id').notNull(),
    type: transactionType('type').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    /**
     * Link to the original transaction, set on REFUND and REVERSAL rows. The
     * column kept its first name (`reversal_of`); it is unique so an original
     * is compensated at most once, whichever of the two did it.
     */
    reversalOf: bigint('reversal_of', { mode: 'bigint' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('transactions_public_id_unique').on(table.publicId),
    unique('transactions_reversal_of_unique').on(table.reversalOf),
    foreignKey({
      name: 'transactions_reversal_of_transactions_id_fk',
      columns: [table.reversalOf],
      foreignColumns: [table.id],
    }).onDelete('restrict'),
  ],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: bigint('id', { mode: 'bigint' })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    publicId: text('public_id').notNull(),
    transactionId: bigint('transaction_id', { mode: 'bigint' })
      .notNull()
      .references(() => transactions.id, { onDelete: 'restrict' }),
    accountId: bigint('account_id', { mode: 'bigint' })
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    // Signed integer cents: positive credits the account, negative debits it.
    amount: bigint('amount', { mode: 'bigint' }).notNull(),
    // Account balance immediately after this entry was applied.
    balanceAfter: bigint('balance_after', { mode: 'bigint' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('ledger_entries_public_id_unique').on(table.publicId),
    // One entry per account per transaction (two accounts, two entries).
    unique('ledger_entries_transaction_id_account_id_unique').on(
      table.transactionId,
      table.accountId,
    ),
    index('ledger_entries_account_id_id_idx').on(table.accountId, table.id),
    index('ledger_entries_account_id_created_at_id_idx').on(
      table.accountId,
      table.createdAt,
      table.id,
    ),
    check('ledger_entries_amount_not_zero', sql`amount <> 0`),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: bigint('id', { mode: 'bigint' })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    transactionId: bigint('transaction_id', { mode: 'bigint' }).references(
      () => transactions.id,
      { onDelete: 'restrict' },
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('idempotency_keys_user_id_key_unique').on(table.userId, table.key),
  ],
);

export const outboxEventStatus = pgEnum('outbox_event_status', [
  'PENDING',
  'PROCESSED',
  'DEAD',
]);

/**
 * Transactional outbox. Rows are inserted in the same transaction as the
 * change that needs follow-up work (e.g. `settlement.requested` for a
 * transfer to 99999999-9) and processed by the outbox worker after
 * `available_at`, so the work survives a restart.
 */
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: bigint('id', { mode: 'bigint' })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: outboxEventStatus('status').notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    availableAt: timestamp('available_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // The worker only scans due PENDING rows, oldest first.
    index('outbox_events_pending_available_at_idx')
      .on(table.availableAt, table.id)
      .where(sql`status = 'PENDING'`),
    check('outbox_events_attempts_not_negative', sql`attempts >= 0`),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type AccountRow = typeof accounts.$inferSelect;
export type TransactionRow = typeof transactions.$inferSelect;
export type LedgerEntryRow = typeof ledgerEntries.$inferSelect;
export type IdempotencyKeyRow = typeof idempotencyKeys.$inferSelect;
export type OutboxEventRow = typeof outboxEvents.$inferSelect;
