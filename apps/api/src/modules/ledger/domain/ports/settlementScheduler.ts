/**
 * Runs work after a delay, once per key. Used so settlement (and a possible
 * system reversal) happens after the transfer response is sent, without
 * queueing the same job twice on a replay in this process.
 */
export abstract class SettlementScheduler {
  abstract schedule(
    key: string,
    work: () => Promise<void>,
    delayMs: number,
  ): void;
}
