import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { db } from '../../data/db';
import { AI_JSON_EXAMPLE, buildAiPrompt } from '../../importer/aiPrompt';
import { DuplicateIndex } from '../../importer/dedupe';
import { draftsFromStructured, type Draft, type ExamMeta } from '../../importer/drafts';
import { csvToQuestions, normalizeQuestion, parseStructuredJson, type StructuredFile } from '../../importer/structured';
import { Button, cx, Field, inputCls, Notice, Page, SectionTitle, Segmented } from '../../ui/components';
import { DraftReview, emptyMeta, ExamMetaForm, markEnrichable, metaProblems } from './shared';

const CSV_EXAMPLE = 'numero;enunciado;a;b;c;d;e;gabarito;area;assunto;dificuldade\n1;"Texto do enunciado";"Alt A";"Alt B";"Alt C";"Alt D";"Alt E";C;clinica;Cardiologia;media\n';

function download(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}

/** Converte os metadados do arquivo JSON para o formulário, casando instituição e banca pelo ID ou sigla. */
async function metaFromFile(f: StructuredFile): Promise<{ meta: ExamMeta; problems: string[] }> {
  const problems: string[] = [];
  const insts = await db.institutions.toArray();
  const boards = await db.boards.toArray();
  const norm = (s: string) => s.trim().toLowerCase();
  const inst = insts.find((i) => norm(i.id) === norm(f.prova.instituicao) || norm(i.shortName) === norm(f.prova.instituicao));
  if (!inst) problems.push(`Instituição “${f.prova.instituicao}” não cadastrada: escolha abaixo ou adicione em Perfil → Instituições.`);
  const b = f.prova.banca ? boards.find((x) => norm(x.id) === norm(f.prova.banca!) || norm(x.name) === norm(f.prova.banca!)) : null;
  if (f.prova.banca && !b) problems.push(`Banca “${f.prova.banca}” não cadastrada: escolha abaixo ou adicione no formulário.`);
  return {
    problems,
    meta: {
      ...emptyMeta(),
      institutionId: inst?.id ?? '',
      boardId: b?.id ?? null,
      processName: f.prova.processo,
      year: f.prova.ano,
      examType: f.prova.tipo ?? null,
      sourceType: f.prova.fonte?.tipo ?? 'arquivo_usuario',
      sourceUrl: f.prova.fonte?.url ?? null,
      sourceNote: f.prova.fonte?.observacao ?? null,
      answerKeyStatus: f.prova.gabarito ?? 'definitivo',
      originConfirmed: false,
    },
  };
}

