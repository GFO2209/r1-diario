import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { filtersFromSettings, getSettings, regenerateTodayDaily, saveSettings } from '../data/repo';
import { distributionSum } from '../domain/quotas';
import { matchesFilters } from '../domain/selection';
import type { Settings } from '../domain/types';
import { Button, Notice, Progress, Segmented, Toggle } from '../ui/components';
import { AreaDistributionEditor, DailyCountPicker, InstitutionPicker, YearRange } from '../ui/settingsWidgets';
import { IconLeft } from '../ui/icons';
import { backendConfigured } from '../sync/supabase';

const STEPS = ['Boas-vindas', 'Instituições', 'Questões por dia', 'Áreas', 'Preferências', 'Pronto'];

export default function Onboarding() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    getSettings().then(setS);
  }, []);
  const available = useLiveQuery(async () => {
    if (!s) return null;
    const qs = await db.questions.where('status').equals('publicada').toArray();
    const f = filtersFromSettings(s);
    return {
      official: qs.filter((q) => q.origin !== 'demonstracao' && matchesFilters(q, { ...f, includeDemo: false })).length,
      demo: qs.filter((q) => q.origin === 'demonstracao').length,
    };
  }, [s]);
  if (!s) return null;
  const set = (p: Partial<Settings>) => setS({ ...s, ...p });

  const sum = distributionSum(s.distribution, s.areas);
  const yearsInvalid = s.yearFrom !== null && s.yearTo !== null && s.yearFrom > s.yearTo;
  const canNext =
    (step !== 1 || s.institutionIds.length > 0) &&
    (step !== 2 || s.dailyCount >= 1) &&
    (step !== 3 || (s.areas.length > 0 && (s.distributionMode === 'auto' || sum === 100))) &&
    (step !== 4 || !yearsInvalid);

  const finish = async () => {
    await saveSettings({ ...s, onboarded: true });
    try {
      await regenerateTodayDaily();
    } catch {
      /* simulado de hoje já iniciado: mantém */
    }
    nav('/', { replace: true });
  };

  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-xl flex-col px-5">
      <div className="flex h-14 items-center gap-3">
        {step > 0 ? (
          <button aria-label="Voltar" className="-ml-2 rounded-lg p-2 hover:bg-surface-2" onClick={() => setStep(step - 1)}>
            <IconLeft />
          </button>
        ) : (
          <span className="w-6" />
        )}
        <Progress value={step / (STEPS.length - 1)} className="flex-1" />
        <span className="w-10 text-right text-[12px] text-faint tabular-nums">
          {step + 1}/{STEPS.length}
        </span>
      </div>

      <div className="flex-1 pb-6">
        {step === 0 && (
          <div className="pt-8">
            <div className="mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-accent text-xl font-bold text-accent-ink">R1</div>
            <h1 className="text-3xl font-semibold tracking-tight">Seu treino diário para a residência</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Todos os dias o app monta um simulado com questões das provas das instituições que você escolher, respeitando as áreas e a quantidade que você definir.
              Depois, mostra seus erros, explica cada alternativa e acompanha sua evolução.
            </p>
            <ul className="mt-6 space-y-3 text-[15px]">
              <li>• Questões identificadas por instituição, processo seletivo, banca e ano.</li>
              <li>• Nada é inventado: questões sem origem confirmada nunca aparecem como oficiais.</li>
              <li>• Funciona offline; com uma conta, sincroniza entre aparelhos.</li>
            </ul>
          </div>
        )}

        {step === 1 && (
          <div className="pt-4">
            <h1 className="text-2xl font-semibold">Quais provas você vai fazer?</h1>
            <p className="mb-4 mt-1 text-[15px] text-muted">Escolha as instituições e processos seletivos. Você pode mudar depois no Perfil.</p>
            <InstitutionPicker value={s.institutionIds} onChange={(ids) => set({ institutionIds: ids })} />
          </div>
        )}

        {step === 2 && (
          <div className="pt-4">
            <h1 className="text-2xl font-semibold">Quantas questões por dia?</h1>
            <p className="mb-5 mt-1 text-[15px] text-muted">Constância vale mais que volume. Comece com uma meta que caiba na sua rotina.</p>
            <DailyCountPicker value={s.dailyCount} onChange={(n) => set({ dailyCount: n })} />
            <p className="mt-4 text-[13px] text-faint">Tempo estimado: cerca de {Math.round(s.dailyCount * 3)} minutos (3 min por questão até termos sua média).</p>
          </div>
        )}

        {step === 3 && (
          <div className="pt-4">
            <h1 className="text-2xl font-semibold">Áreas e distribuição</h1>
            <p className="mb-4 mt-1 text-[15px] text-muted">Escolha as grandes áreas e quanto do simulado cada uma deve ocupar.</p>
            <AreaDistributionEditor
              areas={s.areas}
              mode={s.distributionMode}
              distribution={s.distribution}
              dailyCount={s.dailyCount}
              onChange={(v) => set({ areas: v.areas, distributionMode: v.mode, distribution: v.distribution })}
            />
          </div>
        )}

        {step === 4 && (
          <div className="pt-4">
            <h1 className="text-2xl font-semibold">Preferências</h1>
            <p className="mb-4 mt-1 text-[15px] text-muted">Período das provas, dificuldade e revisão.</p>
            <YearRange from={s.yearFrom} to={s.yearTo} onChange={(a, b) => set({ yearFrom: a, yearTo: b })} />
            {yearsInvalid && <Notice tone="bad" className="mt-2">O ano inicial é maior que o final.</Notice>}
            <div className="mt-5">
              <div className="mb-2 text-[13px] font-medium text-muted">Dificuldade</div>
              <Segmented
                value={s.difficultyPreference}
                onChange={(v) => set({ difficultyPreference: v })}
                options={[
                  { value: 'mais_faceis', label: 'Mais fáceis' },
                  { value: 'equilibrada', label: 'Equilibrada' },
                  { value: 'mais_dificeis', label: 'Mais difíceis' },
                ]}
              />
            </div>
            <div className="mt-4 divide-y divide-line">
              <Toggle checked={s.srsEnabled} onChange={(v) => set({ srsEnabled: v })} label="Repetir questões que errei" hint="Revisão espaçada: as erradas voltam em intervalos crescentes." />
              <Toggle checked={s.timerEnabled} onChange={(v) => set({ timerEnabled: v })} label="Mostrar cronômetro" hint="O tempo é medido mesmo com o cronômetro oculto." />
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="pt-4">
            <h1 className="text-2xl font-semibold">Tudo pronto</h1>
            <p className="mt-1 text-[15px] text-muted">
              {s.dailyCount} questões por dia · {s.institutionIds.length} instituição(ões) · {s.areas.length} área(s)
            </p>
            {available && available.official === 0 ? (
              <Notice tone="warn" className="mt-5">
                <p className="font-medium">Ainda não há questões cadastradas para as instituições e o período escolhidos.</p>
                <p className="mt-1">
                  O banco começa vazio porque o app não copia provas sem autorização. Importe provas oficiais (PDF, JSON ou CSV) em Perfil → Banco de questões, ou ative as
                  questões de demonstração abaixo para conhecer o app.
                </p>
              </Notice>
            ) : (
              available && (
                <Notice tone="ok" className="mt-5">
                  {available.official} questão(ões) disponíveis com os seus filtros.
                </Notice>
              )
            )}
            <div className="mt-4">
              <Toggle
                checked={s.includeDemo}
                onChange={(v) => set({ includeDemo: v })}
                label={`Usar questões de demonstração (${available?.demo ?? 0})`}
                hint="Questões autorais, escritas para demonstrar o app. Não são de provas e aparecem sempre marcadas como “Demonstração”."
              />
            </div>
          </div>
        )}
      </div>

      <div className="pb-safe sticky bottom-0 bg-bg pb-4 pt-2">
        {step < STEPS.length - 1 ? (
          <Button block size="lg" disabled={!canNext} onClick={() => setStep(step + 1)}>
            {step === 0 ? 'Começar' : 'Continuar'}
          </Button>
        ) : (
          <Button block size="lg" onClick={finish}>
            Ir para o início
          </Button>
        )}
        {step === 0 && backendConfigured && (
          <Button block variant="ghost" className="mt-2" onClick={() => nav('/conta')}>
            Já tenho conta: entrar
          </Button>
        )}
        {step === 1 && s.institutionIds.length === 0 && <p className="mt-2 text-center text-[13px] text-faint">Selecione pelo menos uma.</p>}
      </div>
    </div>
  );
}

