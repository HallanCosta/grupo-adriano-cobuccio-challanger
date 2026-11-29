export const DepositMethod = {
  PIX: 'Pix',
  BOLETO: 'Boleto',
  DEBIT_CARD: 'Cartão de débito',
} as const;

export const DEPOSIT_METHODS = [
  DepositMethod.PIX,
  DepositMethod.BOLETO,
  DepositMethod.DEBIT_CARD,
] as const;

export type DepositMethod = (typeof DEPOSIT_METHODS)[number];

export const isDepositMethod = (value: unknown): value is DepositMethod =>
  typeof value === 'string' &&
  (DEPOSIT_METHODS as readonly string[]).includes(value);
