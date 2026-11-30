# Web (`apps/web`)

Frontend Next.js (App Router) da carteira financeira. A documentação de como rodar o monorepo está no [README da raiz](../../README.md).

## Estrutura de componentes (Atomic Design)

Os componentes compartilhados ficam em `src/components` e seguem Atomic Design. As páginas continuam sendo as rotas do App Router em `src/app/`.

```
src/components/
  atoms/       # menores peças, sem composição: button, decorativeBackground (ícones vêm do lucide-react)
  molecules/   # átomos combinados: input, checkbox, topbarBrand, topbarFrame, authCardHeader, quickActionButton, accountNumberLine, accountUserMenu, deposit fields, transferAccountField
  organisms/   # blocos maiores: publicTopbar, accountBalanceCard, recentMovements
  templates/   # molduras de página que recebem o conteúdo por `children`: authShell, accountShell
src/app/       # páginas (rotas) e componentes específicos de cada rota (ex.: `login/loginForm.tsx`, `carteira/depositDialog.tsx`, `carteira/transferDialog.tsx`, `carteira/reversalDialog.tsx`)
```

Regras de importação (uma camada nunca importa uma acima dela):

- `atoms` importam só outros átomos, React/Next e `@/lib`.
- `molecules` importam átomos (e outras molecules, se preciso).
- `organisms` importam átomos e molecules.
- `templates` importam átomos, molecules e organisms, e nunca `app/`.
- As páginas compõem um template com molecules/organisms e importam UI compartilhada com `@/*`. Arquivos ao lado da rota podem usar import relativo da mesma pasta (`./loginForm`).

Nomes de arquivos e pastas em lowerCamelCase, sem arquivos `index.ts` de barril.

## Testes e2e

Com o stack do Compose no ar (`pnpm compose:up` na raiz), na primeira vez instale o Chromium e depois rode:

```sh
pnpm --filter web exec playwright install chromium
pnpm test:e2e:web
```

A URL base padrão é `http://localhost:3000`. Para apontar para outro host:

```sh
PLAYWRIGHT_BASE_URL=http://localhost:3000 pnpm test:e2e:web
```

Os testes cobrem o cadastro (`/cadastro`), o login (`/login`) e a home da carteira (`/carteira`: saldo, número da conta com cópia, menu da conta com Sair, Transferir (envio interno com confirmação do destinatário), Devolver (confirmação por Server Action de um depósito ou de uma transferência recebida), Extrato desabilitado, ocultar/mostrar, depósito com Server Action (Pix ou Boleto) e chave de idempotência).
A URL da API usada para criar usuários de teste pode ser trocada com
`PLAYWRIGHT_API_URL` (padrão `http://localhost:3001`).
