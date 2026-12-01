import { z } from 'zod';
import {
  PublicIdPrefix,
  publicIdPattern,
} from '@/modules/ledger/domain/publicId.js';

export const refundParamsSchema = z.object({
  transactionId: z
    .string()
    .regex(
      publicIdPattern(PublicIdPrefix.transaction),
      'Informe uma movimentação válida.',
    ),
});

export type RefundParams = z.infer<typeof refundParamsSchema>;
