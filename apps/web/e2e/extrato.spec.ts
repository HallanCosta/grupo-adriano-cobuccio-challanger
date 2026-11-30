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
const SEEDED_MOVEMENTS = 25;

const uniqueEmail = () =>
  `e2e.extrato.${Date.now()}.${randomUUID()}@example.com`;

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

  return session.accessToken;
};

const seedDeposits = async (
  request: APIRequestContext,
  accessToken: string,
  count: number,
) => {
  for (let index = 1; index <= count; index += 1) {
    const depositResponse = await request.post(`${API_URL}/accounts/me/deposits`, {
      headers: {
        authorization: `Bearer ${accessToken}`,
        "Idempotency-Key": `e2e-extrato-${index}-${randomUUID()}`,
      },
      data: { amount: index * 100, method: "Pix" },
    });
    if (!depositResponse.ok()) {
      throw new Error(
        `Failed to seed deposit ${index} (HTTP ${depositResponse.status()})`,
      );
    }
  }
};

test.describe("carteira extrato", () => {
  test("sends visitors without a session to the login page", async ({
    page,
  }) => {
    await page.goto("/carteira/extrato");
    await expect(page).toHaveURL(/\/login/);
  });

  test("opens the extrato from the home actions and shows an empty state", async ({
    page,
    request,
    baseURL,
  }) => {
    await registerAndSignIn(page, request, baseURL, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });
    await page.goto("/carteira");
    await expect(page).toHaveURL(/\/carteira$/);
    await expect(page.getByText("Mostrando as 6 mais recentes")).toBeVisible();

    await page.getByRole("link", { name: "Extrato", exact: true }).click();
    await expect(page).toHaveURL(/\/carteira\/extrato$/);
    await expect(page.getByRole("heading", { name: "Extrato" })).toBeVisible();
    await expect(
      page.getByRole("main").getByText("Nenhuma movimentação encontrada."),
    ).toBeVisible();

    await page.getByRole("link", { name: "Voltar à carteira" }).click();
    await expect(page).toHaveURL(/\/carteira$/);

    await page.getByRole("link", { name: "Ver extrato completo" }).click();
    await expect(page).toHaveURL(/\/carteira\/extrato$/);
  });

  test("shows the 6 most recent movements on the home and loads more on the extrato", async ({
    page,
    request,
    baseURL,
  }) => {
    const accessToken = await registerAndSignIn(page, request, baseURL, {
      name: "Maria Silva",
      email: uniqueEmail(),
    });
    await seedDeposits(request, accessToken, SEEDED_MOVEMENTS);

    await page.goto("/carteira");
    await expect(page).toHaveURL(/\/carteira$/);
    await expect(page.getByTestId("recent-movements").locator("li")).toHaveCount(
      6,
    );
    await expect(page.getByText("Mostrando as 6 mais recentes")).toBeVisible();
    await expect(page.getByTestId("account-balance")).toHaveText("R$ 325,00");

    await page.getByRole("link", { name: "Ver extrato completo" }).click();
    await expect(page).toHaveURL(/\/carteira\/extrato$/);
    const rows = page.getByTestId("extrato-list").locator("li");
    await expect(rows).toHaveCount(20, { timeout: 15_000 });
    await expect(page.getByText("Depósito via Pix").first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Devolver" }).first(),
    ).toBeVisible();

    await page.getByTestId("extrato-load-more").scrollIntoViewIfNeeded();
    await expect(rows).toHaveCount(SEEDED_MOVEMENTS, { timeout: 15_000 });
    await expect(page.getByTestId("extrato-end")).toHaveText(
      "Você viu todas as movimentações.",
    );
  });
});
