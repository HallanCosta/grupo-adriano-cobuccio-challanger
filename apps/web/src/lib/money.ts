/** Formats and parses BRL amounts from integer cents. Never uses floats as the source of truth. */

export const formatBrlFromCents = (cents: number): string => {
  const isNegative = cents < 0;
  const absolute = Math.abs(cents);
  const reais = Math.trunc(absolute / 100);
  const centavos = absolute % 100;
  const groupedReais = reais.toLocaleString("pt-BR");
  const formatted = `R$ ${groupedReais},${String(centavos).padStart(2, "0")}`;
  return isNegative ? `-${formatted}` : formatted;
};

export const formatSignedBrlFromCents = (cents: number): string => {
  if (cents > 0) return `+ ${formatBrlFromCents(cents)}`;
  return formatBrlFromCents(cents);
};

/** Keeps only digits and treats them as the cent value, capped at 10 digits. */
export const parseDigitsToCents = (raw: string): number => {
  const digits = raw.replaceAll(/\D/g, "").slice(0, 10);
  if (digits.length === 0) return 0;
  return Number.parseInt(digits, 10);
};

/** Mask shown in the amount field, e.g. 123456 -> "1.234,56". */
export const formatCentsInput = (cents: number): string => {
  if (cents <= 0) return "";
  const reais = Math.trunc(cents / 100);
  const centavos = cents % 100;
  return `${reais.toLocaleString("pt-BR")},${String(centavos).padStart(2, "0")}`;
};

export const formatMovementDate = (iso: string): string =>
  new Date(iso)
    .toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    })
    .replaceAll(".", "");

export const formatReceiptDate = (iso: string): string =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
