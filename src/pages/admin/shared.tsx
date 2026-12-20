import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, enqueue } from '../../data/db';
import { upsertExam, upsertQuestions } from '../../data/repo';
import { AREAS, DIFFICULTY_LABEL, ORIGIN_LABEL, TOPICS } from '../../domain/catalog';
import type { AreaId, Board, Difficulty, Exam, Letter, ManualCommentary, Question, QuestionOrigin } from '../../domain/types';
import { importedExplanationMatches, LETTERS } from '../../domain/types';
import { uid } from '../../domain/util';
import { buildReference, draftToQuestion, examFromMeta, publishProblems, type Draft, type ExamMeta } from '../../importer/drafts';
import { Badge, Button, cx, Field, inputCls, Notice, NumberInput } from '../../ui/components';
import { IconTrash, IconUpload } from '../../ui/icons';

export const SOURCE_LABEL: Record<ExamMeta['sourceType'], string> = {
  oficial_publica: 'Prova oficial publicada (site da instituição/banca)',
  material_autorizado: 'Material com autorização de uso',
  arquivo_usuario: 'Arquivo pessoal (origem não verificada)',
};

export const emptyMeta = (): ExamMeta => ({
  institutionId: '',
  boardId: null,
  processName: '',
  year: new Date().getFullYear(),
  examType: null,
  sourceType: 'oficial_publica',
  sourceUrl: null,
  sourceNote: null,
  answerKeyStatus: 'definitivo',
  originConfirmed: false,
  defaultArea: null,
});

/** Regra espelhada no servidor: só é "oficial" se a fonte for oficial ou autorizada e o usuário confirmar. */
export const canConfirmOrigin = (m: ExamMeta) => m.sourceType === 'oficial_publica' || m.sourceType === 'material_autorizado';

export function metaProblems(m: ExamMeta): string[] {
  const p: string[] = [];
  if (!m.institutionId) p.push('Escolha a instituição ou processo seletivo.');
  if (!m.processName.trim()) p.push('Informe o nome do processo seletivo.');
  if (!m.year || m.year < 1950 || m.year > 2100) p.push('Ano inválido.');
  return p;
}

