import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { expectSingleBalance } from "./expectSingleBalance";
import {
  formatDepositInputFromCents,
  getExternalCashBalanceCents,
} from "./systemCash";
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";

const resolveRepoRoot = (): string => {
  const candidates = [
    process.cwd(),
    path.resolve(process.cwd(), ".."),
    path.resolve(process.cwd(), "../.."),
  ];
  const found = candidates.find((dir) =>
    existsSync(path.join(dir, "docker-compose.yml")),
  );
  if (!found) {
    throw new Error(`Could not locate repo root from ${process.cwd()}`);
  }
  return found;
};

const readDotEnv = (repoRoot: string): Record<string, string> => {
  const envPath = path.join(repoRoot, ".env");
  if (!existsSync(envPath)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    values[trimmed.slice(0, separator)] = trimmed.slice(separator + 1);
  }
  return values;
};

const databaseUrl = (): string => {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = readDotEnv(resolveRepoRoot());
  if (env.DATABASE_URL) return env.DATABASE_URL;
  const user = env.POSTGRES_USER ?? "test";
  const password = env.POSTGRES_PASSWORD ?? "test123";
  const database = env.POSTGRES_DB ?? "test";
  const port = env.POSTGRES_PORT ?? "5432";
  return `postgresql://${user}:${password}@localhost:${port}/${database}`;
};

const resolveApiPackageJson = (): string => {
  const candidates = [
    path.join(resolveRepoRoot(), "apps/api/package.json"),
    path.resolve(process.cwd(), "apps/api/package.json"),
    path.resolve(process.cwd(), "../api/package.json"),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      `Could not locate apps/api/package.json from ${process.cwd()}`,
    );
  }
  return found;
};

