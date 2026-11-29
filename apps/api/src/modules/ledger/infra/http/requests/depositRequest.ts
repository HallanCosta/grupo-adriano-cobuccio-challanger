import { z } from 'zod';
import { DEPOSIT_METHODS } from '@/modules/ledger/domain/depositMethod.js';

export const depositRequestSchema = z.object({
  amount: z
    .number({ error: 'Informe o valor' })
    .int('O valor deve ser um número inteiro em centavos')
    .positive('O valor deve ser maior que zero'),
  method: z.enum(DEPOSIT_METHODS, {
    error:
      'Informe uma forma de depósito válida (Pix, Boleto ou Cartão de débito)',
  }),
});

export type DepositRequest = z.infer<typeof depositRequestSchema>;

export const idempotencyKeySchema = z
  .string({ error: 'Informe a chave de idempotência' })
  .trim()
  .min(1, 'Informe a chave de idempotência')
  .max(255, 'A chave de idempotência deve ter no máximo 255 caracteres');
