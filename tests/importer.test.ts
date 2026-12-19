import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { DuplicateIndex } from '../src/importer/dedupe';
import type { Line } from '../src/importer/layout';
import { parseAnswerKey } from '../src/importer/parseAnswerKey';
import { extractPdf, parseExtracted } from '../src/importer/pdfExtract';
import { parseQuestions, splitInlineOptions } from '../src/importer/parseQuestions';
import { suggestTopics } from '../src/importer/topicSuggest';

const toLines = (text: string): Line[] =>
  text.split('\n').map((t, i) => ({ text: t, page: 1, column: 0, top: i * 10, x: 0, order: i, fontSize: 10 }));

describe('parser de questões (texto)', () => {
  it('reconhece numeração "1." e alternativas "A)" com continuação de linhas', () => {
    const r = parseQuestions(toLines(`INSTRUÇÕES GERAIS
1. Paciente de 40 anos com febre
há 3 dias. Qual o diagnóstico?
A) Dengue
B) Malária com
acometimento renal
C) Leptospirose
D) Influenza
E) Covid-19
2. Mulher de 25 anos, 40 anos de tabagismo?
40 anos depois, o que ocorre?
a) Nada
b) Algo
c) Tudo
d) Outro`));
    expect(r.questions).toHaveLength(2);
    expect(r.questions[0].stem).toBe('Paciente de 40 anos com febre há 3 dias. Qual o diagnóstico?');
    expect(r.questions[0].options.map((o) => o.letter).join('')).toBe('ABCDE');
    expect(r.questions[0].options[1].text).toBe('Malária com acometimento renal');
    expect(r.questions[1].stem).toContain('40 anos depois');
    expect(r.questions[1].options).toHaveLength(4);
  });

  it('separa alternativas na mesma linha e detecta lacunas de numeração', () => {
    expect(splitInlineOptions('(A) 5 (B) 20 (C) 25 (D) 4 (E) 0,05', 'A')?.map((o) => o.text)).toEqual(['5', '20', '25', '4', '0,05']);
    const r = parseQuestions(toLines(`Questão 1
Quanto é 2+2?
(A) 1 (B) 2 (C) 3 (D) 4 (E) 5
Questão 3
Texto
(A) x (B) y (C) z (D) w (E) k
Questão 4
Outro
(A) x (B) y (C) z (D) w (E) k`));
    expect(r.questions.map((q) => q.number)).toEqual([1, 3, 4]);
    expect(r.warnings[0]).toContain('2');
  });

  it('usa cabeçalhos de seção como sugestão de área', () => {
    const r = parseQuestions(toLines(`PEDIATRIA
1. Lactente com sibilância.
A) a
B) b
C) c
D) d
E) e
CIRURGIA GERAL
2. Trauma abdominal.
A) a
B) b
C) c
D) d
E) e`));
    expect(r.questions.map((q) => q.areaHint)).toEqual(['pediatria', 'cirurgia']);
  });
});

describe('gabarito', () => {
  it('lê pares, anuladas e tabelas', () => {
    const r = parseAnswerKey('01 - A  02 - B\n3) ANULADA\nQuestão 4: d\n5 *\n6 2 7\n');
    expect(Object.fromEntries(r.key)).toMatchObject({ 1: 'A', 2: 'B', 3: 'ANULADA', 4: 'D', 5: 'ANULADA' });
    const t = parseAnswerKey('10 11 12 13\nA C E B');
    expect(Object.fromEntries(t.key)).toEqual({ 10: 'A', 11: 'C', 12: 'E', 13: 'B' });
  });
  it('alerta para respostas conflitantes (mais de uma versão de prova)', () => {
    const r = parseAnswerKey('1 A\n1 B');
    expect(r.warnings[0]).toContain('mais de uma versão');
  });
});

describe('sugestão de assunto e duplicatas', () => {
  it('sugere assunto por palavras-chave', () => {
    expect(suggestTopics('Gestante com pré-eclâmpsia em uso de sulfato de magnésio')[0]).toMatchObject({ area: 'go', topic: 'Doenças hipertensivas na gestação' });
    expect(suggestTopics('Recém-nascido com icterícia neonatal')[0].area).toBe('pediatria');
  });
  it('encontra duplicata exata e quase idêntica', () => {
    const opts = ['a', 'b', 'c', 'd', 'e'].map((t, i) => ({ letter: 'ABCDE'[i] as 'A', text: `opção ${t} longa o bastante` }));
    const stem = 'Homem de 60 anos com dor torácica opressiva há duas horas, sudorese fria e náuseas, com supradesnivelamento de ST em parede inferior. Qual a melhor conduta?';
    const idx = new DuplicateIndex([{ id: 'x', stem, options: opts, contentHash: '' }]);
    idx.add('x', stem, opts);
    expect(idx.find(stem, opts)?.exact).toBe(true);
    const near = idx.find(stem.replace('60', '61'), opts);
    expect(near?.questionId).toBe('x');
    expect(near?.exact).toBe(false);
    expect(idx.find('Questão totalmente diferente sobre pediatria e vacinação infantil no primeiro ano', opts)).toBeNull();
  });
});

describe('importação de PDF real (fixture gerada no Chromium)', () => {
  it('extrai 7 questões de prova em duas colunas, com seções, imagem e gabarito', async () => {
    const data = new Uint8Array(readFileSync('tests/fixtures/prova-teste.pdf'));
    const ex = await extractPdf(pdfjs as never, data);
    const parsed = parseExtracted(ex);
    expect(parsed.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const q of parsed.questions) expect(q.options).toHaveLength(5);
    expect(parsed.questions[0].stem.startsWith('Homem de 60 anos')).toBe(true);
    expect(parsed.questions[0].options[0].text).toBe('Angioplastia primária.');
    expect(parsed.questions.map((q) => q.areaHint)).toEqual(['clinica', 'clinica', 'clinica', 'cirurgia', 'cirurgia', 'pediatria', 'preventiva']);
    expect(parsed.images.length).toBe(1);
    expect(parsed.questions[2].imageIndexes).toEqual([0]);
    expect(parsed.questions.filter((q) => q.imageIndexes.length).length).toBe(1);

    const keyPdf = await extractPdf(pdfjs as never, new Uint8Array(readFileSync('tests/fixtures/gabarito-teste.pdf')));
    const keyText = keyPdf.lines.map((l) => l.text).join('\n');
    const key = parseAnswerKey(keyText);
    expect(Object.fromEntries(key.key)).toEqual({ 1: 'A', 2: 'B', 3: 'ANULADA', 4: 'A', 5: 'B', 6: 'A', 7: 'B' });
  });
});
