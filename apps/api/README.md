# API (`apps/api`)

API Nest.js da carteira financeira. A documentação de como rodar o monorepo está no [README da raiz](../../README.md).

Endpoints iniciais:

- `GET /` — informações básicas
- `GET /health` — saúde da API (e do Postgres, quando `DATABASE_URL` está definido)
- `GET /metrics` — métricas Prometheus (`prom-client`)

## Ledger

A carteira é a tabela `accounts` (sem coluna de saldo). O saldo atual de uma conta é o `balance_after` do seu último lançamento em `ledger_entries` (ordenado pelo `id` interno), ou 0 se ainda não houver lançamentos. Cada transação tem dois lançamentos em contas diferentes, em centavos inteiros, que somam zero. Os lançamentos são imutáveis.

As tabelas `accounts`, `transactions` e `ledger_entries` têm um `id` interno (`bigint` identity, usado em FKs e na ordem dos lançamentos) e um `public_id` único (`acc_`, `txn_` ou `le_` + UUID v7). Só o `public_id` aparece na API. O `users.id` continua sendo um UUID. Cada conta também tem um `account_number` único no formato brasileiro `NNNNNNNN-D` (8 dígitos, hífen e um dígito verificador 0–9, gerado por um sequence do Postgres a partir de 10000000 e um mod-10 ponderado).

No migrate, o sistema abre `EXTERNAL_CASH` com R$ 3.000.000 (300000000 centavos) em uma transação de abertura contra `SYSTEM_EQUITY`. O seed é idempotente.

No cadastro, o usuário recebe uma conta `USER` com saldo 0. O depósito autenticado (`POST /accounts/me/deposits`) transfere centavos de `EXTERNAL_CASH` para essa conta, em partidas dobradas. Se o valor ultrapassar o saldo de `EXTERNAL_CASH`, a API responde 422 e não lança nada. A forma de depósito (`Pix` ou `Boleto`) entra só como metadado; não há gateway de pagamento.

O cliente deve enviar o header `Idempotency-Key`. Uma retentativa com a mesma chave e o mesmo payload devolve o resultado original, sem um segundo lançamento. A mesma chave com outro payload responde 409.

`GET /accounts/me` devolve o saldo atual (o último `balance_after`), o `accountNumber` e as 6 movimentações mais recentes da conta do usuário autenticado.

`GET /accounts/me/transactions` devolve o extrato completo em páginas, mais recentes primeiro, com paginação por cursor (`created_at` e `id` internos, sem offset). A query aceita `cursor` (opaco, obtido em `nextCursor`) e `limit` (padrão 20, máximo 50). Cada item usa os mesmos campos da lista de `GET /accounts/me` (`refunded`, `reversed`, `refundable`, `reversalOf`, `originalType` e contrapartes). Quando não há mais itens, `nextCursor` é `null`.

A transferência interna (`GET /accounts/lookup` e `POST /accounts/me/transfers`) move centavos entre duas contas `USER`, em uma transação `TRANSFER` com dois lançamentos opostos. O destinatário é identificado pelo `accountNumber`. A consulta devolve o nome completo do destinatário (por exemplo `Maria Silva`) para confirmação. Transferência para a própria conta, conta inexistente ou saldo insuficiente são recusadas; o saldo é conferido dentro da transação, depois de bloquear as duas contas com `FOR UPDATE` na ordem do `id` interno. A mesma `Idempotency-Key` com o mesmo payload reexecuta o resultado original; com payload diferente responde 409.

A devolução (`POST /accounts/me/transactions/:id/refund`) cria uma transação `REFUND` com lançamentos opostos aos da original, ligada por `reversal_of` (o vínculo com a transação original, único: cada movimentação é compensada no máximo uma vez). Quem pode devolver: no depósito, o depositante; na transferência, o destinatário (não o remetente). Uma `REFUND` ou `REVERSAL` não pode ser devolvida, e uma movimentação já revertida pelo sistema responde 409 `ALREADY_REVERSED` (já devolvida: `ALREADY_REFUNDED`). O cliente envia `Idempotency-Key`; a mesma chave e o mesmo payload reexecutam o resultado original; com payload diferente a API responde 409.

