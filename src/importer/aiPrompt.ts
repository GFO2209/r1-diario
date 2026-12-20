import { AREAS } from '../domain/catalog';
import type { Board, Institution } from '../domain/types';

/** Exemplo do formato que a IA deve devolver (também serve de modelo para download). */
export const AI_JSON_EXAMPLE = {
  formato: 'residencia-questoes',
  versao: 1,
  autor_explicacoes: 'Nome da IA que escreveu as explicações (ex.: Claude, claude.ai)',
  parte: '1 de 6',
  prova: {
    instituicao: 'enare',
    banca: 'fgv',
    processo: 'Exame Nacional de Residência 2025 — Acesso Direto',
    ano: 2025,
    tipo: 'Acesso direto',
    fonte: { tipo: 'arquivo_usuario', url: null, observacao: 'Transcrito com IA a partir do PDF enviado pelo usuário' },
    gabarito: 'definitivo',
  },
  questoes: [
    {
      numero: 1,
      enunciado: 'Texto integral do enunciado, como está na prova…',
      alternativas: { A: '…', B: '…', C: '…', D: '…', E: '…' },
      gabarito: 'C',
      area: 'clinica',
      assunto: 'Cardiologia — síndrome coronariana aguda',
      dificuldade: 'media',
      tem_figura: false,
      explicacao: {
        resposta_considerada: 'C',
        tema: 'Resumo do tema cobrado, em 1 ou 2 frases.',
        raciocinio_clinico: 'Passo a passo do raciocínio a partir dos dados do enunciado…',
        por_que_correta: 'Por que a alternativa C está correta…',
        alternativas: {
          A: 'Por que está errada e qual erro conceitual leva a escolhê-la…',
          B: '…',
          C: 'Correta: …',
          D: '…',
          E: '…',
        },
        pontos_chave: ['Ponto que mais cai na prova…'],
        divergencia_gabarito: null,
        ambiguidade: null,
        referencias: ['Nome exato da diretriz ou livro (entidade, ano)'],
        confianca: 'alta',
      },
    },
  ],
};

/**
 * Instruções para colar no chat de uma IA (Claude, ChatGPT…) junto com o PDF da prova e o gabarito oficial.
 * A IA devolve o JSON que o app importa, já com gabarito e explicação de cada questão.
 */
export function buildAiPrompt(institutions: Pick<Institution, 'id' | 'shortName' | 'name'>[], boards: Pick<Board, 'id' | 'name'>[]): string {
  const insts = [...institutions].sort((a, b) => a.shortName.localeCompare(b.shortName)).map((i) => `${i.id} (${i.shortName}${i.name && i.name !== i.shortName ? ` — ${i.name}` : ''})`);
  const bds = [...boards].sort((a, b) => a.name.localeCompare(b.name)).map((b) => `${b.id} (${b.name})`);
  return `Você vai preparar uma prova de residência médica para importação no app R1 Diário. Vou anexar o caderno de questões e o gabarito oficial da banca.

REGRAS OBRIGATÓRIAS
1. Transcreva enunciados e alternativas fielmente, palavra por palavra. Não resuma, não corrija e não complete trechos: se algo estiver ilegível, escreva [ILEGÍVEL] no lugar.
2. O campo "gabarito" de cada questão vem SOMENTE do gabarito oficial que eu anexar. Nunca deduza a resposta pelo seu conhecimento. Questão anulada: "ANULADA". Se eu não anexar gabarito oficial, ou a questão não aparecer nele, use null e me avise.
3. Em "prova.gabarito", use "definitivo" ou "preliminar" conforme o documento anexado, ou "ausente" se não houver gabarito.
4. Questão que depende de figura (imagem, foto, ECG, exame de imagem, gráfico): use "tem_figura": true e escreva [FIGURA] no ponto do enunciado onde ela aparece. Não descreva nem invente o conteúdo da figura; eu anexo a imagem depois. Tabelas em texto podem ser transcritas.
5. Dados da prova: use instituição, banca, processo e ano que aparecem no material; não invente. Em "fonte", use "tipo": "arquivo_usuario" e "url": null, a menos que eu diga de qual site oficial baixei o PDF.
6. "area": uma destas: ${AREAS.map((a) => `${a.id} (${a.label})`).join('; ')}. "assunto": tema curto. "dificuldade": facil, media, dificil ou null.

EXPLICAÇÃO DE CADA QUESTÃO (campo "explicacao", em português, para estudo)
- "resposta_considerada" deve ser exatamente o gabarito oficial da questão (null se anulada). Nunca troque o gabarito oficial.
- Se você acredita que o gabarito oficial está desatualizado ou errado, mantenha o gabarito oficial e explique o motivo em "divergencia_gabarito". Se a questão for ambígua ou tiver erro, explique em "ambiguidade". Caso contrário, use null.
- Explique o raciocínio clínico a partir dos dados do enunciado, por que a correta está correta e, em "alternativas", uma entrada para CADA letra: por que está certa ou errada e o erro conceitual que leva a escolhê-la.
- Questão anulada: explique o tema e os possíveis motivos da anulação, sem eleger uma alternativa correta.
- Questão sem gabarito oficial: "explicacao": null.
- Referências: cite só diretrizes, livros ou documentos que você tem certeza que existem (nome, entidade, ano). Não invente títulos, autores, anos nem links. Na dúvida, deixe a lista vazia.
- "confianca": alta, media ou baixa, conforme sua segurança na explicação.
- Em "autor_explicacoes", informe o nome da IA e do serviço que está escrevendo as explicações.

FORMATO DA RESPOSTA
- Responda SOMENTE com um objeto JSON válido, sem markdown, sem comentários e sem texto antes ou depois. Se você puder criar arquivos, entregue como arquivo .json.
- Se a prova for longa, divida em partes de até 10 questões. Cada parte é um JSON completo, com o mesmo bloco "prova", e o campo "parte" (ex.: "1 de 6"). Eu peço a próxima com "continue".
- Siga exatamente este modelo:
${JSON.stringify(AI_JSON_EXAMPLE, null, 2)}

IDENTIFICADORES CADASTRADOS NO APP
Em "instituicao", use um destes identificadores (o que está antes do parêntese). Se a instituição não estiver na lista, escreva o nome por extenso e eu cadastro no app:
${insts.join('\n')}

Em "banca", use um destes identificadores, ou o nome por extenso se não estiver na lista:
${bds.join('\n')}
`;
}
