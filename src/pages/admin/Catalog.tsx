import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, enqueue } from '../../data/db';
import { saveSettings, upsertExam } from '../../data/repo';
import type { Exam } from '../../domain/types';
import { examFromMeta, type ExamMeta } from '../../importer/drafts';
import { Badge, Button, List, Notice, Page, Row, Segmented, Sheet } from '../../ui/components';
import { useBoardMap, useInstitutionMap } from '../../ui/hooks';
import { ExamMetaForm, metaProblems, SOURCE_LABEL } from './shared';

export default function Catalog() {
  const [tab, setTab] = useState<'provas' | 'instituicoes' | 'bancas'>('provas');
  return (
    <Page title="Provas, instituições e bancas" back="/admin">
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'provas', label: 'Provas' },
          { value: 'instituicoes', label: 'Instituições' },
          { value: 'bancas', label: 'Bancas' },
        ]}
      />
      <div className="mt-4">{tab === 'provas' ? <Exams /> : tab === 'instituicoes' ? <Institutions /> : <Boards />}</div>
    </Page>
  );
}

function Exams() {
  const inst = useInstitutionMap();
  const boards = useBoardMap();
  const data = useLiveQuery(async () => {
    const exams = await db.exams.toArray();
    const counts = new Map<string, number>();
    await db.questions.each((q) => counts.set(q.examId, (counts.get(q.examId) ?? 0) + 1));
    return exams.sort((a, b) => b.year - a.year).map((e) => ({ e, n: counts.get(e.id) ?? 0 }));
  }, []);
  const [edit, setEdit] = useState<{ exam: Exam; meta: ExamMeta } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!data) return null;
  if (data.length === 0) return <Notice>Nenhuma prova cadastrada ainda.</Notice>;
  return (
    <>
      <List>
        {data.map(({ e, n }) => (
          <Row
            key={e.id}
            onClick={() =>
              e.sourceType !== 'demonstracao' &&
              setEdit({
                exam: e,
                meta: {
                  institutionId: e.institutionId,
                  boardId: e.boardId,
                  processName: e.processName,
                  year: e.year,
                  examType: e.examType,
                  sourceType: e.sourceType as ExamMeta['sourceType'],
                  sourceUrl: e.sourceUrl,
                  sourceNote: e.sourceNote,
                  answerKeyStatus: e.answerKeyStatus,
                  originConfirmed: e.sourceType === 'oficial_publica' || e.sourceType === 'material_autorizado',
                  defaultArea: null,
                },
              })
            }
            right={<span className="text-[13px] text-muted tabular-nums">{n} q.</span>}
          >
            <div className="text-[15px]">
              {inst.get(e.institutionId)?.shortName ?? e.institutionId} {e.year}
              {e.sourceType === 'demonstracao' && (
                <>
                  {' '}
                  <Badge tone="accent">Demonstração</Badge>
                </>
              )}
            </div>
            <div className="text-[12px] text-faint">
              {e.processName}
              {e.boardId ? ` · Banca: ${boards.get(e.boardId)?.name ?? e.boardId}` : ' · Banca não informada'} · gabarito {e.answerKeyStatus}
            </div>
            <div className="text-[12px] text-faint">{e.sourceType === 'demonstracao' ? 'Questões autorais de demonstração' : SOURCE_LABEL[e.sourceType]}</div>
          </Row>
        ))}
      </List>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Editar prova">
        {edit && (
          <>
            <ExamMetaForm meta={edit.meta} onChange={(m) => setEdit({ ...edit, meta: m })} />
            {err && (
              <Notice tone="bad" className="mt-2">
                {err}
              </Notice>
            )}
            <p className="mt-2 text-[12px] text-faint">Alterar instituição ou ano atualiza também as questões desta prova.</p>
            <Button
              block
              className="mt-3"
              onClick={async () => {
                const p = metaProblems(edit.meta);
                if (p.length) return setErr(p[0]);
                const m = edit.meta;
                const exam: Exam = examFromMeta(m, edit.exam);
                await upsertExam(exam);
                const qs = await db.questions.where('examId').equals(exam.id).toArray();
                const official = m.originConfirmed && (m.sourceType === 'oficial_publica' || m.sourceType === 'material_autorizado');
                const changed = qs.map((q) => ({
                  ...q,
                  institutionId: exam.institutionId,
                  year: exam.year,
                  origin: q.origin === 'oficial' && !official ? ('nao_confirmada' as const) : q.origin,
                  updatedAt: Date.now(),
                }));
                await db.questions.bulkPut(changed);
                for (const q of changed) await enqueue('catalog:questions', q.id, q);
                setErr(null);
                setEdit(null);
              }}
            >
              Salvar
            </Button>
          </>
        )}
      </Sheet>
    </>
  );
}

function Institutions() {
  const list = useLiveQuery(() => db.institutions.toArray(), []);
  const used = useLiveQuery(async () => new Set((await db.exams.toArray()).map((e) => e.institutionId)), []);
  if (!list) return null;
  return (
    <>
      <p className="mb-3 text-[13px] text-muted">
        Novas instituições podem ser adicionadas em Perfil → Instituições e processos. ICC e SAFE estão cadastradas pela sigla; complete o nome por extenso quando confirmar a instituição.
      </p>
      <List>
        {list
          .filter((i) => i.id !== 'demo')
          .sort((a, b) => a.shortName.localeCompare(b.shortName))
          .map((i) => (
            <Row
              key={i.id}
              right={
                i.custom && !used?.has(i.id) ? (
                  <button
                    className="text-[13px] text-bad"
                    onClick={async (ev) => {
                      ev.stopPropagation();
                      if (!confirm(`Remover ${i.shortName}?`)) return;
                      await db.institutions.delete(i.id);
                      const s = await db.settings.get('me');
                      if (s?.institutionIds.includes(i.id)) await saveSettings({ institutionIds: s.institutionIds.filter((x) => x !== i.id) });
                    }}
                  >
                    Remover
                  </button>
                ) : undefined
              }
            >
              <div className="text-[15px]">
                {i.shortName} {i.uf && <span className="text-[12px] text-faint">{i.uf}</span>}
              </div>
              <div className="text-[12px] text-faint">
                {i.name} · {i.region}
              </div>
              {i.note && <div className="text-[12px] text-warn">{i.note}</div>}
            </Row>
          ))}
      </List>
    </>
  );
}

function Boards() {
  const list = useLiveQuery(() => db.boards.toArray(), []);
  if (!list) return null;
  return (
    <>
      <p className="mb-3 text-[13px] text-muted">A banca é registrada em cada prova, porque a mesma instituição pode trocar de banca entre os anos. Novas bancas podem ser adicionadas no formulário da prova.</p>
      <List>
        {list
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((b) => (
            <Row key={b.id}>
              <div className="text-[15px]">{b.name}</div>
              {b.fullName && <div className="text-[12px] text-faint">{b.fullName}</div>}
            </Row>
          ))}
      </List>
    </>
  );
}
