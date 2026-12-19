import { expect, onboard, test } from './helpers';

test('funciona offline depois do primeiro acesso (service worker + IndexedDB)', async ({ page, context, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/], daily: '10', demo: true });
  await expect(page.getByText('10 questões')).toBeVisible();

  // Espera o service worker terminar de pré-carregar o app.
  const state = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const sw = reg.active!;
    if (sw.state !== 'activated') await new Promise<void>((r) => sw.addEventListener('statechange', () => sw.state === 'activated' && r()));
    return sw.state;
  });
  expect(state).toBe('activated');

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/^Offline — suas respostas ficam salvas/)).toBeVisible();
  await page.getByRole('button', { name: /Iniciar simulado/ }).click();
  await expect(page.getByText('01/10')).toBeVisible();
  await page.getByRole('radio').first().click();
  await page.getByRole('button', { name: 'Sair e salvar' }).click();
  await expect(page.getByText('1 de 10 respondidas')).toBeVisible();

  // Navegação para outra rota também funciona sem rede.
  await page.goto('./desempenho');
  await expect(page.getByRole('heading', { name: 'Meu desempenho' })).toBeVisible();
  await expect(page.getByText('Ainda não há dados')).toBeVisible();
  await context.setOffline(false);
});