const forceNegativeBalance = async (
  accountNumber: string,
  debitCents: number,
) => {
  if (!/^[0-9]{8}-[0-9]$/.test(accountNumber)) {
    throw new Error(`Invalid account number: ${accountNumber}`);
  }

  const requireFromApi = createRequire(resolveApiPackageJson());
  const { Client } = requireFromApi("pg") as {
    Client: new (config: { connectionString: string }) => {
      connect: () => Promise<void>;
      query: (sql: string, params?: unknown[]) => Promise<unknown>;
      end: () => Promise<void>;
    };
  };
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    await client.query("BEGIN");
    const result = (await client.query(
      `
      WITH user_account AS (
        SELECT id
        FROM accounts
        WHERE account_number = $1
      ),
      cash_account AS (
        SELECT id
        FROM accounts
        WHERE type = 'EXTERNAL_CASH' AND user_id IS NULL
      ),
      user_balance AS (
        SELECT COALESCE(
          (
            SELECT balance_after
            FROM ledger_entries
            WHERE account_id = (SELECT id FROM user_account)
            ORDER BY id DESC
            LIMIT 1
          ),
          0
        ) AS balance
      ),
      cash_balance AS (
        SELECT COALESCE(
          (
            SELECT balance_after
            FROM ledger_entries
            WHERE account_id = (SELECT id FROM cash_account)
            ORDER BY id DESC
            LIMIT 1
          ),
          0
        ) AS balance
      ),
      ins_tx AS (
        INSERT INTO transactions (public_id, type)
        VALUES ($2, 'TRANSFER')
        RETURNING id
      ),
      ins_user AS (
        INSERT INTO ledger_entries (
          public_id,
          transaction_id,
          account_id,
          amount,
          balance_after
        )
        SELECT $3, ins_tx.id, user_account.id, (0 - $5::bigint), user_balance.balance - $5::bigint
        FROM ins_tx, user_account, user_balance
        RETURNING id
      ),
      ins_cash AS (
        INSERT INTO ledger_entries (
          public_id,
          transaction_id,
          account_id,
          amount,
          balance_after
        )
        SELECT $4, ins_tx.id, cash_account.id, $5::bigint, cash_balance.balance + $5::bigint
        FROM ins_tx, cash_account, cash_balance
        RETURNING id
      )
      SELECT
        (SELECT id FROM user_account) AS user_account_id,
        (SELECT id FROM cash_account) AS cash_account_id,
        (SELECT id FROM ins_user) AS user_entry_id,
        (SELECT id FROM ins_cash) AS cash_entry_id
      `,
      [
        accountNumber,
        randomUUID(),
        randomUUID(),
        randomUUID(),
        debitCents,
      ],
    )) as { rows: Array<Record<string, unknown>> };
    const row = result.rows[0];
    if (
      !row?.user_account_id ||
      !row?.cash_account_id ||
      !row?.user_entry_id ||
      !row?.cash_entry_id
    ) {
      throw new Error("Could not post a negative balance fixture");
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
};

const API_URL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:3001";
const SESSION_COOKIE = "gac_session";
const PASSWORD = "s3nha-forte";
const uniqueEmail = () =>
  `e2e.carteira.${Date.now()}.${randomUUID()}@example.com`;

const registerAndSignIn = async (
  page: Page,
  request: APIRequestContext,
  baseURL: string | undefined,
  user: { name: string; email: string },
) => {
  const registerResponse = await request.post(`${API_URL}/auth/register`, {
    data: { ...user, password: PASSWORD },
  });
  expect(registerResponse.status()).toBe(201);

  const loginResponse = await request.post(`${API_URL}/auth/login`, {
    data: { email: user.email, password: PASSWORD },
  });
  expect(loginResponse.ok()).toBeTruthy();
  const session = (await loginResponse.json()) as { accessToken: string };

  await page.context().addCookies([
    {
      name: SESSION_COOKIE,
      value: session.accessToken,
      url: baseURL ?? "http://localhost:3000",
      httpOnly: true,
    },
  ]);

  await page.goto("/carteira");
  await expect(page).toHaveURL(/\/carteira$/);
};

const openDeposit = async (page: Page) => {
  await page.getByRole("button", { name: "Depositar" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Depositar" }),
  ).toBeVisible();
};

const fillDepositAmount = async (page: Page, digits: string) => {
  await page.getByLabel("Valor do depósito").pressSequentially(digits);
};

const registerRecipient = async (
  request: APIRequestContext,
  user: { name: string; email: string },
) => {
  const session = await registerRecipientSession(request, user);
  return session.accountNumber;
};

const registerRecipientSession = async (
  request: APIRequestContext,
  user: { name: string; email: string },
) => {
  const registerResponse = await request.post(`${API_URL}/auth/register`, {
    data: { ...user, password: PASSWORD },
  });
  expect(registerResponse.status()).toBe(201);
  const loginResponse = await request.post(`${API_URL}/auth/login`, {
    data: { email: user.email, password: PASSWORD },
  });
  expect(loginResponse.ok()).toBeTruthy();
  const session = (await loginResponse.json()) as { accessToken: string };
  const accountResponse = await request.get(`${API_URL}/accounts/me`, {
    headers: { authorization: `Bearer ${session.accessToken}` },
  });
  expect(accountResponse.ok()).toBeTruthy();
  const account = (await accountResponse.json()) as { accountNumber: string };
  return {
    accountNumber: account.accountNumber,
    accessToken: session.accessToken,
  };
};

const sessionTokenFrom = async (page: Page) => {
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === SESSION_COOKIE);
  expect(session?.value).toBeTruthy();
  return session!.value;
};

const openCarteiraAs = async (
  page: Page,
  baseURL: string | undefined,
  accessToken: string,
) => {
  await page.context().addCookies([
    {
      name: SESSION_COOKIE,
      value: accessToken,
      url: baseURL ?? "http://localhost:3000",
      httpOnly: true,
    },
  ]);
  await page.goto("/carteira");
  await expect(page).toHaveURL(/\/carteira$/);
};

const openTransfer = async (page: Page) => {
  await page.getByRole("button", { name: "Transferir" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Transferir" })).toBeVisible();
};


test.describe("account home (/carteira)", () => {
  test("shows a zero balance and empty movements after registration", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    await expect(page.getByRole("heading", { name: "Olá, Maria" })).toBeVisible();
    await expect(
      page.getByText("Veja seu saldo e suas últimas movimentações."),
    ).toBeVisible();
    const accountNumber = page.getByTestId("account-number");
    await expect(accountNumber).toHaveText(/^[0-9]{8}-[0-9]$/);
    const accountNumberValue = (await accountNumber.innerText()).trim();
    await expect(page.getByText(`Conta ${accountNumberValue}`)).toBeVisible();

    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Copiar número da conta" }).click();
    await expect(page.getByRole("status")).toHaveText("Copiado");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      accountNumberValue,
    );

    await expect(page.getByTestId("account-balance")).toHaveText("R$ 0,00");
    await expect(page.getByText("Nenhuma movimentação encontrada.")).toBeVisible();
    await expect(page.locator("header")).toHaveCount(0);
    await expect(page.getByRole("banner")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Principal" })).toHaveCount(
      0,
    );
    await expect(page.getByRole("link", { name: "Início" })).toHaveCount(0);
    const accountMenu = page.getByRole("button", { name: "Menu da conta" });
    await expect(accountMenu).toBeVisible();
    await expect(page.getByRole("button", { name: "Sair" })).toHaveCount(0);
    await accountMenu.click();
    await expect(accountMenu).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Sair" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(accountMenu).toBeFocused();
    await expect(page.getByRole("button", { name: "Transferir" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Depositar" })).toBeEnabled();
    await expect(page.getByRole("link", { name: "Extrato", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Receber" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Enviar" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Ver extrato completo" })).toBeVisible();
    await expect(page.getByText("Mostrando as 6 mais recentes")).toBeVisible();
    await expect(page.getByText("Modo demonstração")).toHaveCount(0);
  });

  test("hides and shows the balance", async ({ page, request, baseURL }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    const balance = page.getByTestId("account-balance");
    await expect(balance).toHaveText("R$ 0,00");

    await page.getByRole("button", { name: "Ocultar saldo" }).click();
    await expect(balance).toHaveText("••••••");

    await page.getByRole("button", { name: "Mostrar saldo" }).click();
    await expect(balance).toHaveText("R$ 0,00");
  });

  test("rejects a zero deposit and accepts a valid one", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    await openDeposit(page);
    await expect(page.getByRole("radio", { name: "Pix" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Boleto" })).toBeVisible();
    await expect(
      page.getByRole("radio", { name: "Cartão de débito" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Informe um valor maior que zero." }),
    ).toBeVisible();

    await fillDepositAmount(page, "1000");
    await expect(page.getByLabel("Valor do depósito")).toHaveValue("10,00");
    await page.getByRole("radio", { name: "Pix" }).click();
    await page.getByRole("button", { name: "Continuar" }).click();

    await expect(
      page.getByRole("heading", { name: "Confirmar depósito" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Confirmar depósito" }).click();

    await expect(
      page.getByRole("heading", { name: "Depósito concluído" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("dialog").getByText("R$ 10,00").first()).toBeVisible();
    const receipt = page.getByTestId("deposit-receipt-id");
    await expect(receipt).toHaveText(/^txn_/);
    const receiptMetrics = await receipt.evaluate((element) => {
      const style = window.getComputedStyle(element);
      const lineHeight = Number.parseFloat(style.lineHeight);
      const height = element.getBoundingClientRect().height;
      return { height, lineHeight, scrollWidth: element.scrollWidth };
    });
    expect(receiptMetrics.lineHeight).toBeGreaterThan(0);
    expect(receiptMetrics.height).toBeLessThanOrEqual(receiptMetrics.lineHeight * 1.5);

    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectSingleBalance(page, "R$ 10,00");
    await expect(page.getByText("Depósito via Pix")).toBeVisible();
    await expect(page.getByText("+ R$ 10,00")).toBeVisible();
  });

  test("does not double a deposit when confirm is submitted twice", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    await openDeposit(page);
    await fillDepositAmount(page, "2500");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(
      page.getByRole("heading", { name: "Confirmar depósito" }),
    ).toBeVisible();

    const confirm = page.getByRole("button", { name: "Confirmar depósito" });
    // Two clicks in the same turn, before React can set `pending` and
    // disable the button. Two Playwright clicks in parallel are racy: the
    // second often fails when the label becomes "Confirmando…".
    await confirm.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });

    await expect(
      page.getByRole("heading", { name: "Depósito concluído" }),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectSingleBalance(page, "R$ 25,00");
    await expect(page.getByText("Depósito via Pix")).toHaveCount(1);
  });

  test("shows a Portuguese error when the system cannot cover the deposit", {
    tag: "@external-cash-isolation",
  }, async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    // Deposit one cent more than the *current* EXTERNAL_CASH balance, not the
    // opening reserve plus one: another test may have credited cash first
    // (forceNegativeBalance), and a hardcoded 3.000.000,01 would then succeed
    // and drain the pool for the rest of the suite.
    const amountCents = (await getExternalCashBalanceCents()) + 1;
    await openDeposit(page);
    await fillDepositAmount(page, String(amountCents));
    await expect(page.getByLabel("Valor do depósito")).toHaveValue(
      formatDepositInputFromCents(amountCents),
    );
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Confirmar depósito" }).click();

    await expect(
      page.getByRole("alert").filter({
        hasText: "Não há fundos suficientes para este depósito",
      }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Confirmar depósito" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Fechar janela" }).click();
    await expect(page.getByTestId("account-balance")).toHaveText("R$ 0,00");
    await expect(page.getByText("Nenhuma movimentação encontrada.")).toBeVisible();
  });

  test("looks up a recipient and completes a transfer", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Hállan Costa",
      email: uniqueEmail(),
    });
    const recipientNumber = await registerRecipient(request, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    await openDeposit(page);
    await fillDepositAmount(page, "5000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Confirmar depósito" }).click();
    await expect(
      page.getByRole("heading", { name: "Depósito concluído" }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await expectSingleBalance(page, "R$ 50,00");

    await openTransfer(page);
    await page.getByRole("textbox", { name: "Número da conta" }).fill("10000000-0");
    await page.getByLabel("Valor da transferência").pressSequentially("1000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(
      page.getByRole("alert").filter({
        hasText: "Informe um número de conta válido",
      }),
    ).toBeVisible();

    await page.getByRole("textbox", { name: "Número da conta" }).fill(
      (await page.getByTestId("account-number").textContent()) ?? "",
    );
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(
      page.getByRole("alert").filter({
        hasText: "Não é possível transferir para a própria conta",
      }),
    ).toBeVisible();

    await page.getByRole("textbox", { name: "Número da conta" }).fill(recipientNumber);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(
      page.getByRole("heading", { name: "Confirmar transferência" }),
    ).toBeVisible();
    await expect(page.getByText("Maria Silva")).toBeVisible();
    await expect(page.getByText(recipientNumber)).toBeVisible();
    await page.getByRole("button", { name: "Confirmar transferência" }).click();

    await expect(
      page.getByRole("heading", { name: "Transferência concluída" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("transfer-receipt-id")).toBeVisible();
    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await expectSingleBalance(page, "R$ 40,00");
    await expect(page.getByText("Transferência para Maria Silva")).toBeVisible();
  });

  test("masks the account number as NNNNNNNN-D", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Hállan Costa",
      email: uniqueEmail(),
    });

    await openTransfer(page);
    const accountField = page.getByRole("textbox", { name: "Número da conta" });
    await expect(accountField).toHaveAttribute("maxlength", "10");

    await accountField.pressSequentially("1234abc5678");
    await expect(accountField).toHaveValue("12345678");
    await accountField.pressSequentially("90");
    await expect(accountField).toHaveValue("12345678-9");
    await accountField.press("Backspace");
    await expect(accountField).toHaveValue("12345678");
  });

  test("reverses a transfer to 99999999-9 as a system Reversal", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Hállan Costa",
      email: uniqueEmail(),
    });

    await openDeposit(page);
    await fillDepositAmount(page, "5000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Confirmar depósito" }).click();
    await expect(
      page.getByRole("heading", { name: "Depósito concluído" }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Fechar", exact: true }).click();

    await openTransfer(page);
    await page
      .getByRole("textbox", { name: "Número da conta" })
      .pressSequentially("999999999");
    await page.getByLabel("Valor da transferência").pressSequentially("1000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText("Conta de teste (falha simulada)")).toBeVisible();
    await page.getByRole("button", { name: "Confirmar transferência" }).click();

    await expect(
      page.getByRole("heading", { name: "Transferência enviada" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("transfer-receipt-id")).toBeVisible();
    await page.getByRole("button", { name: "Fechar", exact: true }).click();

    await expectSingleBalance(page, "R$ 40,00");
    await expect(
      page.getByText("Transferência para Conta de teste (falha simulada)"),
    ).toBeVisible();
    await expect(page.getByText("Em liquidação")).toBeVisible();

    await expectSingleBalance(page, "R$ 50,00");
    await expect(
      page.getByText("Reversal da transferência para Conta de teste (falha simulada)"),
    ).toBeVisible();
    await expect(page.getByText("Reversal", { exact: true })).toBeVisible();
    await expect(page.getByText("Revertida", { exact: true })).toBeVisible();
    await expect(page.getByTestId("account-event-toast")).toHaveText(
      "Transferência revertida por inconsistência (falha simulada). O valor voltou para sua conta.",
    );
    await expect(page.getByRole("button", { name: "Devolver" })).toHaveCount(1);
  });

  test("blocks a transfer larger than the current balance", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Hállan Costa",
      email: uniqueEmail(),
    });
    const recipientNumber = await registerRecipient(request, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    await openTransfer(page);
    await page.getByRole("textbox", { name: "Número da conta" }).fill(recipientNumber);
    await page.getByLabel("Valor da transferência").pressSequentially("100");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByLabel("Valor da transferência")).toBeVisible();
    await expect(page.getByText("Saldo insuficiente.")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Transferir" }),
    ).toBeVisible();
  });

  test("keeps Transferir enabled on a negative balance and asks for a deposit first", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Hállan Costa",
      email: uniqueEmail(),
    });

    const accountNumber = (
      await page.getByTestId("account-number").innerText()
    ).trim();
    await forceNegativeBalance(accountNumber, 100);
    await page.reload();

    await expect(page.getByTestId("account-balance")).toHaveText("-R$ 1,00");
    await expect(page.getByRole("button", { name: "Transferir" })).toBeEnabled();
    await expect(
      page.getByText(
        "Seu saldo está negativo. Para transferir, deposite até o saldo ficar positivo novamente. Um depósito será somado ao saldo atual.",
      ),
    ).toBeVisible();

    await openTransfer(page);
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText(
        "Seu saldo está negativo. Faça um depósito para deixá-lo positivo antes de transferir.",
      ),
    ).toBeVisible();
    await expect(
      dialog.getByRole("textbox", { name: "Número da conta" }),
    ).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Continuar" })).toHaveCount(
      0,
    );

    await dialog.getByRole("button", { name: "Depositar" }).click();
    await expect(
      page.getByRole("heading", { name: "Depositar" }),
    ).toBeVisible();
    await expect(page.getByLabel("Valor do depósito")).toBeVisible();
    await expect(
      page.getByText("Seu saldo está negativo. Faça um depósito para deixá-lo positivo antes de transferir."),
    ).toHaveCount(0);
  });

  test("devolves a deposit from the movements list", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Hállan Costa",
      email: uniqueEmail(),
    });

    await openDeposit(page);
    await fillDepositAmount(page, "5000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Confirmar depósito" }).click();
    await expect(
      page.getByRole("heading", { name: "Depósito concluído" }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await expectSingleBalance(page, "R$ 50,00");
    await expect(page.getByText("Depósito via Pix")).toBeVisible();

    await page.getByRole("button", { name: "Devolver" }).click();
    await expect(
      page.getByRole("heading", { name: "Confirmar devolução" }),
    ).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Devolver" }).click();
    await expect(
      page.getByRole("heading", { name: "Devolução concluída" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("refund-receipt-id")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Fechar" }).filter({ hasText: "Fechar" }).click();

    await expectSingleBalance(page, "R$ 0,00");
    await expect(page.getByText("Devolução de depósito via Pix")).toBeVisible();
    await expect(page.getByText("Devolvido", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Devolver" })).toHaveCount(0);
  });

  test("devolves a transfer from the recipient carteira and shows it to the sender", async ({
    page,
    request,
    baseURL,
    browser,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Hállan Costa",
      email: uniqueEmail(),
    });
    const recipient = await registerRecipientSession(request, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    await openDeposit(page);
    await fillDepositAmount(page, "5000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Confirmar depósito" }).click();
    await expect(
      page.getByRole("heading", { name: "Depósito concluído" }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Fechar", exact: true }).click();

    await openTransfer(page);
    await page.getByRole("textbox", { name: "Número da conta" }).fill(
      recipient.accountNumber,
    );
    await page.getByLabel("Valor da transferência").pressSequentially("1000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Confirmar transferência" }).click();
    await expect(
      page.getByRole("heading", { name: "Transferência concluída" }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(page.getByText("Transferência para Maria Silva")).toBeVisible();

    const senderTransferRow = page
      .locator("li")
      .filter({ hasText: "Transferência para Maria Silva" });
    await expect(
      senderTransferRow.getByRole("button", { name: "Devolver" }),
    ).toHaveCount(0);

    const recipientPage = await browser.newPage();
    await openCarteiraAs(recipientPage, baseURL, recipient.accessToken);
    await expect(
      recipientPage.getByText("Transferência de Hállan Costa"),
    ).toBeVisible();

    const recipientTransferRow = recipientPage
      .locator("li")
      .filter({ hasText: "Transferência de Hállan Costa" });
    await recipientTransferRow.getByRole("button", { name: "Devolver" }).click();
    await expect(
      recipientPage.getByRole("heading", { name: "Confirmar devolução" }),
    ).toBeVisible();
    await recipientPage
      .getByRole("dialog")
      .getByRole("button", { name: "Devolver" })
      .click();
    await expect(
      recipientPage.getByRole("heading", { name: "Devolução concluída" }),
    ).toBeVisible({ timeout: 15_000 });
    await recipientPage
      .getByRole("dialog")
      .getByRole("button", { name: "Fechar" })
      .filter({ hasText: "Fechar" })
      .click();

    await expectSingleBalance(recipientPage, "R$ 0,00");
    await expect(
      recipientPage.getByText("Devolução para Hállan Costa"),
    ).toBeVisible();
    await expect(recipientTransferRow.getByText("Devolvido")).toBeVisible();
    await expect(
      recipientPage.getByRole("button", { name: "Devolver" }),
    ).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("account-balance")).toHaveText("R$ 50,00");
    await expect(page.getByText("Devolução de Maria Silva")).toBeVisible();
    await expect(senderTransferRow.getByText("Devolvido")).toBeVisible();
    await expect(
      senderTransferRow.getByRole("button", { name: "Devolver" }),
    ).toHaveCount(0);
    await recipientPage.close();
  });

  test("shows a Portuguese error when the movement was already refunded", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Hállan Costa",
      email: uniqueEmail(),
    });

    await openDeposit(page);
    await fillDepositAmount(page, "5000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Confirmar depósito" }).click();
    await expect(
      page.getByRole("heading", { name: "Depósito concluído" }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Fechar", exact: true }).click();

    const token = await sessionTokenFrom(page);
    const accountResponse = await request.get(`${API_URL}/accounts/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(accountResponse.ok()).toBeTruthy();
    const account = (await accountResponse.json()) as {
      transactions: { id: string; type: string }[];
    };
    const deposit = account.transactions.find((item) => item.type === "DEPOSIT");
    expect(deposit).toBeTruthy();

    await page.getByRole("button", { name: "Devolver" }).click();
    await expect(
      page.getByRole("heading", { name: "Confirmar devolução" }),
    ).toBeVisible();

    const already = await request.post(
      `${API_URL}/accounts/me/transactions/${deposit!.id}/refund`,
      { headers: { authorization: `Bearer ${token}`, "Idempotency-Key": "rev-pre" } },
    );
    expect(already.status()).toBe(201);

    await page.getByRole("dialog").getByRole("button", { name: "Devolver" }).click();
    await expect(
      page.getByRole("alert").filter({
        hasText: "Esta movimentação já foi devolvida.",
      }),
    ).toBeVisible({ timeout: 15_000 });
  });
});
