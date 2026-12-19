import { describe, expect, it } from 'vitest';
import { DEFAULT_INSTITUTIONS } from '../src/domain/catalog';
import { allocateQuotas, autoDistribution, largestRemainder } from '../src/domain/quotas';
import { buildHistory, generateSelection, type SelectionContext, type SelectionRequest } from '../src/domain/selection';
import { applyReviewResult, MASTERY_STREAK } from '../src/domain/srs';
import { byArea, dailySeries, overview, summarizeSimulado, topicRanking, wilsonLower } from '../src/domain/stats';
import type { AreaId, Attempt, ReviewState, Simulado } from '../src/domain/types';
import { addDays, seededRng } from '../src/domain/util';
import { baseFilters, makeQuestion } from './helpers';

const TODAY = '2026-12-19';

function req(over: Partial<SelectionRequest> = {}): SelectionRequest {
  return {
    kind: 'diario',
    count: 10,
    filters: baseFilters(),
    distributionMode: 'auto',
    distribution: autoDistribution(['clinica', 'cirurgia', 'go', 'pediatria', 'preventiva']),
    difficultyPreference: 'equilibrada',
    srsEnabled: true,
    srsMaxShare: 0.3,
    avoidRecentDays: 30,
    ...over,
  };
}

function ctx(questions = [] as ReturnType<typeof makeQuestion>[], over: Partial<SelectionContext> = {}): SelectionContext {
  return { questions, history: new Map(), review: new Map(), institutions: DEFAULT_INSTITUTIONS, today: TODAY, rng: seededRng(42), ...over };
}

const areas: AreaId[] = ['clinica', 'cirurgia', 'go', 'pediatria', 'preventiva'];
function bank(perArea: number, extra: Partial<Parameters<typeof makeQuestion>[0]> = {}) {
  return areas.flatMap((area) => Array.from({ length: perArea }, (_, i) => makeQuestion({ area, topic: `${area}-t${i % 4}`, ...extra })));
}

describe('quotas', () => {
  it('largestRemainder soma exatamente o total', () => {
    const r = largestRemainder(20, { a: 30, b: 20, c: 20, d: 20, e: 10 });
    expect(Object.values(r).reduce((s, x) => s + x, 0)).toBe(20);
    expect(r).toEqual({ a: 6, b: 4, c: 4, d: 4, e: 2 });
  });
  it('distribuição automática soma 100', () => {
    const d = autoDistribution(['clinica', 'cirurgia', 'go']);
    expect(d.clinica + d.cirurgia + d.go).toBe(100);
    expect(d.pediatria).toBe(0);
  });
  it('redistribui vagas quando uma área não tem questões suficientes', () => {
    const r = allocateQuotas(10, { clinica: 50, pediatria: 50 }, { clinica: 20, pediatria: 2 });
    expect(r.quotas).toEqual({ clinica: 8, pediatria: 2 });
    expect(r.shortfalls).toEqual([{ area: 'pediatria', requested: 5, available: 2 }]);
  });
  it('não ultrapassa a capacidade total', () => {
    const r = allocateQuotas(30, { clinica: 1, go: 1 }, { clinica: 3, go: 4 });
    expect(r.total).toBe(7);
  });
});