export default function ImportFile() {
  const nav = useNavigate();
  const [kind, setKind] = useState<'json' | 'csv'>('json');
  const [meta, setMeta] = useState<ExamMeta>(emptyMeta());
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [done, setDone] = useState<{ published: number; drafted: number; enriched: number } | null>(null);
  const [pending, setPending] = useState<{ text: string } | null>(null);
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const [showPrompt, setShowPrompt] = useState(false);
  // Montadas antes do toque: o Safari só deixa copiar dentro do próprio gesto, sem esperas no meio
  const prompt = useLiveQuery(async () => buildAiPrompt(await db.institutions.toArray(), await db.boards.toArray()), []);
  const copyPrompt = () => {
    if (!prompt) return;
    const done = () => setCopied('Instruções copiadas. Cole no chat da IA e anexe o PDF da prova e o do gabarito oficial.');
    const fail = () => {
      setShowPrompt(true);
      setCopied('Não foi possível copiar automaticamente: selecione o texto abaixo e copie.');
    };
    try {
      navigator.clipboard.writeText(prompt).then(done, fail);
    } catch {
      fail();
    }
  };

  const load = async (text: string) => {
    setErrors([]);
    setNotes([]);
    const index = new DuplicateIndex(await db.questions.toArray());
    if (kind === 'json') {
      const r = parseStructuredJson(text);
      if (!r.ok) return setErrors(r.errors);
      const { meta: m, problems } = await metaFromFile(r.data);
      setMeta(m);
      const ds = await markEnrichable(draftsFromStructured(r.data.questoes.map(normalizeQuestion), m, index, r.data.autor_explicacoes));
      const withExp = ds.filter((d) => d.explanation).length;
      setNotes([
        ...(r.data.parte ? [`Parte ${r.data.parte} da prova. Importe as outras partes depois: elas entram na mesma prova.`] : []),
        ...problems,
        ...(withExp ? [`${withExp} questão(ões) com explicação pronta: confira algumas antes de publicar. Explicações que contrariam o gabarito oficial são descartadas.`] : []),
        'Revise os dados da prova e confirme a origem antes de publicar.',
      ]);
      setDrafts(ds);
    } else {
      setPending({ text });
    }
  };

  const buildCsv = async () => {
    if (!pending) return;
    const index = new DuplicateIndex(await db.questions.toArray());
    const r = csvToQuestions(pending.text);
    setErrors(r.errors);
    if (r.questions.length) setDrafts(draftsFromStructured(r.questions, meta, index));
    setPending(null);
  };

  if (done)
    return (
      <Page title="Importação concluída" back="/admin">
        <Notice tone="ok" className="mt-2">
          {done.published} questão(ões) publicadas{done.drafted ? ` e ${done.drafted} salvas como rascunho` : ''}
          {done.enriched ? `; ${done.enriched} questão(ões) já existentes ganharam explicação` : ''}.
        </Notice>
        <Button className="mt-4" block onClick={() => nav('/admin')}>
          Voltar ao painel
        </Button>
      </Page>
    );

  return (
    <Page title="Importar JSON ou CSV" back="/admin">
      {!drafts && (
        <>
          <Segmented
            value={kind}
            onChange={(k) => {
              setKind(k);
              setPending(null);
              setErrors([]);
            }}
            options={[
              { value: 'json', label: 'JSON (completo)' },
              { value: 'csv', label: 'CSV (planilha)' },
            ]}
          />
          <p className="mt-3 text-[14px] text-muted">
            {kind === 'json'
              ? 'O arquivo JSON traz os dados da prova (instituição, banca, processo, ano, fonte) e as questões com gabarito.'
              : 'A planilha CSV traz só as questões; os dados da prova são informados no formulário. Separador “;” ou “,”.'}
          </p>
          <Button
            size="sm"
            variant="ghost"
            className="mt-2"
            onClick={() => (kind === 'json' ? download('modelo-prova.json', JSON.stringify(AI_JSON_EXAMPLE, null, 2), 'application/json') : download('modelo-prova.csv', CSV_EXAMPLE, 'text/csv'))}
          >
            Baixar modelo {kind.toUpperCase()}
          </Button>

          {kind === 'json' && (
            <>
              <SectionTitle>Preparar com IA (sem custo de API)</SectionTitle>
              <div className="space-y-2 text-[14px] text-muted">
                <p>
                  Use o chat de uma IA (Claude, ChatGPT…) para transformar o PDF da prova em um arquivo pronto, com gabarito e explicação de cada questão. As explicações entram no
                  app e não gastam créditos da IA do servidor.
                </p>
                <ol className="list-decimal space-y-1 pl-5">
                  <li>Copie as instruções abaixo e cole no chat.</li>
                  <li>Anexe o PDF da prova e o do gabarito oficial (sem o gabarito oficial, as questões ficam sem gabarito e sem explicação).</li>
                  <li>Salve o JSON que a IA devolver e envie aqui, ou cole o texto no campo abaixo. Prova longa vem em partes: importe uma de cada vez.</li>
                </ol>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={copyPrompt} disabled={!prompt}>
                  Copiar instruções para a IA
                </Button>
                <Button size="sm" variant="secondary" disabled={!prompt} onClick={() => prompt && download('instrucoes-para-ia.txt', prompt, 'text/plain')}>
                  Baixar (.txt)
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setShowPrompt(!showPrompt)}>
                  {showPrompt ? 'Ocultar texto' : 'Ver texto'}
                </Button>
              </div>
              {copied && (
                <Notice tone={showPrompt && !copied.startsWith('Instruções copiadas') ? 'warn' : 'ok'} className="mt-2">
                  {copied}
                </Notice>
              )}
              {showPrompt && prompt && (
                <textarea aria-label="Instruções para a IA" readOnly className={cx(inputCls, 'mt-2 min-h-60 font-mono text-[12px]')} value={prompt} onFocus={(e) => e.currentTarget.select()} />
              )}
              <p className="mt-2 text-[12px] text-faint">
                O app confere o que a IA devolver: explicação que defende outra alternativa que não a do gabarito oficial é descartada, e a origem da prova só vira “oficial” quando você
                confirma na revisão. Explicações importadas aparecem marcadas como geradas por IA externa e não verificadas.
              </p>
            </>
          )}

          {kind === 'csv' && (
            <>
              <SectionTitle>Dados da prova</SectionTitle>
              <ExamMetaForm meta={meta} onChange={setMeta} />
            </>
          )}

          <SectionTitle>Arquivo</SectionTitle>
          <Field label={kind === 'json' ? 'Arquivo .json' : 'Arquivo .csv'}>
            <input
              type="file"
              accept={kind === 'json' ? 'application/json,.json' : 'text/csv,.csv,text/plain'}
              className={inputCls}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) await load(await f.text());
              }}
            />
          </Field>
          {kind === 'json' && (
            <>
              <Field label="…ou cole aqui o JSON devolvido pela IA">
                <textarea className={cx(inputCls, 'min-h-28 font-mono text-[12px]')} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder='{ "formato": "residencia-questoes", … }' />
              </Field>
              <Button className="mt-2" block disabled={!pasted.trim()} onClick={() => load(pasted)}>
                Ler JSON colado
              </Button>
            </>
          )}
          {kind === 'csv' && pending && (
            <Button className="mt-4" block size="lg" disabled={metaProblems(meta).length > 0} onClick={buildCsv}>
              Ler questões
            </Button>
          )}
          {kind === 'csv' && pending && metaProblems(meta).length > 0 && <p className="mt-2 text-center text-[13px] text-bad">{metaProblems(meta)[0]}</p>}
        </>
      )}

      {errors.length > 0 && (
        <Notice tone="bad" className="mt-3">
          {errors.map((e) => (
            <div key={e}>• {e}</div>
          ))}
        </Notice>
      )}

      {drafts && (
        <>
          {notes.length > 0 && (
            <Notice tone="warn" className="mt-1">
              {notes.map((n) => (
                <div key={n}>• {n}</div>
              ))}
            </Notice>
          )}
          {kind === 'json' && (
            <>
              <SectionTitle>Dados da prova</SectionTitle>
              <ExamMetaForm
                meta={meta}
                onChange={(m) => {
                  setMeta(m);
                  // A confirmação de origem vale para as questões que não declararam outra origem
                  setDrafts(drafts.map((d) => (d.origin === 'oficial' || d.origin === 'nao_confirmada' ? { ...d, origin: m.originConfirmed ? 'oficial' : 'nao_confirmada' } : d)));
                }}
              />
            </>
          )}
          <SectionTitle>Revisão das questões</SectionTitle>
          <DraftReview
            drafts={drafts}
            setDrafts={setDrafts}
            meta={meta}
            onPublished={(r) => setDone(r)}
          />
        </>
      )}
    </Page>
  );
}
