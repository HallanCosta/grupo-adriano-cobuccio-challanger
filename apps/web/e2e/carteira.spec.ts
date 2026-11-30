import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { randomUUID } from "node:crypto";

const API_URL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:3001";
const SESSION_COOKIE = "gac_session";
const PASSWORD = "s3nha-forte";
const SYSTEM_OPENING_CENTS_PLUS_ONE = 300_000_001;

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
    await expect(page.getByRole("button", { name: "Transferir" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Depositar" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Extrato" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Receber" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Enviar" })).toHaveCount(0);
    await expect(page.getByText("Ver extrato completo")).toBeVisible();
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
    await expect(page.getByTestId("account-balance")).toHaveText("R$ 10,00");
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
    await Promise.all([
      confirm.click({ noWaitAfter: true }),
      confirm.click({ noWaitAfter: true }),
    ]);

    await expect(
      page.getByRole("heading", { name: "Depósito concluído" }),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(page.getByTestId("account-balance")).toHaveText("R$ 25,00");
    await expect(page.getByText("Depósito via Pix")).toHaveCount(1);
  });

  test("shows a Portuguese error when the system cannot cover the deposit", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });

    await openDeposit(page);
    await fillDepositAmount(page, String(SYSTEM_OPENING_CENTS_PLUS_ONE));
    await expect(page.getByLabel("Valor do depósito")).toHaveValue(
      "3.000.000,01",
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
});
