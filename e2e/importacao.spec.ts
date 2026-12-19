import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, onboard, test } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');

test('importa PDF + gabarito, revisa, publica e usa no simulado', async ({ page, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/], demo: false });
  await expect(page.getByText('Sem simulado hoje')).toBeVisible();

  await page.goto('./admin/importar-pdf');
  await page.getByLabel('Instituição ou processo seletivo').selectOption('enare');
  await page.getByLabel('Banca organizadora').selectOption({ index: 3 });
  await page.getByRole('textbox', { name: /^Processo seletivo/ }).fill('Prova de teste do importador');
  await page.getByLabel('Ano da prova', { exact: true }).fill('2024');
  await page.getByRole('checkbox').check();
  await page.getByLabel('Caderno de questões (PDF)').setInputFiles(path.join(fixtures, 'prova-teste.pdf'));
  await page.getByLabel('Gabarito oficial (PDF, opcional)').setInputFiles(path.join(fixtures, 'gabarito-teste.pdf'));
  await page.getByRole('button', { name: 'Extrair questões' }).click();

  await expect(page.getByText(/7 questão\(ões\) identificadas/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/gabarito: 7 respostas lidas/)).toBeVisible();
  await expect(page.getByText('1 imagem(ns)')).toBeVisible();

  await page.getByRole('button', { name: 'Publicar 7 questão(ões)' }).click();
  await expect(page.getByText('7 questão(ões) publicadas.')).toBeVisible();

  // Banco: 7 questões; a questão com imagem mostra a figura extraída.
  await page.goto('./questoes');
  await expect(page.getByText('7 questão(ões)', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: /Observe a figura/ }).click();
  await expect(page.getByRole('img', { name: /Imagem da questão|Figura/ }).first()).toBeVisible();
  await expect(page.getByText('Anulada', { exact: false }).first()).toBeVisible();

  // Simulado do dia agora existe: 6 questões (a anulada fica de fora).
  await page.goto('./');
  await page.getByRole('button', { name: /Iniciar simulado/ }).click();
  await expect(page.getByText('01/06')).toBeVisible();
});

test('JSON gerado pela linha de comando importa, e reimportar a mesma prova detecta duplicatas', async ({ page, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/], demo: false });

  await page.goto('./admin/importar-arquivo');
  await page.getByLabel('Arquivo .json').setInputFiles(path.join(fixtures, 'prova-teste.json'));
  await expect(page.getByText('7 extraídas', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: /^Publicar 7 questão\(ões\)/ }).click();
  await expect(page.getByText(/7 questão\(ões\) publicadas/)).toBeVisible();

  // Sem confirmação de fonte oficial, a origem fica como "não confirmada" — nunca "oficial".
  await page.goto('./questoes');
  await page.getByRole('link', { name: /Homem de 60 anos/ }).click();
  await expect(page.getByText(/origem não confirmada/i).first()).toBeVisible();

  // A mesma prova em PDF: todas as questões aparecem como já existentes e nada é publicado.
  await page.goto('./admin/importar-pdf');
  await page.getByLabel('Instituição ou processo seletivo').selectOption('enare');
  await page.getByRole('textbox', { name: /^Processo seletivo/ }).fill('Prova de teste (reenvio)');
  await page.getByLabel('Ano da prova', { exact: true }).fill('2024');
  await page.getByLabel('Caderno de questões (PDF)').setInputFiles(path.join(fixtures, 'prova-teste.pdf'));
  await page.getByLabel('Gabarito oficial (PDF, opcional)').setInputFiles(path.join(fixtures, 'gabarito-teste.pdf'));
  await page.getByRole('button', { name: 'Extrair questões' }).click();
  await expect(page.getByText(/7 questão\(ões\) identificadas/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('já existe no banco')).toHaveCount(7);
  await expect(page.getByRole('button', { name: /^Publicar/ })).toBeDisabled();
});
