import { BadRequestException } from '@nestjs/common';
import { idempotencyKeySchema } from './requests/depositRequest.js';

/** Reads the Idempotency-Key header and maps failures to the same 400 shape as body validation. */
export const parseIdempotencyKey = (value: string | undefined): string => {
  const parsed = idempotencyKeySchema.safeParse(value);
  if (parsed.success) {
    return parsed.data;
  }

  throw new BadRequestException({
    statusCode: 400,
    code: 'VALIDATION_FAILED',
    message: 'Dados inválidos',
    errors: parsed.error.issues.map((issue) => ({
      field: 'idempotencyKey',
      message: issue.message,
    })),
  });
};
