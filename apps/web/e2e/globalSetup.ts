import { ensureSystemCashReserve } from "./systemCash";

/** Replenish EXTERNAL_CASH before the web e2e suite so a prior drained run recovers. */
export default async function globalSetup(): Promise<void> {
  await ensureSystemCashReserve();
}
