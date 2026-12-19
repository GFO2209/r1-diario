import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { exportBackup, regenerateTodayDaily, saveSettings } from '../data/repo';
import { areaLabel } from '../domain/catalog';
import { distributionSum } from '../domain/quotas';
import type { Settings } from '../domain/types';
import { downloadReminderIcs, isIos, isStandalone, notificationsSupported, requestNotificationPermission } from '../pwa/reminders';
import { useAuth } from '../sync/auth';
import { Button, Field, inputCls, List, Notice, Page, Row, SectionTitle, Segmented, Sheet, Toggle } from '../ui/components';
import { IconCloud, IconRight, IconUpload } from '../ui/icons';
import { useInstitutionMap, useSettings } from '../ui/hooks';
import { AreaDistributionEditor, DailyCountPicker, InstitutionPicker, YearRange } from '../ui/settingsWidgets';
import { applyTheme } from '../ui/theme';

type SheetName = null | 'inst' | 'count' | 'areas' | 'period';

export default function Perfil() {
  const s = useSettings();
  const inst = useInstitutionMap();
  const auth = useAuth();
  const nav = useNavigate();
  const [sheet, setSheet] = useState<SheetName>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!s) return null;

  const update = async (patch: Partial<Settings>, regen = false) => {
    await saveSettings(patch);
    if (regen) {
      try {
        await regenerateTodayDaily();
        setNote('Simulado de hoje atualizado com as novas configurações.');
      } catch {
        setNote('As mudanças valem a partir do próximo simulado (o de hoje já foi iniciado).');
      }
    }
  };
  const openSheet = (n: SheetName) => {
    setDraft({ ...s });
    setSheet(n);
  };
  const saveDraft = async () => {
    if (!draft) return;
    await update(
      {
        institutionIds: draft.institutionIds,
        dailyCount: draft.dailyCount,
        areas: draft.areas,
        distributionMode: draft.distributionMode,
        distribution: draft.distribution,
        yearFrom: draft.yearFrom,
        yearTo: draft.yearTo,
      },
      true,
    );
    setSheet(null);
  };
  const draftValid =
    !!draft &&
    draft.institutionIds.length > 0 &&
    draft.areas.length > 0 &&
    (draft.distributionMode === 'auto' || distributionSum(draft.distribution, draft.areas) === 100) &&
    !(draft.yearFrom !== null && draft.yearTo !== null && draft.yearFrom > draft.yearTo);

  const instNames = s.institutionIds.map((id) => inst.get(id)?.shortName ?? id);
  const enableReminder = async (v: boolean) => {
    if (v && notificationsSupported()) {
      const p = await requestNotificationPermission();
      if (p !== 'granted') setNote('Permissão de notificação negada. Use o lembrete no calendário.');
    }
    await update({ reminderEnabled: v });
  };

  return (
    <Page title="Perfil">
      {note && (
        <Notice tone="ok" className="mb-3">
          {note}
        </Notice>
      )}

      <SectionTitle>Conta</SectionTitle>
      <List>
        <Row to="/conta" right={<IconRight size={18} className="text-faint" />}>
          <div className="flex items-center gap-2 text-[15px]">
            <IconCloud size={18} /> {auth.session ? auth.email : auth.configured ? 'Entrar para sincronizar' : 'Modo local (sem conta)'}
          </div>
          <div className="text-[12px] text-faint">
            {auth.session
              ? auth.pending
                ? `${auth.pending} alteração(ões) aguardando envio`
                : auth.lastSync?.error
                  ? `Erro na última sincronização: ${auth.lastSync.error}`
                  : auth.lastSync
                    ? `Sincronizado ${new Date(auth.lastSync.at).toLocaleString('pt-BR')}`
                    : 'Sincronizando…'
              : auth.configured
                ? 'Seus dados ficam só neste aparelho até você entrar.'
                : 'Servidor não configurado: os dados ficam só neste aparelho.'}
          </div>
        </Row>
      </List>

      <SectionTitle>Estudo</SectionTitle>
      <List>
        <Row onClick={() => openSheet('inst')} right={<IconRight size={18} className="text-faint" />}>
          <div className="text-[15px]">Instituições e processos</div>
          <div className="truncate text-[12px] text-faint">{instNames.length ? instNames.join(', ') : 'Nenhuma'}</div>
        </Row>
        <Row onClick={() => openSheet('count')} right={<span className="text-[15px] text-muted">{s.dailyCount}</span>}>
          <div className="text-[15px]">Questões por dia</div>
        </Row>
        <Row onClick={() => openSheet('areas')} right={<IconRight size={18} className="text-faint" />}>
          <div className="text-[15px]">Áreas e distribuição</div>
          <div className="truncate text-[12px] text-faint">
            {s.distributionMode === 'auto' ? 'Equilibrada: ' : 'Personalizada: '}
            {s.areas.map((a) => `${areaLabel(a, true)} ${s.distribution[a]}%`).join(' · ')}
          </div>
        </Row>
        <Row onClick={() => openSheet('period')} right={<IconRight size={18} className="text-faint" />}>
          <div className="text-[15px]">Período das provas</div>
          <div className="text-[12px] text-faint">{s.yearFrom || s.yearTo ? `${s.yearFrom ?? 'início'} a ${s.yearTo ?? 'hoje'}` : 'Todos os anos'}</div>
        </Row>
      </List>
      <div className="mt-3 rounded-2xl border border-line bg-surface px-4 py-3">
        <div className="mb-2 text-[15px]">Dificuldade</div>
        <Segmented
          size="sm"
          value={s.difficultyPreference}
          onChange={(v) => update({ difficultyPreference: v }, true)}
          options={[
            { value: 'mais_faceis', label: 'Mais fáceis' },
            { value: 'equilibrada', label: 'Equilibrada' },
            { value: 'mais_dificeis', label: 'Mais difíceis' },
          ]}
        />
        <p className="mt-2 text-[12px] text-faint">Aplica-se às questões com dificuldade cadastrada.</p>
        <div className="mt-2 divide-y divide-line">
          <Toggle checked={s.includeDemo} onChange={(v) => update({ includeDemo: v }, true)} label="Usar questões de demonstração" hint="Questões autorais (não oficiais), sempre identificadas." />
        </div>
      </div>

      <SectionTitle>Revisão de erros</SectionTitle>
      <div className="divide-y divide-line rounded-2xl border border-line bg-surface px-4">
        <Toggle checked={s.srsEnabled} onChange={(v) => update({ srsEnabled: v }, true)} label="Repetição espaçada" hint="Questões erradas voltam no simulado diário em intervalos crescentes." />
        <label className={`flex items-center justify-between gap-4 py-3 ${s.srsEnabled ? '' : 'opacity-50'}`}>
          <span className="text-[15px]">Máximo de revisões no simulado diário</span>
          <select disabled={!s.srsEnabled} className={`${inputCls} w-24`} value={s.srsMaxShare} onChange={(e) => update({ srsMaxShare: Number(e.target.value) }, true)}>
            {[0.1, 0.2, 0.3, 0.4, 0.5].map((v) => (
              <option key={v} value={v}>
                {v * 100}%
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-4 py-3">
          <span>
            <span className="block text-[15px]">Evitar repetir questões resolvidas há menos de</span>
          </span>
          <select className={`${inputCls} w-28`} value={s.avoidRecentDays} onChange={(e) => update({ avoidRecentDays: Number(e.target.value) }, true)}>
            {[7, 14, 30, 60, 90, 180].map((v) => (
              <option key={v} value={v}>
                {v} dias
              </option>
            ))}
          </select>
        </label>
      </div>

      <SectionTitle>Simulado</SectionTitle>
      <div className="divide-y divide-line rounded-2xl border border-line bg-surface px-4">
        <Toggle checked={s.timerEnabled} onChange={(v) => update({ timerEnabled: v })} label="Mostrar cronômetro" hint="O tempo é sempre registrado para as estatísticas." />
        <Toggle checked={s.autoExplainWrong} onChange={(v) => update({ autoExplainWrong: v })} label="Gerar explicação por IA ao abrir uma questão errada" hint="Requer servidor configurado e conta conectada." />
      </div>

      <SectionTitle>Lembrete diário</SectionTitle>
      <div className="rounded-2xl border border-line bg-surface px-4 pb-4">
        <Toggle checked={s.reminderEnabled} onChange={enableReminder} label="Notificação no horário escolhido" hint="Funciona com o app aberto ou recém-usado. Para avisos garantidos com o app fechado, use o calendário." />
        <Field label="Horário preferido">
          <input type="time" className={inputCls} value={s.reminderTime} onChange={(e) => update({ reminderTime: e.target.value || '07:00' })} />
        </Field>
        <Button variant="secondary" block className="mt-3" onClick={() => downloadReminderIcs(s.reminderTime)}>
          Adicionar lembrete diário ao calendário
        </Button>
        {isIos() && !isStandalone() && (
          <Notice className="mt-3">
            No iPhone, notificações só funcionam com o app instalado: toque em Compartilhar e depois em “Adicionar à Tela de Início”.
          </Notice>
        )}
      </div>

      <SectionTitle>Aparência</SectionTitle>
      <Segmented
        value={s.theme}
        onChange={(v) => {
          applyTheme(v); // aplica na hora; a gravação no IndexedDB vem em seguida
          void update({ theme: v });
        }}
        options={[
          { value: 'system', label: 'Automático' },
          { value: 'light', label: 'Claro' },
          { value: 'dark', label: 'Escuro' },
        ]}
      />

      <SectionTitle>Banco de questões</SectionTitle>
      <List>
        <Row to="/admin" right={<IconRight size={18} className="text-faint" />}>
          <div className="flex items-center gap-2 text-[15px]">
            <IconUpload size={18} /> Importar e gerenciar provas
          </div>
          <div className="text-[12px] text-faint">PDF, JSON, CSV ou cadastro manual, com revisão antes de publicar</div>
        </Row>
      </List>

      <SectionTitle>Dados</SectionTitle>
      <List>
        <Row
          onClick={async () => {
            const data = await exportBackup();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `backup-r1-diario-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
          }}
        >
          <div className="text-[15px]">Exportar backup (JSON)</div>
          <div className="text-[12px] text-faint">Configurações, histórico, caderno de erros e banco local</div>
        </Row>
        <Row onClick={() => update({ onboarded: false }).then(() => nav('/bem-vindo'))}>
          <div className="text-[15px]">Refazer configuração inicial</div>
        </Row>
      </List>

      <p className="mt-6 px-1 text-[12px] leading-relaxed text-faint">
        Sobre as questões: o app não inclui provas de terceiros sem autorização e não faz raspagem de sites. As questões vêm de arquivos que você importa (provas oficiais públicas ou
        material autorizado), e cada uma registra instituição, processo, banca, ano e fonte. Questões sem origem confirmada nunca são apresentadas como oficiais.
      </p>

      <Sheet open={sheet === 'inst'} onClose={() => setSheet(null)} title="Instituições e processos">
        {draft && <InstitutionPicker value={draft.institutionIds} onChange={(ids) => setDraft({ ...draft, institutionIds: ids })} />}
        <Button block className="mt-4" disabled={!draftValid} onClick={saveDraft}>
          Salvar
        </Button>
      </Sheet>
      <Sheet open={sheet === 'count'} onClose={() => setSheet(null)} title="Questões por dia">
        {draft && <DailyCountPicker value={draft.dailyCount} onChange={(n) => setDraft({ ...draft, dailyCount: n })} />}
        <Button block className="mt-4" disabled={!draftValid} onClick={saveDraft}>
          Salvar
        </Button>
      </Sheet>
      <Sheet open={sheet === 'areas'} onClose={() => setSheet(null)} title="Áreas e distribuição">
        {draft && (
          <AreaDistributionEditor
            areas={draft.areas}
            mode={draft.distributionMode}
            distribution={draft.distribution}
            dailyCount={draft.dailyCount}
            onChange={(v) => setDraft({ ...draft, areas: v.areas, distributionMode: v.mode, distribution: v.distribution })}
          />
        )}
        <Button block className="mt-4" disabled={!draftValid} onClick={saveDraft}>
          Salvar
        </Button>
      </Sheet>
      <Sheet open={sheet === 'period'} onClose={() => setSheet(null)} title="Período das provas">
        {draft && <YearRange from={draft.yearFrom} to={draft.yearTo} onChange={(a, b) => setDraft({ ...draft, yearFrom: a, yearTo: b })} />}
        {draft && draft.yearFrom !== null && draft.yearTo !== null && draft.yearFrom > draft.yearTo && (
          <Notice tone="bad" className="mt-2">
            O ano inicial é maior que o final.
          </Notice>
        )}
        <Button block className="mt-4" disabled={!draftValid} onClick={saveDraft}>
          Salvar
        </Button>
      </Sheet>
      <div className="mt-8 text-center text-[12px] text-faint">
        <Link to="/admin">Painel do banco</Link> · versão 0.1.0
      </div>
    </Page>
  );
}