describe('seleção do simulado', () => {
  it('respeita a quantidade e a distribuição por área, sem repetir', () => {
    const qs = bank(20);
    const r = generateSelection(ctx(qs), req({ count: 20, distributionMode: 'custom', distribution: { clinica: 30, cirurgia: 20, go: 20, pediatria: 20, preventiva: 10 } }));
    expect(r.questionIds).toHaveLength(20);
    expect(new Set(r.questionIds).size).toBe(20);
    expect(r.byArea).toEqual({ clinica: 6, cirurgia: 4, go: 4, pediatria: 4, preventiva: 2 });
  });

  it('filtra por instituição e período e informa lacunas', () => {
    const qs = [...bank(5, { institutionId: 'enare', year: 2022 }), ...bank(5, { institutionId: 'unifesp', year: 2015 })];
    const r = generateSelection(
      ctx(qs),
      req({ count: 10, filters: baseFilters({ institutionIds: ['enare', 'unifesp', 'iamspe'], yearFrom: 2020, yearTo: 2025 }) }),
    );
    const chosen = r.questionIds.map((id) => qs.find((q) => q.id === id)!);
    expect(chosen.every((q) => q.institutionId === 'enare' && q.year >= 2020)).toBe(true);
    // Há 25 da ENARE no período; pedido de 10 é atendido sem lacunas
    expect(r.questionIds).toHaveLength(10);
    const r2 = generateSelection(ctx(qs), req({ count: 40, filters: baseFilters({ institutionIds: ['enare', 'unifesp', 'iamspe'], yearFrom: 2020, yearTo: 2025 }) }));
    expect(r2.questionIds).toHaveLength(25);
    expect(r2.gaps.some((g) => g.startsWith('IAMSPE: ainda não há questões'))).toBe(true);
    expect(r2.gaps.some((g) => g.startsWith('UNIFESP: nenhuma questão no período'))).toBe(true);
    expect(r2.warnings[0]).toContain('apenas 25');
  });

  it('não devolve questões quando o banco está vazio (sem simulado vazio "falso")', () => {
    const r = generateSelection(ctx([]), req({ filters: baseFilters({ institutionIds: ['enare'] }) }));
    expect(r.questionIds).toHaveLength(0);
    expect(r.gaps).toContain('ENARE: ainda não há questões cadastradas.');
  });

  it('exclui anuladas, sem gabarito, rascunhos e demonstração (salvo se habilitada)', () => {
    const qs = [
      makeQuestion({ area: 'clinica', annulled: true }),
      makeQuestion({ area: 'clinica', correct: null }),
      makeQuestion({ area: 'clinica', status: 'rascunho' }),
      makeQuestion({ area: 'clinica', origin: 'demonstracao', institutionId: 'demo' }),
      makeQuestion({ area: 'clinica' }),
    ];
    const r = generateSelection(ctx(qs), req({ count: 5, filters: baseFilters({ areas: ['clinica'], institutionIds: ['enare'] }) }));
    expect(r.questionIds).toEqual([qs[4].id]);
    const r2 = generateSelection(ctx(qs), req({ count: 5, filters: baseFilters({ areas: ['clinica'], institutionIds: ['enare'], includeDemo: true }) }));
    expect(new Set(r2.questionIds)).toEqual(new Set([qs[3].id, qs[4].id]));
  });

  it('prioriza inéditas e evita resolvidas recentemente', () => {
    const qs = bank(4, {}).filter((q) => q.area === 'clinica'); // 4 questões
    const extra = Array.from({ length: 6 }, () => makeQuestion({ area: 'clinica' }));
    const all = [...qs, ...extra];
    const history = buildHistory(qs.map((q) => ({ questionId: q.id, dateKey: addDays(TODAY, -2), correct: true, answeredAt: 1 })));
    const r = generateSelection(ctx(all, { history }), req({ count: 6, filters: baseFilters({ areas: ['clinica'] }) }));
    expect(new Set(r.questionIds)).toEqual(new Set(extra.map((q) => q.id)));
    expect(r.recentRepeats).toBe(0);
    // Pedindo mais do que as inéditas, entram as recentes e o aviso aparece
    const r2 = generateSelection(ctx(all, { history }), req({ count: 8, filters: baseFilters({ areas: ['clinica'] }) }));
    expect(r2.questionIds).toHaveLength(8);
    expect(r2.recentRepeats).toBe(2);
    expect(r2.warnings.some((w) => w.includes('entraram por falta de inéditas'))).toBe(true);
  });

  it('inclui revisões vencidas até o limite configurado', () => {
    const qs = bank(10);
    const review = new Map<string, ReviewState>();
    const due = qs.filter((_, i) => i % 10 < 2); // 2 por área
    for (const q of due) {
      review.set(q.id, { questionId: q.id, wrongCount: 1, correctCount: 0, streak: 0, intervalDays: 1, ease: 2.3, dueDate: addDays(TODAY, -1), lastResult: 'errado', lastSeenAt: 0, firstWrongAt: 0, status: 'pendente', updatedAt: 0 });
    }
    const history = buildHistory(due.map((q) => ({ questionId: q.id, dateKey: addDays(TODAY, -2), correct: false, answeredAt: 1 })));
    const r = generateSelection(ctx(qs, { review, history }), req({ count: 10, srsMaxShare: 0.3 }));
    expect(r.questionIds).toHaveLength(10);
    expect(r.reviewCount).toBe(3);
    const off = generateSelection(ctx(qs, { review, history }), req({ count: 10, srsEnabled: false }));
    expect(off.reviewCount).toBe(0);
  });

  it('modo "revisar erros" usa apenas questões pendentes do caderno de erros', () => {
    const qs = bank(5);
    const review = new Map<string, ReviewState>();
    const wrong = qs.slice(0, 3);
    for (const q of wrong) review.set(q.id, { questionId: q.id, wrongCount: 2, correctCount: 0, streak: 0, intervalDays: 1, ease: 2.1, dueDate: TODAY, lastResult: 'errado', lastSeenAt: 0, firstWrongAt: 0, status: 'pendente', updatedAt: 0 });
    review.set(qs[4].id, { ...review.get(qs[0].id)!, questionId: qs[4].id, status: 'dominada' });
    const r = generateSelection(ctx(qs, { review }), req({ kind: 'erros', count: 10 }));
    expect(new Set(r.questionIds)).toEqual(new Set(wrong.map((q) => q.id)));
  });

  it('evita questões quase idênticas no mesmo simulado', () => {
    const stem = 'Paciente de 54 anos com dor torácica opressiva há duas horas, irradiada para membro superior esquerdo, sudorese e náuseas. Qual a conduta inicial mais adequada?';
    const a = makeQuestion({ area: 'clinica', stem, institutionId: 'enare' });
    const b = makeQuestion({ area: 'clinica', stem: stem.replace('54', '55'), institutionId: 'unifesp', options: a.options });
    const c = makeQuestion({ area: 'clinica' });
    const r = generateSelection(ctx([a, b, c]), req({ count: 3, filters: baseFilters({ areas: ['clinica'] }) }));
    expect(r.questionIds).toHaveLength(2);
    expect(r.questionIds.includes(a.id) && r.questionIds.includes(b.id)).toBe(false);
  });

  it('diversifica assuntos dentro da área', () => {
    const qs = [
      ...Array.from({ length: 10 }, () => makeQuestion({ area: 'clinica', topic: 'Cardiologia' })),
      ...Array.from({ length: 10 }, () => makeQuestion({ area: 'clinica', topic: 'Nefrologia' })),
      ...Array.from({ length: 10 }, () => makeQuestion({ area: 'clinica', topic: 'Pneumologia' })),
    ];
    const r = generateSelection(ctx(qs), req({ count: 6, filters: baseFilters({ areas: ['clinica'] }) }));
    const topics = r.questionIds.map((id) => qs.find((q) => q.id === id)!.topic);
    for (const t of ['Cardiologia', 'Nefrologia', 'Pneumologia']) expect(topics.filter((x) => x === t)).toHaveLength(2);
  });

  it('segue a preferência de dificuldade', () => {
    const qs = [
      ...Array.from({ length: 20 }, () => makeQuestion({ area: 'clinica', difficulty: 'facil' })),
      ...Array.from({ length: 20 }, () => makeQuestion({ area: 'clinica', difficulty: 'media' })),
      ...Array.from({ length: 20 }, () => makeQuestion({ area: 'clinica', difficulty: 'dificil' })),
    ];
    const r = generateSelection(ctx(qs), req({ count: 20, difficultyPreference: 'mais_dificeis', filters: baseFilters({ areas: ['clinica'] }) }));
    const diffs = r.questionIds.map((id) => qs.find((q) => q.id === id)!.difficulty);
    expect(diffs.filter((d) => d === 'dificil').length).toBeGreaterThanOrEqual(9);
    expect(diffs.filter((d) => d === 'facil').length).toBeLessThanOrEqual(4);
  });
});

