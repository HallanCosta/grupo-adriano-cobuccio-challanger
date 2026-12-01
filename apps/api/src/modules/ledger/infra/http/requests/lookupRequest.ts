import { z } from 'zod';
import { isTransferDestinationAccountNumber } from '@/modules/ledger/domain/simulatedFailureAccount.js';

export const lookupQuerySchema = z.object({
  accountNumber: z
    .string({ error: 'Informe o número da conta' })
    .trim()
    .refine(isTransferDestinationAccountNumber, {
      message:
        'Informe um número de conta válido (8 dígitos, hífen e dígito verificador)',
    }),
});

export type LookupQuery = z.infer<typeof lookupQuerySchema>;
