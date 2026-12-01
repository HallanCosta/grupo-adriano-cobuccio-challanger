import { z } from 'zod';
import { isTransferDestinationAccountNumber } from '@/modules/ledger/domain/simulatedFailureAccount.js';

export const transferRequestSchema = z.object({
  destinationAccountNumber: z
    .string({ error: 'Informe o número da conta de destino' })
    .trim()
    .refine(isTransferDestinationAccountNumber, {
      message:
        'Informe um número de conta válido (8 dígitos, hífen e dígito verificador)',
    }),
  amount: z
    .number({ error: 'Informe o valor' })
    .int('O valor deve ser um número inteiro em centavos')
    .positive('O valor deve ser maior que zero'),
});

export type TransferRequest = z.infer<typeof transferRequestSchema>;
