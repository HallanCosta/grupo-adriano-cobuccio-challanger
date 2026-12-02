# 🏦 Carteira financeira — Grupo Adriano Cobuccio

![Home da carteira de Hállan Costa com saldo de R$ 500,00, as movimentações recentes (Depósito, Devolução, Revertida e Reversal em amarelo) e um aviso em tempo real de que Maria Silva devolveu R$ 80,00](docs/assets/carteira.png)

Desafio técnico: monorepo com **Next.js** (`apps/web`), **Nest.js** (`apps/api`) e **TypeScript**. A forma principal de rodar o ambiente é o **Docker Compose**. O termo GAC usado no projeto é abreviação de **Grupo Adriano Cobuccio**.

## 📑 Sumário

1. [📋 Pré-requisitos](#-pré-requisitos)
2. [🚀 Como rodar](#-como-rodar)
3. [🧪 Testes](#-testes)
4. [🛠 Tecnologias](#-tecnologias)
5. [🧱 Modelagem de dados](#-modelagem-de-dados)
6. [🔌 Endpoints](#-endpoints)
7. [🧠 Algumas decisões do projeto](#-algumas-decisões-do-projeto)
8. [✅ Requisitos e onde estão no código](#-requisitos-e-onde-estão-no-código)
9. [🔭 Implementações futuras](#-implementações-futuras)
10. [👨‍💻 Contribuidores](#-contribuidores)

## 📋 Pré-requisitos

- Docker e Docker Compose
- Node.js 24 (há um `.nvmrc`) e [pnpm](https://pnpm.io/) 11, usados pelos comandos abaixo

## 🚀 Como rodar

```sh
cp .env.example .env
pnpm compose:down && pnpm compose:up   # docker compose down / docker compose up --build -d
```

As migrations são aplicadas automaticamente (serviço `migrate`) antes da API subir. Logs: `docker compose logs -f`.

| Serviço  | URL                           |
|----------|-------------------------------|
| Web      | http://localhost:3000         |
| Cadastro | http://localhost:3000/cadastro |
| Login    | http://localhost:3000/login    |
| Carteira | http://localhost:3000/carteira (saldo, as 6 movimentações mais recentes, depósito, transferência, devolução, Reversal e extrato em tempo real; exige login) |
| Extrato  | http://localhost:3000/carteira/extrato (histórico completo com rolagem infinita; exige login) |
| API      | http://localhost:3001         |
| Health   | http://localhost:3001/health  |
| Metrics  | http://localhost:3001/metrics |
| Postgres | `127.0.0.1:5432`              |

Métricas em `/metrics`: `http_requests_total`, `http_request_duration_seconds`, `ledger_transfers_total`, `ledger_transfer_amount_cents_total`, `ledger_transfer_lookups_total`, `ledger_refunds_total`, `ledger_refund_amount_cents_total`, `ledger_reversals_total`, `ledger_reversal_amount_cents_total`, `outbox_events_processed_total`, `outbox_events_pending`, `sse_connections_open` e `sse_events_sent_total`.

### Testando na prática

1. Crie duas contas em [/cadastro](http://localhost:3000/cadastro) (por exemplo, em janelas anônimas diferentes) e abra a carteira de cada uma.
2. Na conta A, clique em **Depositar**, informe um valor e confirme o depósito.
3. Na home da conta B, copie o **número da conta** (formato `NNNNNNNN-D`, ao lado de “Conta”). Na conta A, clique em **Transferir**, cole o número, confira o destinatário e confirme. O saldo das duas carteiras atualiza em tempo real (SSE).
4. Na conta B, na transferência recebida, clique em **Devolver** e confirme a devolução (refund, pedido pelo usuário). O valor volta para A, também em tempo real.
5. Para ver o reversal por inconsistência, na conta A transfira para a conta de teste `99999999-9` (o destinatário aparece como “Conta de teste (falha simulada)”). O débito entra no extrato como **Em liquidação**; cerca de 4 segundos depois (`SIMULATED_SETTLEMENT_DELAY_MS`) ele passa a **Revertida**, surge o lançamento amarelo **Reversal** e o saldo volta.
6. O histórico completo está em [/carteira/extrato](http://localhost:3000/carteira/extrato) (na home, o atalho **Extrato** mostra só as 6 mais recentes).

## 🧪 Testes

Com o ambiente no ar (`pnpm compose:up`):

```sh
pnpm install
pnpm test            # unitários
pnpm test:e2e        # API (Vitest) + web (Playwright)
pnpm test:e2e:api    # integração da API com o Postgres (banco separado, <POSTGRES_DB>_test)
pnpm test:e2e:web    # Playwright em /cadastro, /login, /carteira e /carteira/extrato, contra o Compose (http://localhost:3000)
```

Na primeira execução do e2e web, instale o Chromium do Playwright:

```sh
pnpm --filter web exec playwright install chromium
```

A URL base do e2e web pode ser trocada com `PLAYWRIGHT_BASE_URL` (padrão `http://localhost:3000`) e a URL da API usada para criar usuários de teste com `PLAYWRIGHT_API_URL` (padrão `http://localhost:3001`).

Outros scripts: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm db:migrate`.

## 🛠 Tecnologias

**API**
- Nest.js 12 — módulos, injeção de dependências e HTTP
- Drizzle ORM 0.45 — acesso tipado ao Postgres; migrations em `apps/api/drizzle`
- pg 8 — driver do Postgres
- zod 4 — validação de entrada
- argon2 0.45 — hash de senha
- @nestjs/jwt 12 — emissão e verificação do JWT
- pino 10 — logs estruturados em JSON com `x-correlation-id`
- prom-client 15 — métricas Prometheus
- Vitest 4 — testes unitários e e2e da API

**Web**
- Next.js 16 — App Router e Server Actions
- React 19 — interface
- Tailwind CSS 4 — estilos
- lucide-react 1 — ícones
- Playwright 1 — testes e2e

**Infra e qualidade**
- Docker Compose — forma principal de rodar o ambiente
- Postgres 16.16 — banco de dados
- Node.js 24 — runtime
- pnpm 11 — workspaces e instalação
- TypeScript 6 na API e 5 no web — tipagem estática
- ESLint 9 — lint do web
- oxlint 1 — lint da API

## 🧱 Modelagem de dados

![Modelagem de dados da carteira GAC: tabelas users, accounts, transactions, ledger_entries, idempotency_keys e outbox_events, com os enums account_type, transaction_type e outbox_event_status e a sequence account_number_seq](docs/assets/data-model.png)

Fonte editável: [`data-model.excalidraw`](docs/assets/data-model.excalidraw) (abre em [excalidraw.com](https://excalidraw.com)).

- O saldo da conta não tem coluna própria: é o `balance_after` do último lançamento em `ledger_entries`.
- Os lançamentos são imutáveis (o banco recusa `UPDATE` e `DELETE`), em centavos `bigint`, com `amount <> 0`.
- `transactions.reversal_of` é único e liga um `REFUND` ou um `REVERSAL` à transação original, então ela é compensada no máximo uma vez.
- `idempotency_keys` é único por `(user_id, key)`.
- `outbox_events` é o outbox transacional: guarda o trabalho que precisa acontecer depois do commit (hoje `settlement.requested`, com `status` `PENDING`/`PROCESSED`/`DEAD`, `attempts`, `available_at` e `last_error`). Um índice parcial em `(available_at, id) WHERE status = 'PENDING'` mantém a busca do worker barata.
- Contas de sistema (`EXTERNAL_CASH`, `SYSTEM_EQUITY`, `FAILURE_SIMULATION`) não têm `user_id`; só o tipo `USER` pertence a um usuário.

## 🔌 Endpoints

A API escuta na porta **3001** (`http://localhost:3001`).

- `POST /auth/register` — cadastro de usuário (página `/cadastro` no web)
- `POST /auth/login` — login; devolve um JWT (página `/login` no web)
- `GET /auth/me` — usuário autenticado (exige `Authorization: Bearer <token>`)
- `GET /accounts/me` — saldo, número da conta (`NNNNNNNN-D`) e as 6 movimentações mais recentes da conta autenticada
- `GET /accounts/me/transactions` — extrato paginado da conta autenticada (query `cursor` e `limit`; `nextCursor` para a próxima página)
- `POST /accounts/me/deposits` — depósito autenticado (header `Idempotency-Key`; método `Pix` ou `Boleto`; 422 se `EXTERNAL_CASH` não cobrir o valor)
- `GET /accounts/lookup?accountNumber=` — consulta o destinatário de uma transferência (nome completo)
- `POST /accounts/me/transfers` — transferência interna autenticada (header `Idempotency-Key`; body `{ destinationAccountNumber, amount }` em centavos). Responde `status: "COMPLETED"` ou, para a conta de teste `99999999-9`, `status: "PENDING_SETTLEMENT"`; o reversal chega depois (~4 s, `SIMULATED_SETTLEMENT_DELAY_MS`), pelo worker do outbox, que consulta a fila a cada `OUTBOX_POLL_INTERVAL_MS` (padrão 500 ms). Um replay antes disso responde `PENDING_SETTLEMENT` (nada é reagendado); depois do reversal responde `status: "REVERSED"` com o bloco `reversal`
- `POST /accounts/me/transactions/:id/refund` — devolução (refund) de um depósito (pelo depositante) ou de uma transferência (pelo destinatário) (header `Idempotency-Key`; uma transação só pode ser devolvida uma vez e não pode ser devolvida depois de revertida pelo sistema)
- `GET /accounts/me/events` — stream SSE (`account.updated`) da conta autenticada, depois que um depósito, transferência, devolução (`REFUND`) ou reversal do sistema (`REVERSAL`) é gravado
- `GET /health` — saúde da API e checagem do Postgres
- `GET /metrics` — métricas Prometheus (`prom-client`)

## 🧠 Algumas decisões do projeto

**Repository.** O domínio e a aplicação dependem de portas (`LedgerRepository`, `AccountRepository`, `IdempotencyKeyRepository`, `UserRepository`). Essas interfaces ficam em `domain/ports`; o Drizzle as implementa no infra (`DrizzleLedgerRepository` e as demais), na direção da inversão de dependência (DIP).

**Use case.** Cada ação é uma classe com uma responsabilidade: comandos como `RegisterUser`, `Authenticate`, `DepositFunds`, `TransferFunds`, `RefundTransaction` e `ReverseInconsistentTransfer`, e consultas no estilo CQS como `GetAccount`, `ListAccountTransactions` e `LookupRecipient`.

**Unit of Work.** A [Unit of Work](https://martinfowler.com/eaaCatalog/unitOfWork.html) (`UnitOfWork`) envolve o débito de uma conta e o crédito da outra na mesma transação: ou os dois lançamentos são gravados, ou nada é persistido.

**Money em centavos.** Os valores trafegam como `bigint` em centavos inteiros (por exemplo em `LedgerPosting`), nunca `float`, evitando erros de arredondamento. Ver [Currency as Value](https://martinfowler.com/bliki/CurrencyAsValue.html).

**Ledger.** Os lançamentos contábeis são imutáveis. Em vez de atualizar um campo de saldo, cada transação segue partidas dobradas: exatamente um débito e um crédito que se anulam. Não há coluna de saldo em `accounts`; o saldo atual é o `balance_after` do último lançamento da conta. Nada é editado: uma devolução (`REFUND`, pedida pelo usuário) ou um reversal (`REVERSAL`, feito pelo sistema por inconsistência) cria uma nova transação com lançamentos opostos.

**Refund e reversal compartilham a lógica de compensação.** Os dois usam `buildCompensatingPostings` em [`compensation.ts`](apps/api/src/modules/ledger/domain/compensation.ts) e se ligam à original pela coluna única `reversal_of`, então a movimentação é compensada no máximo uma vez. Devolver algo já revertido responde 409 `ALREADY_REVERSED`; devolver duas vezes, 409 `ALREADY_REFUNDED`. A diferença está no tipo (`REFUND` x `REVERSAL`), em `initiatedBy` (`user` x `system`), no rótulo do extrato e nas métricas (`ledger_refunds_total` x `ledger_reversals_total`).

**Idempotency-Key.** O header `Idempotency-Key` impede que a mesma operação seja processada duas vezes por engano. A mesma chave com o mesmo payload devolve o resultado original; a mesma chave com payload diferente responde 409.

**Resposta `201` com `PENDING_SETTLEMENT`.** Uma transferência para a conta de teste `99999999-9` responde `201` com `status: "PENDING_SETTLEMENT"` porque o dinheiro já saiu e a transação já está gravada; a liquidação é que falha depois. Um `4xx` sugeriria que nada aconteceu; um `5xx` convidaria a retentar. Um replay com a mesma `Idempotency-Key`, depois do reversal, responde `status: "REVERSED"`.

**Transactional outbox.** A liquidação adiada não fica num `setTimeout` em memória: na mesma `UnitOfWork` que grava a transferência para `99999999-9`, a API insere em `outbox_events` uma linha `settlement.requested` com `available_at = now() + SIMULATED_SETTLEMENT_DELAY_MS`. A transferência e o pedido de liquidação são gravados juntos ou nenhum dos dois ([Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)). O `OutboxWorker` sobe com a API e, a cada `OUTBOX_POLL_INTERVAL_MS`, pega as linhas vencidas com `SELECT ... FOR UPDATE SKIP LOCKED`, então dois workers nunca tratam a mesma linha ao mesmo tempo. Para cada linha ele roda `TransferSettlement`; se a liquidação falha, chama `ReverseInconsistentTransfer`, que é idempotente pelo índice único de `reversal_of`, e marca a linha `PROCESSED`. Erros transitórios voltam para a fila com backoff exponencial (`OUTBOX_RETRY_BASE_MS`, dobrando a cada tentativa); depois de `OUTBOX_MAX_ATTEMPTS` a linha vira `DEAD` e é registrada no log. Se a API cair entre a transferência e a liquidação, a linha continua `PENDING` e o próximo processo faz o reversal sozinho, sem replay do cliente. No desligamento (`SIGTERM`), o worker para de consultar e espera o lote em andamento. Métricas: `outbox_events_processed_total{type,outcome}` e `outbox_events_pending`.

**Drizzle.** O ORM é fortemente tipado e deixa explícito o controle de concorrência com `SELECT ... FOR UPDATE`, adquirindo locks nas linhas envolvidas. As contas são bloqueadas na ordem estável do `id` interno, para evitar deadlock. O Postgres serializa operações simultâneas de saldo sobre as mesmas contas. Ver [Race conditions e locks](https://dev.to/lerian/race-conditions-e-locks-garantindo-a-integridade-das-transacoes-financeiras-24b3).

**Pessimistic lock.** `FOR UPDATE` é um bloqueio pessimista: no Postgres ele impede writes concorrentes e outras leituras com lock (`FOR UPDATE` / `FOR SHARE`) nessas linhas até o commit. Um `SELECT` simples não fica bloqueado (snapshot do MVCC). Assim, transferências concorrentes nas mesmas contas se serializam e a checagem de saldo sempre usa o valor mais recente.

**Nest.js.** Os módulos e a injeção de dependências do Nest encaixam na Clean Architecture: a aplicação recebe as portas, e o infra é plugado no módulo.

**Next.js (App Router e Server Actions).** O token fica num cookie `httpOnly` (`gac_session`), definido por uma Server Action; o navegador nunca vê o JWT.

**SSE.** As atualizações da carteira são unidirecionais (servidor → cliente). SSE cobre esse caso com menos complexidade do que um WebSocket.

## ✅ Requisitos

**Cadastro.** `POST /auth/register` cria o usuário e abre a conta `USER` na mesma transação.
[`registerUser.ts`](apps/api/src/modules/auth/application/commands/registerUser.ts),
[`authController.ts`](apps/api/src/modules/auth/infra/http/authController.ts),
[`drizzleUserRepository.ts`](apps/api/src/modules/auth/infra/persistence/drizzleUserRepository.ts),
[`drizzleAccountRepository.ts`](apps/api/src/modules/ledger/infra/persistence/drizzleAccountRepository.ts),
[`cadastro/actions.ts`](apps/web/src/app/cadastro/actions.ts),
[`cadastro/page.tsx`](apps/web/src/app/cadastro/page.tsx).
Testes: [`register.e2e.ts`](apps/api/test/auth/register.e2e.ts), [`registration.spec.ts`](apps/web/e2e/registration.spec.ts).

**Autenticação.** O login emite um JWT; o web grava o token no cookie `httpOnly` `gac_session`.
[`authenticate.ts`](apps/api/src/modules/auth/application/commands/authenticate.ts),
[`authController.ts`](apps/api/src/modules/auth/infra/http/authController.ts),
[`authGuard.ts`](apps/api/src/modules/auth/infra/http/authGuard.ts),
[`jwtTokenService.ts`](apps/api/src/modules/auth/infra/jwtTokenService.ts),
[`login/actions.ts`](apps/web/src/app/login/actions.ts),
[`session.ts`](apps/web/src/lib/session.ts).
Testes: [`login.e2e.ts`](apps/api/test/auth/login.e2e.ts), [`login.spec.ts`](apps/web/e2e/login.spec.ts).

**Enviar, receber e depositar.** A transferência move centavos entre duas contas `USER` em partidas dobradas; o destinatário é confirmado pelo `accountNumber`. Receber é ser o destino dessa transferência — o número da conta aparece na home. O depósito credita a conta a partir de `EXTERNAL_CASH`.
Enviar: [`transferFunds.ts`](apps/api/src/modules/ledger/application/commands/transferFunds.ts),
[`transferController.ts`](apps/api/src/modules/ledger/infra/http/transferController.ts),
[`lookupRecipient.ts`](apps/api/src/modules/ledger/application/queries/lookupRecipient.ts),
[`transferDialog.tsx`](apps/web/src/app/carteira/transferDialog.tsx),
[`transferActions.ts`](apps/web/src/app/carteira/transferActions.ts),
[`transfers.e2e.ts`](apps/api/test/ledger/transfers.e2e.ts).
Receber: [`accountNumberLine.tsx`](apps/web/src/components/molecules/accountNumberLine.tsx).
Depositar: [`depositFunds.ts`](apps/api/src/modules/ledger/application/commands/depositFunds.ts),
[`accountController.ts`](apps/api/src/modules/ledger/infra/http/accountController.ts),
[`posting.ts`](apps/api/src/modules/ledger/domain/posting.ts),
[`depositDialog.tsx`](apps/web/src/app/carteira/depositDialog.tsx),
[`carteira/actions.ts`](apps/web/src/app/carteira/actions.ts),
[`depositFunds.spec.ts`](apps/api/src/modules/ledger/application/commands/depositFunds.spec.ts).

**Saldo na transferência e depósito com saldo negativo.** Antes de transferir, `TransferFunds` confere o saldo depois do `FOR UPDATE` e lança `InsufficientFundsError` se não houver fundos. O depósito soma o valor ao saldo atual: em `post`, `balanceAfter` é `previous + amount`, inclusive quando `previous` é negativo.
[`transferFunds.ts`](apps/api/src/modules/ledger/application/commands/transferFunds.ts),
[`insufficientFundsError.ts`](apps/api/src/modules/ledger/domain/errors/insufficientFundsError.ts),
[`drizzleLedgerRepository.ts`](apps/api/src/modules/ledger/infra/persistence/drizzleLedgerRepository.ts),
[`depositFunds.spec.ts`](apps/api/src/modules/ledger/application/commands/depositFunds.spec.ts) (caso “adds the amount to a negative account balance”),
[`carteira.spec.ts`](apps/web/e2e/carteira.spec.ts).

**Devolução (refund).** Por solicitação do usuário, depois que a movimentação foi concluída, `POST /accounts/me/transactions/:id/refund` executa `RefundTransaction` e cria uma transação `REFUND` com lançamentos opostos (depósito: o depositante; transferência: o destinatário). O débito e o crédito de cada operação entram na mesma `UnitOfWork`: ou os dois lançamentos são gravados, ou a transação inteira é desfeita, o que evita um lançamento parcial. Na interface, o botão é Devolver e o lançamento aparece como **Devolução**.
[`refundTransaction.ts`](apps/api/src/modules/ledger/application/commands/refundTransaction.ts),
[`refundController.ts`](apps/api/src/modules/ledger/infra/http/refundController.ts),
[`unitOfWork.ts`](apps/api/src/shared/application/ports/unitOfWork.ts),
[`refundDialog.tsx`](apps/web/src/app/carteira/refundDialog.tsx),
[`refundActions.ts`](apps/web/src/app/carteira/refundActions.ts),
[`refunds.e2e.ts`](apps/api/test/ledger/refunds.e2e.ts).

**Reversão por inconsistência (reversal).** Em caso de inconsistência, o sistema reverte sozinho, depois da liquidação — como no [artigo da GoCardless](https://gocardless.com/en-us/guides/posts/difference-between-refund-and-reversal-transaction): refund é pedido por quem recebeu, depois de concluído (nossa Devolução); reversal é o sistema desfazendo por erro ou falha. Uma transferência para a conta de teste `99999999-9` debita o remetente, responde `201` com `status: "PENDING_SETTLEMENT"` e já aparece no extrato (com o status “Em liquidação”). O pedido de liquidação é gravado no outbox (`outbox_events`) na mesma transação da transferência. Cerca de 4 segundos depois (`SIMULATED_SETTLEMENT_DELAY_MS`), o worker do outbox roda a etapa de liquidação (`TransferSettlement`), que falha de propósito. `ReverseInconsistentTransfer` então cria, em outra `UnitOfWork`, um `REVERSAL` com `reason: "inconsistency"` e `initiatedBy: "system"`, publica `account.updated` e o valor volta para a conta. É idempotente e não tem endpoint: só o sistema o dispara. Como o pedido está no banco, o reversal acontece mesmo se a API reiniciar logo depois da transferência. No extrato o lançamento passa a **Revertida** e o reversal aparece como **Reversal**, em amarelo.
[`reverseInconsistentTransfer.ts`](apps/api/src/modules/ledger/application/commands/reverseInconsistentTransfer.ts),
[`simulatedTransferSettlement.ts`](apps/api/src/modules/ledger/infra/settlement/simulatedTransferSettlement.ts),
[`processOutboxEvents.ts`](apps/api/src/modules/ledger/application/commands/processOutboxEvents.ts),
[`outboxWorker.ts`](apps/api/src/modules/ledger/infra/outbox/outboxWorker.ts),
[`drizzleOutboxRepository.ts`](apps/api/src/modules/ledger/infra/persistence/drizzleOutboxRepository.ts),
[`simulatedFailureAccount.ts`](apps/api/src/modules/ledger/domain/simulatedFailureAccount.ts),
[`accountEventToastMessage.ts`](apps/web/src/lib/accountEventToastMessage.ts),
[`inconsistencyReversals.e2e.ts`](apps/api/test/ledger/inconsistencyReversals.e2e.ts),
[`outbox.e2e.ts`](apps/api/test/ledger/outbox.e2e.ts).

**Diferenciais.** [Docker Compose](docker-compose.yml); testes unitários (Vitest), e2e da API em `apps/api/test` e Playwright em `apps/web/e2e`; este README; observabilidade em [`healthController.ts`](apps/api/src/health/healthController.ts), [`metricsController.ts`](apps/api/src/metrics/metricsController.ts) e logs com `x-correlation-id` em [`appModule.ts`](apps/api/src/appModule.ts); outbox transacional e reversal automático por inconsistência em [`outboxWorker.ts`](apps/api/src/modules/ledger/infra/outbox/outboxWorker.ts); Server Actions em cadastro, login, depósito, transferência e devolução.

## 🔭 Implementações futuras

- **Segurança**
  - **Rate limiting.** Não há limite de requisições nas rotas de autenticação ou nas operações da carteira.
  - **Refresh token.** A sessão usa um único JWT no cookie `gac_session`; não há refresh token.
  - **Recuperação de senha.** Não há fluxo de “esqueci a senha” ou redefinição.
- **Escala**
  - **SSE em várias réplicas.** O publisher atual (`InProcessAccountEventPublisher`) fica em memória no mesmo processo. Para várias instâncias da API, os eventos precisariam ser distribuídos com `LISTEN`/`NOTIFY` do Postgres (ou Redis pub/sub). O reversal já é durável pelo outbox, mas o `account.updated` que ele publica só chega às conexões SSE do processo que o processou.
  - **Fila dedicada** (BullMQ/Redis ou similar) só se o volume crescer — hoje o processamento assíncrono da liquidação e do reversal já roda no outbox transacional no Postgres.
- **Operação**
  - **Conciliação e operação.** Comparar o ledger com o extrato de um parceiro externo para detectar inconsistências reais, ter uma tela para investigar e reprocessar eventos `DEAD` do outbox e permitir uma reversão disparada por um operador, com auditoria.
  - Limpeza de chaves de idempotência antigas (TTL) e arquivamento de eventos `PROCESSED` do outbox, já que as tabelas `idempotency_keys` e `outbox_events` só crescem.
- **Produto**
  - **Chaves Pix.** Ainda não há cadastro nem pagamento por chave Pix; no depósito, Pix entra só como metadado do método, sem gateway.

## 👨‍💻 Contribuidores
|Autor|
|--|
|[<img src="https://github.com/hallancosta.png" width="115"><br><div align="center"><sub>@HallanCosta</sub></div>](https://github.com/hallancosta)|

⭐ Se este projeto lhe foi útil, considere dar uma estrela ao repositório!
