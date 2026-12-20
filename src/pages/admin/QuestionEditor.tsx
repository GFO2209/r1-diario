import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../data/db';
import { clearFlag, deleteQuestion, findExactDuplicate, upsertQuestions } from '../../data/repo';
import type { Exam, ManualCommentary, Question, QuestionImage } from '../../domain/types';
import { contentHash, uid } from '../../domain/util';
import { buildReference, publishProblems, type Draft, type ExamMeta } from '../../importer/drafts';
import { DuplicateIndex } from '../../importer/dedupe';
import { Button, Field, inputCls, Notice, Page, SectionTitle, Segmented } from '../../ui/components';
import { useInstitutionMap } from '../../ui/hooks';
import { canConfirmOrigin, DraftCard, emptyMeta, ExamMetaForm, findOrCreateExam, metaProblems } from './shared';

/** Comentário livre editado; preserva autor e extras de um comentário manual que já existia. */
function manualCommentary(text: string, previous: ManualCommentary | null | undefined): ManualCommentary | null {
  if (!text.trim()) return null;
  const base = previous && previous.kind !== 'ia_externa' ? previous : { author: 'Comentário cadastrado manualmente' };
  return { ...base, text: text.trim() };
}

/** Converte questão ↔ rascunho para reaproveitar o mesmo editor da importação. */
function toDraft(q: Question, imgs: QuestionImage[]): Draft {
  return {
    tempId: q.id,
    number: q.number,
    stem: q.stem,
    options: q.options,
    correct: q.correct,
    annulled: q.annulled,
    area: q.area,
    topic: q.topic,
    difficulty: q.difficulty,
    origin: q.origin,
    images: imgs.map((i) => ({ id: i.id, blob: i.blob, url: i.url ?? undefined, mime: i.mime })),
    // Explicação importada de IA externa fica à parte do comentário livre
    commentary: q.commentary?.kind === 'ia_externa' ? '' : q.commentary?.text ?? '',
    explanation: q.commentary?.kind === 'ia_externa' ? q.commentary : null,
    needsFigure: false,
    warnings: [],
    duplicate: null,
    include: true,
    suggestedTopics: [],
  };
}

function metaFromExam(e: Exam): ExamMeta {
  return {
    institutionId: e.institutionId,
    boardId: e.boardId,
    processName: e.processName,
    year: e.year,
    examType: e.examType,
    sourceType: e.sourceType === 'demonstracao' ? 'arquivo_usuario' : e.sourceType,
    sourceUrl: e.sourceUrl,
    sourceNote: e.sourceNote,
    answerKeyStatus: e.answerKeyStatus,
    originConfirmed: e.sourceType === 'oficial_publica' || e.sourceType === 'material_autorizado',
    defaultArea: null,
  };
}

