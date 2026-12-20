import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/data/db';
import { ensureSeed, getSettings, saveSettings, toggleFavorite, upsertExam, upsertQuestions, flagQuestion } from '../src/data/repo';
import { pull, push, syncNow, type Remote } from '../src/sync/engine';
import { makeQuestion } from './helpers';

type Row = Record<string, unknown>;

class FakeRemote implements Remote {
  tables = new Map<string, Row[]>();
  images = new Map<string, Blob>();
  clock = 1_000;
  calls: string[] = [];
  constructor(public userId = 'u1', public isAdmin = false) {}
  private t(name: string) {
    if (!this.tables.has(name)) this.tables.set(name, []);
    return this.tables.get(name)!;
  }
  private stamp(r: Row): Row {
    return { ...r, updated_at: new Date(this.clock++).toISOString() };
  }
  async upsert(table: string, rows: Row[], onConflict: string) {
    this.calls.push(`upsert:${table}`);
    const keys = onConflict.split(',');
    const arr = this.t(table);
    for (const r of rows) {
      const i = arr.findIndex((x) => keys.every((k) => x[k] === r[k]));
      if (i >= 0) arr[i] = this.stamp({ ...arr[i], ...r });
      else arr.push(this.stamp(r));
    }
  }
  async insert(table: string, rows: Row[]) {
    this.calls.push(`insert:${table}`);
    this.t(table).push(...rows.map((r) => this.stamp(r)));
  }
  async remove(table: string, match: Row) {
    this.calls.push(`remove:${table}`);
    this.tables.set(table, this.t(table).filter((x) => !Object.entries(match).every(([k, v]) => x[k] === v)));
  }
  async pull(table: string, since: string | null) {
    return this.t(table)
      .filter((r) => !since || (r.updated_at as string) > since)
      .sort((a, b) => ((a.updated_at as string) < (b.updated_at as string) ? -1 : 1));
  }
  async uploadImage(path: string, blob: Blob) {
    this.images.set(path, blob);
  }
  async downloadImage(path: string) {
    return this.images.get(path) ?? null;
  }
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSeed();
});