Uma devolução de depósito pode deixar o saldo negativo. A devolução de transferência é iniciada pelo destinatário e também pode deixar o saldo dele negativo quando ele já tiver usado o valor: o desafio já trata saldo negativo como estado válido (um depósito soma a um saldo negativo), então a API não recusa a devolução por saldo insuficiente. As contas envolvidas são bloqueadas com `FOR UPDATE` na ordem do `id` interno. `GET /accounts/me` marca a original com `refunded`, `reversed` e `refundable` (depósito do titular ou transferência recebida, ainda não compensada), e a devolução traz `reversalOf` e `originalType`.

O `REVERSAL` é a outra forma de compensação: o sistema desfaz sozinho, sem endpoint, uma transferência que falhou depois de confirmada (conta de teste `99999999-9`, `ReverseInconsistentTransfer`). A liquidação dessa transferência é pedida pelo outbox transacional: uma linha `settlement.requested` em `outbox_events` é gravada na mesma transação da transferência, com `available_at` em `SIMULATED_SETTLEMENT_DELAY_MS` (padrão 4000). O `OutboxWorker` sobe com a API, consulta a cada `OUTBOX_POLL_INTERVAL_MS` (padrão 500) com `FOR UPDATE SKIP LOCKED`, roda a liquidação e, se ela falha, o reversal; erros transitórios são retentados com backoff exponencial (`OUTBOX_RETRY_BASE_MS`, `OUTBOX_RETRY_MAX_MS`) até `OUTBOX_MAX_ATTEMPTS`, e então a linha vira `DEAD`. Um reinício da API entre a transferência e a liquidação não perde o reversal. Métricas: `outbox_events_processed_total{type,outcome}` e `outbox_events_pending`. Os dois usam o mesmo cálculo de lançamentos opostos (`buildCompensatingPostings`) e o mesmo vínculo `reversal_of`; muda o tipo, o metadado `initiatedBy` e as métricas (`ledger_refunds_total` e `ledger_reversals_total`).

## Atualizações em tempo real (SSE)

`GET /accounts/me/events` (autenticado) devolve um stream `text/event-stream` só da conta do chamador. Depois que a transação do banco confirma, a API publica um evento `account.updated` para:

- o titular, em um depósito concluído;
- remetente e destinatário, em uma transferência concluída;
- as contas de usuário envolvidas, em uma devolução (`REFUND`) de depósito ou de transferência, ou em um reversal do sistema (`REVERSAL`).

O payload traz o tipo da transação, o valor em centavos inteiros (com sinal para aquela conta) e o nome completo da contraparte, quando houver. Um evento `ready` marca o momento em que a inscrição já está ativa; um `heartbeat` a cada ~25s evita que a conexão ociosa seja fechada. A inscrição é removida quando o cliente desconecta.

A implementação atual (`InProcessAccountEventPublisher`) é em memória: o evento só chega às conexões SSE do mesmo processo Node. O Compose sobe uma única réplica da API, o que basta neste ambiente. Com mais de uma réplica, as conexões em outro processo não receberiam o evento.

Para várias réplicas, o caminho recomendado é Postgres `LISTEN`/`NOTIFY` (ou um broker equivalente):

1. Depois do commit, além do fan-out local, a API faz `NOTIFY account_events` com o JSON do evento (inclui o `accountPublicId`).
2. Cada processo, ao subir, abre uma conexão dedicada e executa `LISTEN account_events`.
3. Ao receber a notificação, o processo entrega o evento só aos inscritos locais daquela conta.
4. A conexão de escuta precisa reconectar com backoff se o Postgres cair, e o payload do `NOTIFY` deve caber no limite do Postgres (cerca de 8 KB).

Não implementamos `LISTEN`/`NOTIFY` ainda: exige uma conexão estável, reconexão e testes de falha que não valem o risco enquanto houver uma única réplica. As respostas SSE enviam `Cache-Control: no-cache, no-transform`, `Connection: keep-alive` e `X-Accel-Buffering: no` para um proxy futuro não bufferizar o stream. Métricas: `sse_connections_open` e `sse_events_sent_total`. Os logs de abertura, fechamento, publicação e envio levam o `x-correlation-id` da requisição.
