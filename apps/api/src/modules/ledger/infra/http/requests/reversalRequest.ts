import { z } from 'zod';
import {
  PublicIdPrefix,
  publicIdPattern,
} from '@/modules/ledger/domain/publicId.js';

export const reversalParamsSchema = z.object({
  transactionId: z
    .string()
    .regex(
      publicIdPattern(PublicIdPrefix.transaction),
      'Informe uma movimentação válida.',
    ),
});

export type ReversalParams = z.infer<typeof reversalParamsSchema>;
