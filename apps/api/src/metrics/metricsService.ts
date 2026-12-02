import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';

@Injectable()
export class MetricsService implements OnModuleInit {
  readonly register = new Registry();
  readonly httpRequestsTotal: Counter<'method' | 'route' | 'status_code'>;
  readonly httpRequestDurationSeconds: Histogram<
    'method' | 'route' | 'status_code'
  >;
  readonly transfersTotal: Counter<'outcome'>;
  readonly transferAmountCentsTotal: Counter;
  readonly transferLookupsTotal: Counter<'outcome'>;
  readonly refundsTotal: Counter<'outcome' | 'original_type'>;
  readonly refundAmountCentsTotal: Counter;
  readonly reversalsTotal: Counter<'outcome' | 'original_type'>;
  readonly reversalAmountCentsTotal: Counter;
  readonly outboxEventsProcessedTotal: Counter<'type' | 'outcome'>;
  readonly outboxEventsPending: Gauge;
  readonly sseConnectionsOpen: Gauge;
  readonly sseEventsSentTotal: Counter<'event'>;

  constructor() {
    this.httpRequestsTotal = new Counter({
      name: 'http_requests_total',
      help: 'Total de requisições HTTP',
      labelNames: ['method', 'route', 'status_code'],
      registers: [this.register],
    });

    this.httpRequestDurationSeconds = new Histogram({
      name: 'http_request_duration_seconds',
      help: 'Duração das requisições HTTP em segundos',
      labelNames: ['method', 'route', 'status_code'],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.register],
    });

    this.transfersTotal = new Counter({
      name: 'ledger_transfers_total',
      help: 'Total de transferências internas, por resultado',
      labelNames: ['outcome'],
      registers: [this.register],
    });

    this.transferAmountCentsTotal = new Counter({
      name: 'ledger_transfer_amount_cents_total',
      help: 'Soma dos valores transferidos com sucesso, em centavos (sem replays)',
      registers: [this.register],
    });

    this.transferLookupsTotal = new Counter({
      name: 'ledger_transfer_lookups_total',
      help: 'Total de consultas de destinatário de transferência, por resultado',
      labelNames: ['outcome'],
      registers: [this.register],
    });

    this.refundsTotal = new Counter({
      name: 'ledger_refunds_total',
      help: 'Total de devoluções (refund) pedidas pelo usuário, por resultado e tipo original',
      labelNames: ['outcome', 'original_type'],
      registers: [this.register],
    });

    this.refundAmountCentsTotal = new Counter({
      name: 'ledger_refund_amount_cents_total',
      help: 'Soma dos valores devolvidos a pedido do usuário, em centavos (sem replays)',
      registers: [this.register],
    });

    this.reversalsTotal = new Counter({
      name: 'ledger_reversals_total',
      help: 'Total de reversals automáticos do sistema por inconsistência, por resultado e tipo original',
      labelNames: ['outcome', 'original_type'],
      registers: [this.register],
    });

    this.reversalAmountCentsTotal = new Counter({
      name: 'ledger_reversal_amount_cents_total',
      help: 'Soma dos valores revertidos pelo sistema, em centavos',
      registers: [this.register],
    });

    this.outboxEventsProcessedTotal = new Counter({
      name: 'outbox_events_processed_total',
      help: 'Eventos do outbox tratados pelo worker, por tipo e resultado (settled, reversed, skipped, retried, dead)',
      labelNames: ['type', 'outcome'],
      registers: [this.register],
    });

    this.outboxEventsPending = new Gauge({
      name: 'outbox_events_pending',
      help: 'Eventos do outbox com status PENDING (vencidos ou não), medido a cada poll do worker',
      registers: [this.register],
    });

    this.sseConnectionsOpen = new Gauge({
      name: 'sse_connections_open',
      help: 'Conexões SSE abertas em GET /accounts/me/events',
      registers: [this.register],
    });

    this.sseEventsSentTotal = new Counter({
      name: 'sse_events_sent_total',
      help: 'Eventos SSE enviados, por tipo de evento',
      labelNames: ['event'],
      registers: [this.register],
    });
  }

  recordTransfer(outcome: string, amountCents?: number): void {
    this.transfersTotal.inc({ outcome });
    if (outcome === 'success' && amountCents !== undefined) {
      this.transferAmountCentsTotal.inc(amountCents);
    }
  }

  recordTransferLookup(outcome: string): void {
    this.transferLookupsTotal.inc({ outcome });
  }

  recordRefund(
    outcome: string,
    originalType?: string,
    amountCents?: number,
  ): void {
    this.refundsTotal.inc({
      outcome,
      original_type: originalType ?? 'unknown',
    });
    if (outcome === 'success' && amountCents !== undefined) {
      this.refundAmountCentsTotal.inc(amountCents);
    }
  }

  recordReversal(
    outcome: string,
    originalType?: string,
    amountCents?: number,
  ): void {
    this.reversalsTotal.inc({
      outcome,
      original_type: originalType ?? 'unknown',
    });
    if (outcome === 'success' && amountCents !== undefined) {
      this.reversalAmountCentsTotal.inc(amountCents);
    }
  }

  recordOutboxEvent(type: string, outcome: string): void {
    this.outboxEventsProcessedTotal.inc({ type, outcome });
  }

  setOutboxPending(total: number): void {
    this.outboxEventsPending.set(total);
  }

  incrementSseConnections(): void {
    this.sseConnectionsOpen.inc();
  }

  decrementSseConnections(): void {
    this.sseConnectionsOpen.dec();
  }

  recordSseEventSent(event: string): void {
    this.sseEventsSentTotal.inc({ event });
  }

  onModuleInit(): void {
    collectDefaultMetrics({ register: this.register });
  }

  async getMetrics(): Promise<string> {
    return this.register.metrics();
  }

  contentType(): string {
    return this.register.contentType;
  }
}
