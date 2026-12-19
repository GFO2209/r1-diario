/**
 * Converte o PDF de uma prova (e, opcionalmente, o PDF do gabarito) em um arquivo JSON
 * no formato "residencia-questoes", pronto para o painel "Importar arquivo".
 *
 * Usa exatamente o mesmo extrator/parser do app (src/importer). Não publica nada:
 * o JSON passa pela revisão manual no painel antes de entrar no banco.
 *
 *   npm run import:pdf -- prova.pdf --gabarito gabarito.pdf \
 *     --instituicao enare --banca fgv --processo "ENARE 2024 — Acesso direto" --ano 2024 \
 *     --fonte oficial_publica --url https://... --saida enare-2024.json
 *
 * Limitações: só lê PDFs com texto (PDF escaneado precisa de OCR antes). Imagens não são
 * recortadas aqui (exige canvas); as questões com figura são listadas para recorte no painel.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { AREA_IDS, type AreaId } from '../src/domain/types';
import { parseAnswerKey, type KeyValue } from '../src/importer/parseAnswerKey';
import { extractPdf, parseExtracted } from '../src/importer/pdfExtract';
import { fileSchema, type StructuredFile } from '../src/importer/structured';
import { suggestArea, suggestTopics } from '../src/importer/topicSuggest';

const HELP = `Uso: npm run import:pdf -- <prova.pdf> [opções]

  --gabarito <arquivo.pdf|.txt>  gabarito oficial (PDF ou texto)
  --instituicao <id>             id da instituição (ex.: enare, usp-sp)        [obrigatório]
  --processo <texto>             nome do processo seletivo                      [obrigatório]
  --ano <aaaa>                   ano da prova                                   [obrigatório]
  --banca <id>                   id da banca organizadora (ex.: fgv, vunesp)
  --tipo <texto>                 ex.: "Acesso direto", "R3 Clínica"
  --area <area>                  área padrão: ${AREA_IDS.join(', ')}
  --fonte <tipo>                 oficial_publica | material_autorizado | arquivo_usuario (padrão)
  --url <url>                    link da fonte oficial
  --gabarito-status <s>          definitivo | preliminar | ausente
  --saida <arquivo.json>         padrão: <prova>.json
`;

function fail(msg: string): never {
  console.error(`Erro: ${msg}\n\n${HELP}`);
  process.exit(1);
}

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    gabarito: { type: 'string' },
    instituicao: { type: 'string' },
    processo: { type: 'string' },
    ano: { type: 'string' },
    banca: { type: 'string' },
    tipo: { type: 'string' },
    area: { type: 'string' },
    fonte: { type: 'string', default: 'arquivo_usuario' },
    url: { type: 'string' },
    'gabarito-status': { type: 'string' },
    saida: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (o.help) {
  console.log(HELP);
  process.exit(0);
}
const pdfPath = positionals[0] ?? fail('informe o PDF da prova.');
if (!o.instituicao) fail('informe --instituicao.');
if (!o.processo) fail('informe --processo.');
const year = Number(o.ano);
if (!Number.isInteger(year)) fail('informe --ano com 4 dígitos.');
if (o.area && !(AREA_IDS as readonly string[]).includes(o.area)) fail(`área inválida: ${o.area}`);
const defaultArea = (o.area as AreaId | undefined) ?? null;
const sourceType = o.fonte as 'oficial_publica' | 'material_autorizado' | 'arquivo_usuario';
if (!['oficial_publica', 'material_autorizado', 'arquivo_usuario'].includes(sourceType)) fail(`fonte inválida: ${o.fonte}`);

const ex = await extractPdf(pdfjs, new Uint8Array(readFileSync(pdfPath)));
const parsed = parseExtracted(ex);
await ex.doc.loadingTask.destroy();

let key: Map<number, KeyValue> = new Map();
const keyWarnings: string[] = [];
if (o.gabarito) {
  let text: string;
  if (o.gabarito.toLowerCase().endsWith('.pdf')) {
    const kx = await extractPdf(pdfjs, new Uint8Array(readFileSync(o.gabarito)));
    text = kx.lines.map((l) => l.text).join('\n');
    await kx.doc.loadingTask.destroy();
  } else {
    text = readFileSync(o.gabarito, 'utf8');
  }
  const r = parseAnswerKey(text);
  key = r.key;
  keyWarnings.push(...r.warnings);
  if (!key.size) keyWarnings.push('Não foi possível ler o gabarito.');
}

// A origem "oficial" só é sugerida quando a fonte é pública/autorizada; o painel ainda exige confirmação.
const origin = sourceType === 'arquivo_usuario' ? 'nao_confirmada' : 'oficial';

const file: StructuredFile = {
  formato: 'residencia-questoes',
  versao: 1,
  prova: {
    instituicao: o.instituicao,
    banca: o.banca ?? null,
    processo: o.processo,
    ano: year,
    tipo: o.tipo ?? null,
    fonte: { tipo: sourceType, url: o.url ?? null, observacao: `Extraído de ${path.basename(pdfPath)}` },
    gabarito: (o['gabarito-status'] as 'definitivo' | 'preliminar' | 'ausente' | undefined) ?? (key.size ? 'definitivo' : 'ausente'),
  },
  questoes: parsed.questions.map((q) => {
    const k = key.get(q.number);
    const text = `${q.stem} ${q.options.map((x) => x.text).join(' ')}`;
    const area = q.areaHint ?? defaultArea ?? suggestArea(text, null);
    return {
      numero: q.number,
      enunciado: q.stem,
      alternativas: Object.fromEntries(q.options.map((x) => [x.letter, x.text])),
      gabarito: k ?? null,
      area,
      assunto: suggestTopics(text, area, 1)[0]?.topic ?? null,
      origem: origin,
    };
  }),
};

const check = fileSchema.safeParse(file);
if (!check.success) fail(`o resultado não passou na validação: ${check.error.issues.map((i) => i.message).join('; ')}`);
if (!file.questoes.length) fail('nenhuma questão identificada. O PDF tem texto selecionável? PDFs escaneados precisam de OCR.');

const out = o.saida ?? pdfPath.replace(/\.pdf$/i, '') + '.json';
writeFileSync(out, JSON.stringify(file, null, 2) + '\n');

const withImages = parsed.questions.filter((q) => q.imageIndexes.length).map((q) => q.number);
const noKey = key.size ? parsed.questions.filter((q) => !key.has(q.number)).map((q) => q.number) : [];
const withWarnings = parsed.questions.filter((q) => q.warnings.length);

console.log(`${ex.pages.length} página(s) · ${file.questoes.length} questão(ões) · gabarito: ${key.size ? `${key.size} respostas` : 'não informado'}`);
console.log(`Arquivo gerado: ${out}`);
if (withImages.length) console.log(`Questões com figura (recorte no painel antes de publicar): ${withImages.join(', ')}`);
if (noKey.length) console.log(`Sem resposta no gabarito: ${noKey.join(', ')}`);
for (const q of withWarnings) console.log(`Q${q.number}: ${q.warnings.join('; ')}`);
for (const w of [...parsed.warnings, ...keyWarnings]) console.log(`Aviso: ${w}`);
console.log('Próximo passo: Perfil → Banco de questões → Importar arquivo, revisar e publicar.');
