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

const uniqueEmail = () =>
  `e2e.realtime.${Date.now()}.${randomUUID()}@example.com`;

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

const waitForRealtime = async (page: Page) => {
  await expect(page.getByTestId("account-realtime")).toHaveAttribute(
    "data-state",
    "connected",
    { timeout: 15_000 },
  );
};

const depositReais = async (page: Page, digits: string) => {
  await page.getByRole("button", { name: "Depositar" }).click();
  await expect(page.getByRole("heading", { name: "Depositar" })).toBeVisible();
  await page.getByLabel("Valor do depósito").pressSequentially(digits);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Confirmar depósito" }).click();
  await expect(
    page.getByRole("heading", { name: "Depósito concluído" }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
};

const transferReais = async (
  page: Page,
  accountNumber: string,
  digits: string,
) => {
  await page.getByRole("button", { name: "Transferir" }).click();
  await expect(page.getByRole("heading", { name: "Transferir" })).toBeVisible();
  await page.getByRole("textbox", { name: "Número da conta" }).fill(
    accountNumber,
  );
  await page.getByLabel("Valor da transferência").pressSequentially(digits);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Confirmar transferência" }).click();
  await expect(
    page.getByRole("heading", { name: "Transferência concluída" }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
};

test.describe("carteira realtime updates", () => {
  test("updates the recipient carteira without a reload after a transfer", async ({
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

    await depositReais(page, "5000");
    await expect(page.getByTestId("account-balance")).toHaveText("R$ 50,00");

    const recipientPage = await browser.newPage();
    await openCarteiraAs(recipientPage, baseURL, recipient.accessToken);
    await expect(recipientPage.getByTestId("account-balance")).toHaveText(
      "R$ 0,00",
    );
    await waitForRealtime(recipientPage);

    await transferReais(page, recipient.accountNumber, "1000");
    await expect(page.getByTestId("account-balance")).toHaveText("R$ 40,00");

    await expect(recipientPage.getByTestId("account-event-toast")).toHaveText(
      "Você recebeu R$ 10,00 de Hállan Costa",
      { timeout: 15_000 },
    );
    await expect(recipientPage.getByTestId("account-balance")).toHaveText(
      "R$ 10,00",
    );
    await expect(
      recipientPage.getByText("Transferência de Hállan Costa"),
    ).toBeVisible();

    await recipientPage.close();
  });

  test("updates the sender carteira without a reload when the recipient returns the transfer", async ({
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

    await depositReais(page, "5000");

    const recipientPage = await browser.newPage();
    await openCarteiraAs(recipientPage, baseURL, recipient.accessToken);
    await waitForRealtime(recipientPage);
    await waitForRealtime(page);

    await transferReais(page, recipient.accountNumber, "1000");
    await expect(recipientPage.getByTestId("account-balance")).toHaveText(
      "R$ 10,00",
      { timeout: 15_000 },
    );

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

    await expect(page.getByTestId("account-event-toast")).toHaveText(
      "Maria Silva devolveu R$ 10,00",
      { timeout: 15_000 },
    );
    await expect(page.getByTestId("account-balance")).toHaveText("R$ 50,00");
    await expect(page.getByText("Devolução de Maria Silva")).toBeVisible();

    await recipientPage.close();
  });
});
