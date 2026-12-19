import { expect, test as base, type Page } from '@playwright/test';

/** Falha o teste se a página registrar erro de console ou exceção não tratada. */
export const test = base.extend<{ errors: string[] }>({
  errors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await use(errors);
    expect(errors, 'erros no console').toEqual([]);
  },
});
export { expect };

/** Caminho base do app ("/" ou "/r1-diario/"). */
export const BASE = process.env.E2E_BASE ?? '/';

export interface OnboardOptions {
  institutions: RegExp[];
  daily?: string;
  demo?: boolean;
}

/** Percorre o onboarding pela interface, como um usuário faria. */
export async function onboard(page: Page, { institutions, daily = '10', demo = false }: OnboardOptions) {
  await page.goto('./');
  await page.waitForURL('**/bem-vindo');
  await page.getByRole('button', { name: 'Começar' }).click();
  for (const name of institutions) await page.getByRole('button', { name }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: daily, exact: true }).click();
  await page.getByRole('button', { name: 'Continuar' }).click(); // áreas
  await page.getByRole('button', { name: 'Continuar' }).click(); // preferências
  await page.getByRole('button', { name: 'Continuar' }).click(); // final
  if (demo) await page.getByRole('switch').click();
  await page.getByRole('button', { name: 'Ir para o início' }).click();
  await page.waitForURL((u) => u.pathname === BASE);
}

/** Lê o valor de um <Stat label="…">. */
export async function stat(page: Page, label: string): Promise<string> {
  const value = page.getByText(label, { exact: true }).first().locator('xpath=following-sibling::div[1]');
  return (await value.innerText()).trim();
}