describe('sincronização', () => {
  it('envia a fila do usuário e esvazia o outbox', async () => {
    const r = new FakeRemote();
    await db.outbox.clear();
    await saveSettings({ dailyCount: 30 });
    await toggleFavorite('q-x');
    const res = await push(r);
    expect(res.pushed).toBe(2);
    expect(await db.outbox.count()).toBe(0);
    expect((r.tables.get('user_settings')![0].data as { dailyCount: number }).dailyCount).toBe(30);
    expect(r.tables.get('user_settings')![0].user_id).toBe('u1');
    expect(r.tables.get('question_marks')![0]).toMatchObject({ question_id: 'q-x', favorite: true, user_id: 'u1' });
  });

  it('catálogo fica na fila para não administradores e é enviado por administradores', async () => {
    await db.outbox.clear();
    const q = makeQuestion({ id: crypto.randomUUID(), examId: 'e1', area: 'clinica' });
    await upsertExam({ id: 'e1', institutionId: 'usp-sp', boardId: 'fuvest', processName: 'R1', year: 2024, examType: 'R1 acesso direto', sourceType: 'arquivo_usuario', sourceUrl: null, sourceNote: null, answerKeyStatus: 'definitivo', createdAt: 1, updatedAt: 1 });
    await upsertQuestions([q]);
    const user = new FakeRemote('u1', false);
    const r1 = await push(user);
    expect(r1.skippedCatalog).toBe(2);
    expect(await db.outbox.count()).toBe(2);
    expect(user.tables.get('questions')).toBeUndefined();

    const admin = new FakeRemote('adm', true);
    const r2 = await push(admin);
    expect(r2.skippedCatalog).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect(admin.tables.get('questions')!.length).toBe(1);
    expect(admin.tables.get('exams')!.length).toBe(1);
  });

  it('relato de problema vira question_reports apenas para questões com UUID', async () => {
    await db.outbox.clear();
    const r = new FakeRemote();
    const id = crypto.randomUUID();
    await flagQuestion(id, 'gabarito_errado', 'Gabarito parece trocado');
    await flagQuestion('demo-cad', 'outro', 'x');
    await push(r);
    expect(r.tables.get('question_reports')!.length).toBe(1);
    expect(r.tables.get('question_reports')![0]).toMatchObject({ question_id: id, reason: 'gabarito_errado' });
    expect(await db.outbox.count()).toBe(0);
  });

  it('pull incremental traz dados de outro aparelho e respeita alterações locais pendentes', async () => {
    const r = new FakeRemote();
    const now = Date.now();
    await r.upsert('question_marks', [{ question_id: 'q1', favorite: true, to_review: false, flag: null, user_id: 'u1' }], 'user_id,question_id');
    await r.upsert('question_marks', [{ question_id: 'q2', favorite: true, to_review: true, flag: null, user_id: 'u1' }], 'user_id,question_id');
    await r.upsert('review_states', [{ question_id: 'q1', status: 'pendente', due_date: '2026-01-01', data: { questionId: 'q1', wrongCount: 2, correctCount: 0, streak: 0, intervalDays: 1, ease: 2.3, dueDate: '2026-01-01', lastResult: 'errado', lastSeenAt: now, firstWrongAt: now, status: 'pendente', updatedAt: now } }], 'user_id,question_id');

    // q2 foi alterada localmente e ainda não enviada: não pode ser sobrescrita
    await db.outbox.clear();
    await toggleFavorite('q2'); // local: favorito = true (novo), pendente
    await toggleFavorite('q2'); // local: favorito = false, pendente
    const n = await pull(r);
    expect(n).toBeGreaterThanOrEqual(3);
    expect((await db.marks.get('q1'))!.favorite).toBe(true);
    expect((await db.marks.get('q2'))!.favorite).toBe(false);
    expect((await db.reviews.get('q1'))!.wrongCount).toBe(2);

    // segundo pull: nada novo (cursor salvo)
    expect(await pull(r)).toBe(0);
  });

  it('simulado finalizado não volta a ficar em andamento', async () => {
    const r = new FakeRemote();
    const base = { id: 's1', kind: 'diario', dateKey: '2026-12-01', title: 'x', questionIds: [], answers: {}, timeSpentMs: {}, currentIndex: 0, startedAt: null, finishedAt: 5, elapsedMs: 0, timerEnabled: false, warnings: [], filters: null, result: null, createdAt: 1, updatedAt: 10 };
    await db.simulados.put({ ...base, status: 'finalizado' } as never);
    await r.upsert('simulados', [{ id: 's1', kind: 'diario', status: 'em_andamento', date_key: '2026-12-01', data: { ...base, status: 'em_andamento', updatedAt: 20 }, user_id: 'u1' }], 'id');
    await pull(r);
    expect((await db.simulados.get('s1'))!.status).toBe('finalizado');
  });

  it('syncNow registra erro sem lançar exceção', async () => {
    const r = new FakeRemote();
    r.upsert = async () => {
      throw new Error('rede indisponível');
    };
    await saveSettings({ dailyCount: 15 });
    const rep = await syncNow(r);
    expect(rep.error).toContain('rede indisponível');
    expect(await db.outbox.count()).toBeGreaterThan(0);
  });

  it('num aparelho novo, as preferências salvas na conta substituem as padrão', async () => {
    const r = new FakeRemote();
    const local = { ...(await getSettings()), onboarded: false, updatedAt: Date.now() };
    await db.settings.put({ ...local, id: 'me' });
    // preferências antigas no servidor, porém de um aparelho já configurado
    r.tables.set('user_settings', [{ user_id: 'u1', updated_at: new Date(1).toISOString(), data: { ...local, onboarded: true, dailyCount: 40, updatedAt: 1 } }]);
    await pull(r);
    const after = (await db.settings.get('me'))!;
    expect(after.onboarded).toBe(true);
    expect(after.dailyCount).toBe(40);
  });

  it('um item recusado pelo servidor fica na fila sem travar os demais', async () => {
    const r = new FakeRemote('u1', true);
    const realUpsert = r.upsert.bind(r);
    r.upsert = async (table, rows, onConflict) => {
      if (table === 'questions') throw new Error('duplicate key value violates unique constraint "questions_content_hash_key"');
      return realUpsert(table, rows, onConflict);
    };
    await db.outbox.clear();
    const q = makeQuestion({ id: crypto.randomUUID(), examId: 'e1', area: 'clinica' });
    await upsertQuestions([q]);
    await saveSettings({ dailyCount: 15 });
    const rep = await syncNow(r);
    expect(rep.error).toMatch(/recusado/);
    expect(r.tables.get('user_settings')?.length).toBe(1);
    const left = await db.outbox.toArray();
    expect(left.map((o) => o.table)).toEqual(['catalog:questions']);
  });
});
