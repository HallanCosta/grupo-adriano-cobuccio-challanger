import { expect, type Page } from "@playwright/test";

/** Waits until exactly one `account-balance` node shows `text`. */
export const expectSingleBalance = async (page: Page, text: string) => {
  await expect
    .poll(async () => page.getByTestId("account-balance").allTextContents(), {
      timeout: 15_000,
    })
    .toEqual([text]);
};