export function ExamMetaForm({ meta, onChange }: { meta: ExamMeta; onChange: (m: ExamMeta) => void }) {
  const institutions = useLiveQuery(() => db.institutions.toArray(), []);
  const boards = useLiveQuery(() => db.boards.toArray(), []);
  const [newBoard, setNewBoard] = useState('');
  const set = (p: Partial<ExamMeta>) => {
    const next = { ...meta, ...p };
    if (!canConfirmOrigin(next)) next.originConfirmed = false;
    onChange(next);
  };
  const addBoard = async () => {
    const name = newBoard.trim();
    if (!name) return;
    const id = `custom-${name.toLowerCase().normalize('NFD').replace(/[^\w]+/g, '-')}`;
    const b: Board = { id, name, custom: true };
    await db.boards.put(b);
    await enqueue('catalog:boards', id, b);
    setNewBoard('');
    set({ boardId: id });
  };
  return (
    <div className="space-y-3">
      <Field label="Instituição ou processo seletivo" hint="Quem oferece as vagas (ex.: USP-SP, ENARE, SUS-SP).">
        <select className={inputCls} value={meta.institutionId} onChange={(e) => set({ institutionId: e.target.value })}>
          <option value="">Selecione…</option>
          {(institutions ?? [])
            .filter((i) => i.id !== 'demo')
            .sort((a, b) => a.shortName.localeCompare(b.shortName))
            .map((i) => (
              <option key={i.id} value={i.id}>
                {i.shortName} — {i.name}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Banca organizadora" hint="Quem elaborou/aplicou a prova naquele ano. Pode ser diferente da instituição.">
        <select className={inputCls} value={meta.boardId ?? ''} onChange={(e) => set({ boardId: e.target.value || null })}>
          <option value="">Não informada</option>
          {(boards ?? [])
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.fullName ? ` — ${b.fullName}` : ''}
              </option>
            ))}
        </select>
      </Field>
      <div className="flex gap-2">
        <input className={inputCls} placeholder="Outra banca (nome)" value={newBoard} onChange={(e) => setNewBoard(e.target.value)} />
        <Button variant="secondary" onClick={addBoard} disabled={!newBoard.trim()}>
          Adicionar
        </Button>
      </div>
      <Field label="Processo seletivo" hint="Como aparece no edital, ex.: “Residência Médica 2025 — Acesso Direto”.">
        <input className={inputCls} value={meta.processName} onChange={(e) => set({ processName: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Ano da prova">
          <NumberInput value={meta.year} max={2100} onChange={(n) => set({ year: n ?? 0 })} />
        </Field>
        <Field label="Tipo (opcional)">
          <input className={inputCls} placeholder="Acesso direto, R+…" value={meta.examType ?? ''} onChange={(e) => set({ examType: e.target.value || null })} />
        </Field>
      </div>
      <Field label="Fonte do arquivo">
        <select className={inputCls} value={meta.sourceType} onChange={(e) => set({ sourceType: e.target.value as ExamMeta['sourceType'] })}>
          {Object.entries(SOURCE_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Endereço de origem (URL) ou referência">
        <input className={inputCls} placeholder="https://…" value={meta.sourceUrl ?? ''} onChange={(e) => set({ sourceUrl: e.target.value || null })} />
      </Field>
      <Field label="Observação sobre a fonte (opcional)">
        <input className={inputCls} placeholder="Ex.: caderno versão 1; autorização por e-mail em …" value={meta.sourceNote ?? ''} onChange={(e) => set({ sourceNote: e.target.value || null })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Gabarito">
          <select className={inputCls} value={meta.answerKeyStatus} onChange={(e) => set({ answerKeyStatus: e.target.value as Exam['answerKeyStatus'] })}>
            <option value="definitivo">Definitivo</option>
            <option value="preliminar">Preliminar</option>
            <option value="ausente">Ausente</option>
          </select>
        </Field>
        <Field label="Área padrão (opcional)">
          <select className={inputCls} value={meta.defaultArea ?? ''} onChange={(e) => set({ defaultArea: (e.target.value || null) as AreaId | null })}>
            <option value="">Detectar</option>
            {AREAS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className={cx('flex items-start gap-3 rounded-xl border px-3 py-3', canConfirmOrigin(meta) ? 'border-line' : 'border-line opacity-50')}>
        <input type="checkbox" className="mt-1 accent-[var(--accent)]" disabled={!canConfirmOrigin(meta)} checked={meta.originConfirmed} onChange={(e) => set({ originConfirmed: e.target.checked })} />
        <span className="text-[14px]">
          Confirmo que este arquivo é a prova original desta instituição, processo e ano, obtida de fonte oficial ou com autorização, e que posso usá-lo.
          <span className="mt-1 block text-[12px] text-muted">Sem esta confirmação as questões entram como “origem não confirmada” e nunca são exibidas como oficiais.</span>
        </span>
      </label>
    </div>
  );
}

/** Procura uma prova já cadastrada com os mesmos dados (evita provas duplicadas). */
export async function findOrCreateExam(meta: ExamMeta): Promise<Exam> {
  const candidates = await db.exams.where('institutionId').equals(meta.institutionId).toArray();
  const same = candidates.find((e) => e.year === meta.year && e.processName.trim().toLowerCase() === meta.processName.trim().toLowerCase() && (e.examType ?? '') === (meta.examType ?? ''));
  const exam = examFromMeta(meta, same);
  await upsertExam(exam);
  return exam;
}

/** Marca as duplicatas exatas que podem receber a explicação importada (questão existente sem comentário). */
export async function markEnrichable(drafts: Draft[]): Promise<Draft[]> {
  return Promise.all(
    drafts.map(async (d) => {
      if (!d.duplicate?.exact || !d.explanation) return d;
      const existing = await db.questions.get(d.duplicate.questionId);
      const ok = !!existing && !existing.commentary && importedExplanationMatches(d.explanation, existing);
      return { ...d, enrichTarget: ok ? existing!.id : null };
    }),
  );
}

export async function publishDrafts(drafts: Draft[], meta: ExamMeta) {
  // Questões que já existem ganham só a explicação, sem duplicar a questão
  const enrich: Question[] = [];
  for (const d of drafts) {
    if (!d.enrichTarget || !d.explanation) continue;
    const existing = await db.questions.get(d.enrichTarget);
    if (existing && !existing.commentary && importedExplanationMatches(d.explanation, existing)) enrich.push({ ...existing, commentary: d.explanation, updatedAt: Date.now() });
  }
  if (enrich.length) await upsertQuestions(enrich);
  if (!drafts.some((d) => d.include && !d.duplicate?.exact)) return { published: 0, drafted: 0, enriched: enrich.length, examId: null };
  const exam = await findOrCreateExam(meta);
  const [inst, board] = await Promise.all([db.institutions.get(meta.institutionId), meta.boardId ? db.boards.get(meta.boardId) : Promise.resolve(undefined)]);
  let published = 0;
  let drafted = 0;
  const questions = [];
  const images = [];
  for (const d of drafts) {
    if (!d.include || d.duplicate?.exact) continue;
    const ok = publishProblems(d).length === 0;
    // Sem fonte oficial/autorizada confirmada, nada é gravado como "oficial"
    const official = meta.originConfirmed && canConfirmOrigin(meta);
    const safe = d.origin === 'oficial' && !official ? { ...d, origin: 'nao_confirmada' as const } : d;
    const { question, images: imgs } = draftToQuestion(safe, exam, buildReference(inst, board, meta, d.number), ok);
    questions.push(question);
    images.push(...imgs);
    if (ok) published++;
    else drafted++;
  }
  if (images.length) await db.images.bulkPut(images);
  await upsertQuestions(questions);
  return { published, drafted, enriched: enrich.length, examId: exam.id };
}

export function DraftCard({ d, onChange, onRemove, onCrop, startOpen }: { d: Draft; onChange: (d: Draft) => void; onRemove?: () => void; onCrop?: () => void; startOpen?: boolean }) {
  const problems = publishProblems(d);
  const [open, setOpen] = useState(startOpen || problems.length > 0 || d.warnings.length > 0);
  const set = (p: Partial<Draft>) => onChange({ ...d, ...p });
  const topics = d.area ? TOPICS[d.area] : [];
  const thumbs = useMemo(() => d.images.map((im) => ({ id: im.id, src: im.blob ? URL.createObjectURL(im.blob) : im.url ?? '' })), [d.images]);
  return (
    <div className={cx('rounded-2xl border bg-surface', d.include ? 'border-line' : 'border-dashed border-line opacity-60')}>
      <div className="flex items-start gap-3 p-3">
        <input
          type="checkbox"
          aria-label="Incluir questão"
          className="mt-1 h-5 w-5 accent-[var(--accent)]"
          checked={d.include && !d.duplicate?.exact}
          disabled={!!d.duplicate?.exact}
          onChange={(e) => set({ include: e.target.checked })}
        />
        <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[14px] font-semibold">Questão {d.number ?? '—'}</span>
            {problems.length === 0 ? <Badge tone="ok">pronta</Badge> : <Badge tone="warn">{problems.join(', ')}</Badge>}
            {d.duplicate && <Badge tone={d.duplicate.exact ? 'bad' : 'warn'}>{d.duplicate.exact ? 'já existe no banco' : `parecida (${Math.round(d.duplicate.similarity * 100)}%)`}</Badge>}
            {d.images.length > 0 && <Badge>{d.images.length} imagem(ns)</Badge>}
            {d.explanation && <Badge tone="ok">com explicação</Badge>}
            {d.origin !== 'oficial' && <Badge tone="warn">{ORIGIN_LABEL[d.origin]}</Badge>}
          </div>
          <div className="mt-1 line-clamp-2 text-[13px] text-muted">{d.stem}</div>
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-line p-3">
          {d.warnings.length > 0 && (
            <Notice tone="warn">
              {d.warnings.map((w) => (
                <div key={w}>• {w}</div>
              ))}
            </Notice>
          )}
          {d.duplicate && (
            <Notice tone={d.duplicate.exact ? (d.enrichTarget ? 'ok' : 'bad') : 'warn'}>
              {d.duplicate.exact
                ? d.enrichTarget
                  ? 'Questão idêntica já cadastrada, ainda sem explicação: só a explicação será adicionada a ela.'
                  : 'Questão idêntica já cadastrada: não será importada de novo.'
                : 'Há uma questão muito parecida no banco. Confira antes de incluir.'}{' '}
              <Link className="underline" to={`/questao/${d.duplicate.questionId}`} target="_blank">
                Ver questão existente
              </Link>
            </Notice>
          )}
          <div className="grid grid-cols-3 gap-2">
            <Field label="Número">
              <NumberInput value={d.number} max={999} onChange={(n) => set({ number: n })} />
            </Field>
            <div className="col-span-2">
              <Field label="Gabarito oficial">
                <select
                  className={inputCls}
                  value={d.annulled ? 'ANULADA' : d.correct ?? ''}
                  onChange={(e) => (e.target.value === 'ANULADA' ? set({ annulled: true, correct: null }) : set({ annulled: false, correct: (e.target.value || null) as Letter | null }))}
                >
                  <option value="">Sem gabarito</option>
                  {d.options.map((o) => (
                    <option key={o.letter} value={o.letter}>
                      {o.letter}
                    </option>
                  ))}
                  <option value="ANULADA">Anulada</option>
                </select>
              </Field>
            </div>
          </div>
          <Field label="Enunciado">
            <textarea className={cx(inputCls, 'min-h-40 font-[inherit]')} value={d.stem} onChange={(e) => set({ stem: e.target.value })} />
          </Field>
          <div className="space-y-2">
            {d.options.map((o, i) => (
              <div key={o.letter} className="flex items-start gap-2">
                <span className="mt-2.5 w-5 text-[14px] font-semibold">{o.letter}</span>
                <textarea
                  className={cx(inputCls, 'min-h-11')}
                  rows={1}
                  value={o.text}
                  onChange={(e) => set({ options: d.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
                />
                <button
                  aria-label={`Remover alternativa ${o.letter}`}
                  className="mt-2 rounded-lg p-1.5 text-faint hover:text-bad"
                  onClick={() => {
                    const opts = d.options.filter((_, j) => j !== i).map((x, j) => ({ ...x, letter: LETTERS[j] }));
                    set({ options: opts, correct: null });
                  }}
                >
                  <IconTrash size={16} />
                </button>
              </div>
            ))}
            {d.options.length < 5 && (
              <Button size="sm" variant="ghost" onClick={() => set({ options: [...d.options, { letter: LETTERS[d.options.length], text: '' }] })}>
                + Alternativa {LETTERS[d.options.length]}
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Grande área">
              <select className={inputCls} value={d.area ?? ''} onChange={(e) => set({ area: (e.target.value || null) as AreaId | null, topic: null })}>
                <option value="">—</option>
                {AREAS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Dificuldade">
              <select className={inputCls} value={d.difficulty ?? ''} onChange={(e) => set({ difficulty: (e.target.value || null) as Difficulty | null })}>
                <option value="">Não informada</option>
                {Object.entries(DIFFICULTY_LABEL).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Assunto">
            <input className={inputCls} list={`topics-${d.tempId}`} value={d.topic ?? ''} onChange={(e) => set({ topic: e.target.value || null })} />
            <datalist id={`topics-${d.tempId}`}>
              {topics.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Field>
          {d.suggestedTopics.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[12px]">
              <span className="text-faint">Sugestões:</span>
              {d.suggestedTopics.map((t) => (
                <button key={t.area + t.topic} className="rounded-md bg-surface-2 px-1.5 py-0.5" onClick={() => set({ area: t.area, topic: t.topic })}>
                  {t.topic}
                </button>
              ))}
            </div>
          )}
          <Field label="Origem">
            <select className={inputCls} value={d.origin} onChange={(e) => set({ origin: e.target.value as QuestionOrigin })}>
              <option value="oficial">Questão oficial</option>
              <option value="adaptada">Adaptada</option>
              <option value="nao_confirmada">Origem não confirmada</option>
            </select>
          </Field>
          <div>
            <div className="mb-1 text-[13px] font-medium text-muted">Imagens e tabelas</div>
            <div className="flex flex-wrap gap-2">
              {thumbs.map((t) => (
                <div key={t.id} className="relative">
                  <img src={t.src} alt="" className="h-24 rounded-lg border border-line bg-white object-contain" />
                  <button aria-label="Remover imagem" className="absolute -right-2 -top-2 rounded-full bg-surface p-1 shadow" onClick={() => set({ images: d.images.filter((x) => x.id !== t.id) })}>
                    <IconTrash size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {onCrop && (
                <Button size="sm" variant="secondary" onClick={onCrop}>
                  Recortar da página do PDF
                </Button>
              )}
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm hover:bg-surface-2">
                <IconUpload size={16} /> Enviar imagem
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) set({ images: [...d.images, { id: uid(), blob: f, mime: f.type || 'image/png' }] });
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>
          {d.explanation && <ExplanationPreview e={d.explanation} onRemove={() => set({ explanation: null })} />}
          <Field label="Comentário do material (opcional)">
            <textarea className={cx(inputCls, 'min-h-20')} value={d.commentary} onChange={(e) => set({ commentary: e.target.value })} />
          </Field>
          {onRemove && (
            <Button size="sm" variant="danger" onClick={onRemove}>
              Descartar esta questão
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Resumo da explicação importada, para conferir antes de publicar. */
function ExplanationPreview({ e, onRemove }: { e: ManualCommentary; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[13px] font-medium">
          Explicação importada <span className="text-faint">· {e.author}</span>
        </div>
        <button className="text-[13px] text-accent" onClick={() => setOpen(!open)}>
          {open ? 'Ocultar' : 'Ver'}
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 text-[13px]">
          <p>
            <b>Tema:</b> {e.text}
          </p>
          <p className="stem">
            <b>Raciocínio:</b> {e.reasoning}
          </p>
          {e.whyCorrect && (
            <p className="stem">
              <b>Por que a {e.answer} está correta:</b> {e.whyCorrect}
            </p>
          )}
          {Object.entries(e.perOption ?? {}).map(([l, t]) => (
            <p key={l} className="stem">
              <b>{l}:</b> {t}
            </p>
          ))}
          {e.divergence && <p className="text-warn">Divergência apontada: {e.divergence}</p>}
          {e.ambiguity && <p className="text-warn">Ambiguidade apontada: {e.ambiguity}</p>}
          {(e.references?.length ?? 0) > 0 && <p className="text-muted">Referências citadas (não verificadas): {e.references!.join('; ')}</p>}
        </div>
      )}
      <Button size="sm" variant="ghost" className="mt-2" onClick={onRemove}>
        Remover explicação
      </Button>
    </div>
  );
}

export function DraftReview({
  drafts,
  setDrafts,
  meta,
  onPublished,
  onCrop,
}: {
  drafts: Draft[];
  setDrafts: (d: Draft[]) => void;
  meta: ExamMeta;
  onPublished: (r: { published: number; drafted: number; enriched: number }) => void;
  onCrop?: (tempId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [showOnly, setShowOnly] = useState<'todas' | 'problemas'>('todas');
  const included = drafts.filter((d) => d.include && !d.duplicate?.exact);
  const ready = included.filter((d) => publishProblems(d).length === 0);
  const enrichable = drafts.filter((d) => d.enrichTarget && d.explanation).length;
  const shown = showOnly === 'todas' ? drafts : drafts.filter((d) => publishProblems(d).length > 0 || d.warnings.length > 0 || d.duplicate);
  const problems = metaProblems(meta);
  return (
    <div>
      <div className="sticky top-14 z-10 -mx-4 bg-bg/95 px-4 py-2 backdrop-blur">
        <div className="flex items-center justify-between gap-2 text-[13px]">
          <span className="text-muted">
            {drafts.length} extraídas · {included.length} incluídas · <b className="text-ink">{ready.length} prontas</b>
          </span>
          <div className="flex gap-3">
            <button className="text-accent" onClick={() => setShowOnly(showOnly === 'todas' ? 'problemas' : 'todas')}>
              {showOnly === 'todas' ? 'Só com pendências' : 'Mostrar todas'}
            </button>
          </div>
        </div>
      </div>
      <div className="mt-2 space-y-2">
        {shown.map((d) => (
          <DraftCard
            key={d.tempId}
            d={d}
            onChange={(nd) => setDrafts(drafts.map((x) => (x.tempId === d.tempId ? nd : x)))}
            onRemove={() => setDrafts(drafts.filter((x) => x.tempId !== d.tempId))}
            onCrop={onCrop ? () => onCrop(d.tempId) : undefined}
          />
        ))}
      </div>
      <div className="pb-safe sticky bottom-16 mt-4 bg-bg py-3">
        {problems.length > 0 && (
          <Notice tone="bad" className="mb-2">
            {problems.join(' ')}
          </Notice>
        )}
        <Button
          block
          size="lg"
          disabled={busy || (included.length === 0 && enrichable === 0) || (included.length > 0 && problems.length > 0)}
          onClick={async () => {
            setBusy(true);
            const r = await publishDrafts(drafts, meta);
            setBusy(false);
            onPublished(r);
          }}
        >
          {busy
            ? 'Salvando…'
            : included.length === 0 && enrichable > 0
              ? `Adicionar ${enrichable} explicação(ões) às questões existentes`
              : `Publicar ${ready.length} questão(ões)${included.length > ready.length ? ` e salvar ${included.length - ready.length} como rascunho` : ''}${enrichable ? ` e explicar ${enrichable} existente(s)` : ''}`}
        </Button>
        <p className="mt-1 text-center text-[12px] text-faint">Questões com pendências ficam como rascunho e não entram nos simulados até serem corrigidas.</p>
      </div>
    </div>
  );
}