describe('repetição espaçada', () => {
  const c = { today: TODAY, now: 1000, topicAccuracy: null };
  it('erro cria item pendente para o dia seguinte', () => {
    const s = applyReviewResult(undefined, false, c)!;
    expect(s.status).toBe('pendente');
    expect(s.dueDate).toBe(addDays(TODAY, 1));
    expect(s.wrongCount).toBe(1);
  });
  it('acerto sem erro prévio não cria item', () => {
    expect(applyReviewResult(undefined, true, c)).toBeUndefined();
  });
  it('um acerto isolado não remove do caderno de erros; só após acertos consecutivos', () => {
    let s = applyReviewResult(undefined, false, c)!;
    s = applyReviewResult(s, true, { ...c, today: addDays(TODAY, 1) })!;
    expect(s.status).toBe('pendente');
    expect(s.intervalDays).toBe(3);
    for (let i = 1; i < MASTERY_STREAK; i++) s = applyReviewResult(s, true, { ...c, today: s.dueDate })!;
    expect(s.status).toBe('dominada');
    s = applyReviewResult(s, false, c)!;
    expect(s.status).toBe('pendente');
    expect(s.streak).toBe(0);
    expect(s.wrongCount).toBe(2);
  });
  it('intervalos encurtam com mais erros e assunto difícil', () => {
    let s = applyReviewResult(undefined, false, c)!;
    s = applyReviewResult(s, false, c)!;
    s = applyReviewResult(s, false, c)!; // 3 erros
    const easy = applyReviewResult(s, true, { ...c, topicAccuracy: 0.9 })!;
    const hard = applyReviewResult(s, true, { ...c, topicAccuracy: 0.3 })!;
    expect(hard.intervalDays).toBeLessThan(easy.intervalDays + 1);
    expect(easy.intervalDays).toBeLessThan(3);
  });
});

