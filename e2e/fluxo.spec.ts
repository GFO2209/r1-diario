import { expect, onboard, stat, test } from './helpers';

test('configuração → simulado do dia → correção → desempenho', async ({ page, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/, /USP-SP/], daily: '10', demo: true });

  await expect(page.getByText('10 questões')).toBeVisible();
  await page.getByRole('button', { name: /Iniciar simulado/ }).click();
  await expect(page.getByText('01/10')).toBeVisible();

  // Responde 8 questões e deixa 2 em branco.
  for (let i = 0; i < 10; i++) {
    if (i !== 3 && i !== 7) await page.getByRole('radio').nth(i % 4).click();
    // Durante o simulado não há indicação de certo/errado.
    await expect(page.getByText(/Gabarito oficial|Você errou|Você acertou/)).toHaveCount(0);
    if (i < 9) await page.getByRole('button', { name: /^Próxima/ }).click();
  }
  await expect(page.getByText('10/10')).toBeVisible();

  // Volta e altera uma resposta.
  await page.getByRole('button', { name: 'Ver todas as questões' }).click();
  await page.getByRole('button', { name: /^Questão 1,/ }).click();
  await expect(page.getByText('01/10')).toBeVisible();
  await page.getByRole('radio').nth(2).click();
  await expect(page.getByRole('radio').nth(2)).toBeChecked();

  // Finalizar pede confirmação e avisa sobre as em branco.
  await page.getByRole('button', { name: 'Finalizar simulado' }).first().click();
  await expect(page.getByText('2 questão(ões) sem resposta serão contadas', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Finalizar', exact: true }).click();
  await page.waitForURL('**/resultado');

  const correct = Number(await stat(page, 'Acertos'));
  const wrong = Number(await stat(page, 'Erros'));
  const blank = Number(await stat(page, 'Em branco'));
  expect(blank).toBe(2);
  expect(correct + wrong + blank).toBe(10);
  await expect(page.getByText(`${Math.round((correct / 10) * 100)}%`).first()).toBeVisible();

  // Revisão individual de uma questão errada ou em branco.
  if (wrong + blank > 0) {
    await page.getByRole('button', { name: 'Revisar meus erros' }).click();
    await page.waitForURL('**/revisao/**');
    await expect(page.getByText('Gabarito oficial').first()).toBeVisible();
  }

  // Desempenho reflete o simulado.
  await page.goto('./desempenho');
  expect(await stat(page, 'Questões resolvidas')).toBe('8');
  expect(await stat(page, 'Simulados feitos')).toBe('1');
  await expect(page.getByText(`${correct} de 8`)).toBeVisible();

  // Home mostra o simulado de hoje como concluído.
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Ver resultado' })).toBeVisible();
});

test('progresso é salvo automaticamente e sobrevive a recarregar a página', async ({ page, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/], daily: '20', demo: true });
  await page.getByRole('button', { name: /Iniciar simulado/ }).click();
  await expect(page.getByText(/^01\/\d\d$/)).toBeVisible();
  const total = (await page.getByText(/^01\/\d\d$/).innerText()).split('/')[1];

  await page.getByRole('radio').first().click();
  await page.getByRole('button', { name: /^Próxima/ }).click();
  await page.getByRole('radio').nth(1).click();
  await page.waitForTimeout(300);
  await page.reload();

  await expect(page.getByText(`02/${total}`)).toBeVisible();
  await expect(page.getByRole('radio').nth(1)).toBeChecked();
  await page.getByRole('button', { name: 'Questão anterior' }).click();
  await expect(page.getByRole('radio').first()).toBeChecked();

  await page.getByRole('button', { name: 'Sair e salvar' }).click();
  await expect(page.getByText(`2 de ${Number(total)} respondidas`)).toBeVisible();
});

test('banco vazio: avisa claramente e nunca gera simulado vazio', async ({ page, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/], demo: false });
  await expect(page.getByText('Sem simulado hoje')).toBeVisible();
  await expect(page.getByRole('button', { name: /Iniciar simulado/ })).toHaveCount(0);

  await page.goto('./simulados/novo');
  await expect(page.getByText('Nenhuma questão atende a esses filtros', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Gerar simulado com/ })).toBeDisabled();
});

test('tema escuro é aplicado e persiste', async ({ page, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/], demo: true });
  await page.goto('./perfil');
  await page.getByRole('tab', { name: 'Escuro' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});
