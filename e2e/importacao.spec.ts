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

const iaJson = () => import('node:fs').then((fs) => fs.readFileSync(path.join(fixtures, 'prova-ia-teste.json'), 'utf8'));

test('prova preparada por IA externa: instruções, JSON colado, explicação exibida e gabarito preservado', async ({ page, context, errors }) => {
  void errors;
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await onboard(page, { institutions: [/ENARE/], demo: false });

  await page.goto('./admin/importar-arquivo');
  await page.getByRole('button', { name: 'Copiar instruções para a IA' }).click();
  await expect(page.getByText(/Instruções copiadas|selecione o texto abaixo/)).toBeVisible();
  await page.getByRole('button', { name: 'Ver texto' }).click().catch(() => {});
  await expect(page.getByLabel('Instruções para a IA')).toHaveValue(/SOMENTE do gabarito oficial[\s\S]*enare \(ENARE/);

  const pasted = 'Claro! Segue o arquivo:\n```json\n' + (await iaJson()) + '\n```';
  await page.getByLabel('…ou cole aqui o JSON devolvido pela IA').fill(pasted);
  await page.getByRole('button', { name: 'Ler JSON colado' }).click();
  await expect(page.getByText('4 extraídas', { exact: false })).toBeVisible();
  await expect(page.getByText(/Parte 1 de 1 da prova/)).toBeVisible();
  await expect(page.getByText(/2 questão\(ões\) com explicação pronta/)).toBeVisible();
  await expect(page.getByText(/defende a alternativa C, mas o gabarito oficial é A/)).toBeVisible();

  // 1 e 2 prontas; 3 (falta a figura) e 4 (sem gabarito) ficam como rascunho
  await page.getByRole('button', { name: /^Publicar 2 questão\(ões\) e salvar 2 como rascunho/ }).click();
  await expect(page.getByText(/2 questão\(ões\) publicadas e 2 salvas como rascunho/)).toBeVisible();

  await page.goto('./questoes');
  await page.getByRole('link', { name: /TESTE IA 1\./ }).click();
  await page.getByRole('button', { name: 'Mostrar gabarito' }).click();
  await expect(page.getByText('IA externa · não verificada')).toBeVisible();
  await expect(page.getByText('Por que a alternativa B está correta')).toBeVisible();
  await expect(page.getByText(/contraindicado na fase aguda/)).toBeVisible();
  await expect(page.getByText(/Escrita por IA de teste/)).toBeVisible();

  // A explicação que contrariava o gabarito foi descartada: a questão 2 não mostra explicação
  await page.goto('./questoes');
  await page.getByRole('link', { name: /TESTE IA 2\./ }).click();
  await page.getByRole('button', { name: 'Mostrar gabarito' }).click();
  await expect(page.getByText(/Gabarito oficial:/)).toContainText('A');
  await expect(page.getByText('IA externa · não verificada')).toHaveCount(0);
});

test('reimportar a prova com explicações completa as questões que já existiam sem explicação', async ({ page, errors }) => {
  void errors;
  await onboard(page, { institutions: [/ENARE/], demo: false });
  const full = JSON.parse(await iaJson());
  const bare = { ...full, questoes: full.questoes.map((q: Record<string, unknown>) => ({ ...q, explicacao: null })) };

  await page.goto('./admin/importar-arquivo');
  await page.getByLabel('…ou cole aqui o JSON devolvido pela IA').fill(JSON.stringify(bare));
  await page.getByRole('button', { name: 'Ler JSON colado' }).click();
  await page.getByRole('button', { name: /^Publicar 2 questão\(ões\)/ }).click();
  await expect(page.getByText(/2 questão\(ões\) publicadas/)).toBeVisible();

  await page.goto('./admin/importar-arquivo');
  await page.getByLabel('…ou cole aqui o JSON devolvido pela IA').fill(JSON.stringify(full));
  await page.getByRole('button', { name: 'Ler JSON colado' }).click();
  await expect(page.getByText(/só a explicação será adicionada/).first()).toBeVisible();
  // A 1 (publicada) e a 3 (rascunho, anulada) ganham a explicação; a 2 e a 4 não têm explicação válida
  await page.getByRole('button', { name: /^Adicionar 2 explicação\(ões\) às questões existentes/ }).click();
  await expect(page.getByText(/2 questão\(ões\) já existentes ganharam explicação/)).toBeVisible();

  await page.goto('./questoes');
  await page.getByRole('link', { name: /TESTE IA 1\./ }).click();
  await page.getByRole('button', { name: 'Mostrar gabarito' }).click();
  await expect(page.getByText('IA externa · não verificada')).toBeVisible();
});