describe('estatísticas', () => {
  const at = (i: number, over: Partial<Attempt>): Attempt => ({
    id: `s:${i}`, simuladoId: 's', questionId: `q${i}`, chosen: 'A', correct: true, timeMs: 60000, answeredAt: i, dateKey: TODAY, area: 'clinica', topic: 'Cardiologia', institutionId: 'enare', updatedAt: 0, ...over,
  });
  const attempts: Attempt[] = [
    at(1, {}),
    at(2, { correct: false, chosen: 'B' }),
    at(3, { chosen: null, correct: null, timeMs: 5000 }),
    at(4, { dateKey: addDays(TODAY, -10), area: 'go', topic: 'Pré-natal' }),
    at(5, { dateKey: addDays(TODAY, -40), correct: false, chosen: 'C', area: 'go', topic: 'Pré-natal' }),
  ];
  const sim: Simulado = {
    id: 's', kind: 'diario', title: '', dateKey: TODAY, createdAt: 0, updatedAt: 0, questionIds: ['q1', 'q2', 'q3'], answers: {}, timeSpentMs: {}, currentIndex: 0,
    status: 'finalizado', startedAt: 0, finishedAt: 10, elapsedMs: 0, timerEnabled: false, warnings: [], filters: baseFilters(),
    result: { total: 3, answered: 2, correct: 1, wrong: 1, unanswered: 1, elapsedMs: 0 },
  };
  it('calcula totais, médias ponderadas e aproveitamento', () => {
    const o = overview(attempts, [sim], TODAY);
    expect(o.totalAnswered).toBe(4); // não respondida fica fora
    expect(o.totalCorrect).toBe(2);
    expect(o.overallAccuracy).toBe(50);
    expect(o.last7).toMatchObject({ answered: 2, correct: 1 });
    expect(o.last30).toMatchObject({ answered: 3, correct: 2 });
    expect(o.avgTimePerQuestionMs).toBe(60000);
    expect(o.lastSimulado?.score).toBeCloseTo(33.333, 2); // 1 de 3 (não respondida conta como não pontuada)
    expect(o.simuladosDone).toBe(1);
  });
  it('série diária e por área', () => {
    const s = dailySeries(attempts, TODAY, 30);
    expect(s).toHaveLength(30);
    expect(s[29]).toMatchObject({ dateKey: TODAY, answered: 2, correct: 1, accuracy: 50 });
    const a = byArea(attempts);
    expect(a.find((x) => x.area === 'go')).toMatchObject({ answered: 2, correct: 1 });
  });
  it('ranking de assuntos exige amostra mínima e ordena do pior para o melhor', () => {
    const r = topicRanking(attempts, 2);
    expect(r.map((x) => x.key)).toEqual(['Cardiologia', 'Pré-natal']);
    expect(r[0].accuracy).toBe(50);
    expect(wilsonLower(5, 10)).toBeLessThan(0.5);
  });
  it('resumo do simulado', () => {
    const s = summarizeSimulado(['a', 'b', 'c'], { a: 'A', b: 'C', c: null }, () => 'A', 1000);
    expect(s).toEqual({ total: 3, answered: 2, correct: 1, wrong: 1, unanswered: 1, elapsedMs: 1000 });
  });
});