export default function QuestionEditor() {
  const { id } = useParams();
  const isNew = id === 'nova';
  const nav = useNavigate();
  const inst = useInstitutionMap();
  const exams = useLiveQuery(() => db.exams.orderBy('year').reverse().toArray(), []);
  const [examMode, setExamMode] = useState<'existente' | 'nova'>('existente');
  const [examId, setExamId] = useState('');
  const [meta, setMeta] = useState<ExamMeta>(emptyMeta());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [original, setOriginal] = useState<Question | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'warn'; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      if (isNew) {
        setDraft({
          tempId: uid(),
          number: null,
          stem: '',
          options: (['A', 'B', 'C', 'D', 'E'] as const).map((l) => ({ letter: l, text: '' })),
          correct: null,
          annulled: false,
          area: null,
          topic: null,
          difficulty: null,
          origin: 'nao_confirmada',
          images: [],
          commentary: '',
          explanation: null,
          needsFigure: false,
          warnings: [],
          duplicate: null,
          include: true,
          suggestedTopics: [],
        });
        return;
      }
      const q = await db.questions.get(id!);
      if (!q) return setMsg({ tone: 'bad', text: 'Questão não encontrada.' });
      const imgs = (await db.images.bulkGet(q.imageIds)).filter((x): x is QuestionImage => !!x);
      setOriginal(q);
      setDraft(toDraft(q, imgs));
      setExamId(q.examId);
    })();
  }, [id, isNew]);

  if (!draft) return <Page title="Questão" back="/admin">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</Page>;
  const isDemo = original?.origin === 'demonstracao';

  const save = async () => {
    setMsg(null);
    let exam: Exam | undefined;
    if (examMode === 'nova') {
      const p = metaProblems(meta);
      if (p.length) return setMsg({ tone: 'bad', text: p[0] });
      exam = await findOrCreateExam(meta);
    } else {
      exam = exams?.find((e) => e.id === examId);
      if (!exam) return setMsg({ tone: 'bad', text: 'Escolha a prova a que a questão pertence.' });
    }
    const m = examMode === 'nova' ? meta : metaFromExam(exam);
    const officialAllowed = examMode === 'nova' ? meta.originConfirmed && canConfirmOrigin(meta) : canConfirmOrigin(m);
    const origin = draft.origin === 'oficial' && !officialAllowed ? 'nao_confirmada' : draft.origin;
    const options = draft.options.map((o) => ({ letter: o.letter, text: o.text.trim() }));
    const hash = contentHash(draft.stem, options);
    const dup = await findExactDuplicate(hash, original?.id);
    if (dup) return setMsg({ tone: 'bad', text: 'Já existe uma questão idêntica no banco.' });
    const near = new DuplicateIndex((await db.questions.toArray()).filter((q) => q.id !== original?.id)).find(draft.stem, options);
    const problems = publishProblems(draft);
    const [i, b] = await Promise.all([db.institutions.get(exam.institutionId), exam.boardId ? db.boards.get(exam.boardId) : Promise.resolve(undefined)]);
    const qid = original?.id ?? uid();
    const images: QuestionImage[] = draft.images.map((im) => ({ id: im.id, questionId: qid, mime: im.mime, blob: im.blob, url: im.url ?? null }));
    const now = Date.now();
    const q: Question = {
      id: qid,
      examId: exam.id,
      institutionId: exam.institutionId,
      year: exam.year,
      number: draft.number,
      stem: draft.stem.trim(),
      options,
      correct: draft.annulled ? null : draft.correct,
      annulled: draft.annulled,
      area: draft.area,
      topic: draft.topic,
      subtopic: original?.subtopic ?? null,
      difficulty: draft.difficulty,
      origin: isDemo ? 'demonstracao' : origin,
      reference: isDemo ? original!.reference : buildReference(i, b, m, draft.number),
      imageIds: images.map((x) => x.id),
      commentary: draft.explanation ?? manualCommentary(draft.commentary, original?.commentary),
      contentHash: hash,
      status: problems.length === 0 ? 'publicada' : 'rascunho',
      createdAt: original?.createdAt ?? now,
      updatedAt: now,
    };
    const removed = (original?.imageIds ?? []).filter((x) => !q.imageIds.includes(x));
    if (removed.length) await db.images.bulkDelete(removed);
    if (images.length) await db.images.bulkPut(images);
    await upsertQuestions([q]);
    setOriginal(q);
    setMsg({
      tone: problems.length ? 'warn' : 'ok',
      text: problems.length ? `Salva como rascunho (${problems.join(', ')}).` : `Questão publicada.${near && !near.exact ? ' Atenção: há uma questão parecida no banco.' : ''}`,
    });
    if (isNew) nav(`/admin/questao/${qid}`, { replace: true });
  };

  return (
    <Page title={isNew ? 'Nova questão' : 'Editar questão'} back="/admin">
      {isDemo && <Notice className="mb-3">Questão de demonstração (autoral, não oficial). Edições ficam apenas neste aparelho.</Notice>}
      <SectionTitle>Prova</SectionTitle>
      <Segmented
        value={examMode}
        onChange={setExamMode}
        options={[
          { value: 'existente', label: 'Prova cadastrada' },
          { value: 'nova', label: 'Nova prova' },
        ]}
      />
      <div className="mt-3">
        {examMode === 'existente' ? (
          <Field label="Prova">
            <select className={inputCls} value={examId} onChange={(e) => setExamId(e.target.value)}>
              <option value="">Selecione…</option>
              {(exams ?? []).map((e) => (
                <option key={e.id} value={e.id}>
                  {inst.get(e.institutionId)?.shortName} {e.year} — {e.processName}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <ExamMetaForm meta={meta} onChange={setMeta} />
        )}
      </div>
      <SectionTitle>Questão</SectionTitle>
      <DraftEditorSingle draft={draft} setDraft={setDraft} />
      {msg && (
        <Notice tone={msg.tone} className="mt-3">
          {msg.text}
        </Notice>
      )}
      <div className="pb-safe sticky bottom-16 mt-4 grid grid-cols-3 gap-2 bg-bg py-3">
        {!isNew && (
          <Button
            variant="danger"
            onClick={async () => {
              if (!confirm('Remover esta questão do banco? Se ela já foi respondida, será apenas despublicada para preservar seu histórico.')) return;
              const r = await deleteQuestion(original!.id);
              setMsg({ tone: 'ok', text: r === 'apagada' ? 'Questão apagada.' : 'Questão despublicada (há respostas registradas).' });
              if (r === 'apagada') nav('/admin', { replace: true });
            }}
          >
            Remover
          </Button>
        )}
        {!isNew && (
          <Button variant="secondary" onClick={() => clearFlag(original!.id).then(() => setMsg({ tone: 'ok', text: 'Sinalização removida.' }))}>
            Limpar sinalização
          </Button>
        )}
        <Button className={isNew ? 'col-span-3' : ''} onClick={save}>
          Salvar
        </Button>
      </div>
    </Page>
  );
}

/** Mesmo cartão de edição usado na importação. */
function DraftEditorSingle({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  return <DraftCard d={draft} onChange={setDraft} startOpen />;
}
