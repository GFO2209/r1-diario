import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, onboard, test } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');

test('apaga questões selecionadas e depois o banco inteiro', async ({ page, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/], demo: false });
  await page.goto('./admin/importar-arquivo');
  await page.getByLabel('Arquivo .json').setInputFiles(path.join(fixtures, 'prova-teste.json'));
  await page.getByRole('button', { name: /^Publicar 7 questão\(ões\)/ }).click();
  await expect(page.getByText(/7 questão\(ões\) publicadas/)).toBeVisible();

  await page.goto('./questoes');
  await expect(page.getByText('7 questão(ões)', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Selecionar' }).click();
  const boxes = page.getByRole('checkbox');
  await expect(boxes).toHaveCount(7);
  await boxes.nth(0).click();
  await boxes.nth(1).click();
  await expect(boxes.nth(0)).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Apagar (2)' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Apagar 2 questões?')).toBeVisible();
  await sheet.getByRole('button', { name: 'Apagar', exact: true }).click();
  await expect(page.getByText('2 questões apagadas.')).toBeVisible();
  await expect(page.getByText('5 questão(ões)', { exact: true })).toBeVisible();

  // Cancelar sai do modo de seleção sem apagar nada
  await page.getByRole('button', { name: 'Selecionar' }).click();
  await page.getByRole('button', { name: /^Marcar todas da lista \(5\)/ }).click();
  await expect(page.getByText(/5 selecionada\(s\)/)).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByText('5 questão(ões)', { exact: true })).toBeVisible();

  // Apagar tudo exige digitar APAGAR
  await page.getByRole('button', { name: 'Selecionar' }).click();
  await page.getByRole('button', { name: 'Apagar tudo' }).click();
  await expect(sheet.getByText(/Todas as 5 questões serão apagadas/)).toBeVisible();
  const confirmBtn = sheet.getByRole('button', { name: 'Apagar', exact: true });
  await expect(confirmBtn).toBeDisabled();
  await sheet.getByLabel('Digite APAGAR para confirmar').fill('apagar');
  await confirmBtn.click();
  await expect(page.getByText('5 questões apagadas.')).toBeVisible();
  await expect(page.getByText('Nenhuma questão encontrada')).toBeVisible();

  // A mesma prova pode ser importada de novo, sem ser tratada como duplicata
  await page.goto('./admin/importar-arquivo');
  await page.getByLabel('Arquivo .json').setInputFiles(path.join(fixtures, 'prova-teste.json'));
  await expect(page.getByText('já existe no banco')).toHaveCount(0);
  await page.getByRole('button', { name: /^Publicar 7 questão\(ões\)/ }).click();
  await expect(page.getByText(/7 questão\(ões\) publicadas/)).toBeVisible();
});
