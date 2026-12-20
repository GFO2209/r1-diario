import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../data/db';
import { areaLabel } from '../../domain/catalog';
import { useAuth } from '../../sync/auth';
import { Badge, Card, List, Notice, Page, Row, SectionTitle, Stat } from '../../ui/components';
import { IconPlus, IconRight, IconUpload } from '../../ui/icons';
import { useInstitutionMap } from '../../ui/hooks';
import { FLAG_REASONS } from '../../ui/question';

export default function Admin() {
  const auth = useAuth();
  const inst = useInstitutionMap();
  const stats = useLiveQuery(async () => {
    const qs = await db.questions.toArray();
    return {
      published: qs.filter((q) => q.status === 'publicada' && q.origin !== 'demonstracao').length,
      official: qs.filter((q) => q.status === 'publicada' && q.origin === 'oficial').length,
      unconfirmed: qs.filter((q) => q.status === 'publicada' && (q.origin === 'nao_confirmada' || q.origin === 'adaptada')).length,
      drafts: qs.filter((q) => q.status === 'rascunho'),
      exams: await db.exams.filter((e) => e.sourceType !== 'demonstracao').count(),
    };
  }, []);
  const flagged = useLiveQuery(async () => {
    const marks = (await db.marks.toArray()).filter((m) => m.flag);
    const qs = await db.questions.bulkGet(marks.map((m) => m.questionId));
    return marks.map((m, i) => ({ m, q: qs[i] })).filter((x) => x.q);
  }, []);

  return (
    <Page title="Banco de questões" back="/perfil">
      {auth.session && !auth.isAdmin && (
        <Notice className="mb-3">Questões importadas aqui ficam apenas neste aparelho. Para publicá-las para todos os usuários do servidor, a conta precisa ser de administrador.</Notice>
      )}
      {!auth.session && <Notice className="mb-3">Modo local: o banco fica neste aparelho. Com servidor e conta de administrador, as questões publicadas são compartilhadas.</Notice>}

      {stats && (
        <Card>
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Publicadas" value={stats.published} />
            <Stat label="Provas" value={stats.exams} />
            <Stat label="Rascunhos" value={stats.drafts.length} />
          </div>
          <p className="mt-3 text-[12px] text-faint">
            {stats.official} com origem oficial confirmada · {stats.unconfirmed} adaptadas ou sem origem confirmada. Questões de demonstração não entram nesta contagem.
          </p>
        </Card>
      )}

      <SectionTitle>Adicionar questões</SectionTitle>
      <List>
        <Row to="/admin/importar-pdf" right={<IconRight size={18} className="text-faint" />}>
          <div className="flex items-center gap-2 text-[15px]">
            <IconUpload size={18} /> Importar prova em PDF
          </div>
          <div className="text-[12px] text-faint">Extrai enunciados, alternativas, imagens e gabarito automaticamente, com revisão manual</div>
        </Row>
        <Row to="/admin/importar-arquivo" right={<IconRight size={18} className="text-faint" />}>
          <div className="flex items-center gap-2 text-[15px]">
            <IconUpload size={18} /> Importar JSON ou CSV
          </div>
          <div className="text-[12px] text-faint">Inclui prova preparada por IA de chat, já com gabarito e explicações</div>
        </Row>
        <Row to="/admin/questao/nova" right={<IconRight size={18} className="text-faint" />}>
          <div className="flex items-center gap-2 text-[15px]">
            <IconPlus size={18} /> Cadastrar questão manualmente
          </div>
        </Row>
        <Row to="/admin/catalogo" right={<IconRight size={18} className="text-faint" />}>
          <div className="text-[15px]">Provas, instituições e bancas</div>
          <div className="text-[12px] text-faint">Fonte, gabarito e dados de cada prova</div>
        </Row>
      </List>

      {stats && stats.drafts.length > 0 && (
        <>
          <SectionTitle>Rascunhos (não entram nos simulados)</SectionTitle>
          <List>
            {stats.drafts.slice(0, 50).map((q) => (
              <Row key={q.id} to={`/admin/questao/${q.id}`} right={<IconRight size={18} className="text-faint" />}>
                <div className="line-clamp-1 text-[14px]">{q.stem || '(sem enunciado)'}</div>
                <div className="text-[12px] text-faint">
                  {inst.get(q.institutionId)?.shortName} {q.year} · Q{q.number ?? '—'} · {areaLabel(q.area, true)}
                  {!q.correct && !q.annulled ? ' · sem gabarito' : ''}
                </div>
              </Row>
            ))}
          </List>
        </>
      )}

      {flagged && flagged.length > 0 && (
        <>
          <SectionTitle>Questões sinalizadas</SectionTitle>
          <List>
            {flagged.map(({ m, q }) => (
              <Row key={m.questionId} to={`/admin/questao/${m.questionId}`} right={<Badge tone="bad">{FLAG_REASONS.find((r) => r.value === m.flag!.reason)?.label}</Badge>}>
                <div className="line-clamp-1 text-[14px]">{q!.stem}</div>
                <div className="text-[12px] text-faint">{m.flag!.note || 'sem detalhes'}</div>
              </Row>
            ))}
          </List>
        </>
      )}

      <p className="mt-6 px-1 text-[12px] leading-relaxed text-faint">
        Use apenas provas publicadas oficialmente pelas instituições/bancas ou material com autorização de uso. O app não faz raspagem de sites. Cada questão guarda instituição, banca,
        processo, ano e fonte; sem confirmação de origem, ela é marcada como “origem não confirmada”.
      </p>
    </Page>
  );
}
