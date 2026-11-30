import { z } from 'zod';
import { MAX_ACCOUNT_TRANSACTIONS_PAGE_SIZE } from '@/modules/ledger/domain/accountMovements.js';
import { decodeMovementCursor } from '@/modules/ledger/domain/movementCursor.js';

export const listTransactionsQuerySchema = z.object({
  cursor: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === '' ? undefined : value))
    .refine(
      (value) => value === undefined || decodeMovementCursor(value) !== null,
      { message: 'Informe um cursor válido' },
    ),
  limit: z.coerce
    .number({ error: 'Informe um limite válido' })
    .int({ error: 'Informe um limite válido' })
    .min(1, { message: 'Informe um limite válido' })
    .max(MAX_ACCOUNT_TRANSACTIONS_PAGE_SIZE, {
      message: `O limite máximo é ${MAX_ACCOUNT_TRANSACTIONS_PAGE_SIZE}`,
    })
    .optional(),
});

export type ListTransactionsQuery = z.infer<typeof listTransactionsQuerySchema>;
