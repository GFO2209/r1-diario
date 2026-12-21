/**
 * Sincronização local-first.
 * - Toda gravação local entra numa fila (outbox). Com login e conexão, a fila é enviada ao servidor.
 * - O pull é incremental (updated_at do servidor como cursor) e resolve conflitos por "última
 *   alteração vence", preservando alterações locais ainda não enviadas.
 * - O catálogo (provas/questões) só é enviado por administradores; para os demais usuários,
 *   questões importadas ficam apenas no dispositivo.
 */
import type { Attempt, OutboxItem, QuestionImage, QuestionMark, ReviewState, Settings, Simulado } from '../domain/types';
import { db } from '../data/db';
import { purgeQuestions } from '../data/purge';
import * as M from './mappers';

type Row = Record<string, unknown>;

export interface Remote {
  userId: string;
  isAdmin: boolean;
  upsert(table: string, rows: Row[], onConflict: string): Promise<void>;
  remove(table: string, match: Row): Promise<void>;
  /** Apaga as linhas cuja coluna está entre os valores dados. */
  removeIn(table: string, column: string, values: string[]): Promise<void>;
  /** Todos os IDs da tabela visíveis para este usuário. */
  listIds(table: string): Promise<string[]>;
  /** Caminhos no armazenamento das figuras destas questões. */
  imagePaths(questionIds: string[]): Promise<string[]>;
  removeImages(paths: string[]): Promise<void>;
  insert(table: string, rows: Row[]): Promise<void>;
  /** Linhas com updated_at > since, em ordem crescente de updated_at. */
  pull(table: string, since: string | null): Promise<Row[]>;
  uploadImage(path: string, blob: Blob, mime: string): Promise<void>;
  downloadImage(path: string): Promise<Blob | null>;
}

/** `key`: coluna remota que corresponde à chave local (para apagar). */
const USER_REMOTE: Record<string, { table: string; conflict: string; key: string; toRow: (x: never) => Row }> = {
  settings: { table: 'user_settings', conflict: 'user_id', key: 'user_id', toRow: M.settingsToRow as (x: never) => Row },
  simulados: { table: 'simulados', conflict: 'id', key: 'id', toRow: M.simuladoToRow as (x: never) => Row },
  attempts: { table: 'attempts', conflict: 'user_id,id', key: 'id', toRow: M.attemptToRow as (x: never) => Row },
  reviews: { table: 'review_states', conflict: 'user_id,question_id', key: 'question_id', toRow: M.reviewToRow as (x: never) => Row },
  marks: { table: 'question_marks', conflict: 'user_id,question_id', key: 'question_id', toRow: M.markToRow as (x: never) => Row },
};

export interface SyncReport {
  pushed: number;
  pulled: number;
  skippedCatalog: number;
  error: string | null;
  at: number;
}

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

async function cursor(key: string): Promise<string | null> {
  return ((await db.meta.get(`cursor:${key}`))?.value as string) ?? null;
}
async function setCursor(key: string, rows: Row[]) {
  const last = rows[rows.length - 1]?.updated_at;
  if (typeof last === 'string') await db.meta.put({ key: `cursor:${key}`, value: last });
}

const DELETE_CHUNK = 100;

export async function push(remote: Remote): Promise<{ pushed: number; skippedCatalog: number; failed: string[] }> {
  let items = await db.outbox.orderBy('seq').toArray();
  let pushed = 0;
  let skippedCatalog = 0;
  const failed: string[] = [];

  // Questões apagadas vão em lotes (apagar o banco inteiro seriam centenas de pedidos) e antes do
  // resto da fila: assim uma prova reimportada não esbarra na versão antiga ainda no servidor.
  if (remote.isAdmin) {
    const deletes = items.filter((i) => i.table === 'catalog:questions' && i.op === 'delete');
    items = items.filter((i) => !(i.table === 'catalog:questions' && i.op === 'delete'));
    for (let k = 0; k < deletes.length; k += DELETE_CHUNK) {
      const chunk = deletes.slice(k, k + DELETE_CHUNK);
      try {
        await removeQuestions(remote, chunk.map((i) => i.key));
      } catch (e) {
        const msg = (e as Error).message || String(e);
        if (isNetworkError(msg)) throw e;
        failed.push(msg);
        continue;
      }
      await db.outbox.bulkDelete(chunk.map((i) => i.seq!));
      pushed += chunk.length;
    }
  }

  for (const item of items) {
    if (item.table.startsWith('catalog:') && !remote.isAdmin) {
      skippedCatalog++;
      continue; // permanece na fila: só administradores publicam no servidor
    }
    try {
      await pushItem(remote, item);
    } catch (e) {
      // Um item recusado (ex.: questão duplicada no servidor) fica na fila sem travar os demais.
      // Sem conexão, porém, não adianta continuar: tudo falharia do mesmo jeito.
      const msg = (e as Error).message || String(e);
      if (isNetworkError(msg)) throw e;
      failed.push(msg);
      continue;
    }
    await db.outbox.delete(item.seq!);
    pushed++;
  }
  return { pushed, skippedCatalog, failed };
}

const isNetworkError = (msg: string) => /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg);

/** Apaga questões no servidor e, depois, as figuras delas no armazenamento. */
async function removeQuestions(remote: Remote, ids: string[]) {
  // Questões só deste aparelho (ex.: demonstração) não têm UUID e nunca foram ao servidor
  const remoteIds = ids.filter(isUuid);
  if (!remoteIds.length) return;
  const paths = await remote.imagePaths(remoteIds);
  await remote.removeIn('questions', 'id', remoteIds);
  // Figura que sobrar no armazenamento não aparece em lugar nenhum; não vale travar a fila por ela
  if (paths.length) await remote.removeImages(paths).catch(() => undefined);
}

async function pushItem(remote: Remote, item: OutboxItem) {
  const user = USER_REMOTE[item.table];
  if (user) {
    if (item.op === 'delete') {
      const match: Row = { user_id: remote.userId };
      match[user.key] = item.key;
      await remote.remove(user.table, match);
    } else {
      const row = { ...user.toRow(item.payload as never), user_id: remote.userId };
      await remote.upsert(user.table, [row], user.conflict);
    }
  } else if (item.table === 'reports') {
    const p = item.payload as { questionId: string; reason: string; note: string };
    // Relatos de questões que não existem no servidor (ex.: importadas só neste aparelho) são descartados
    if (isUuid(p.questionId)) {
      await remote.insert('question_reports', [{ question_id: p.questionId, reason: p.reason, note: p.note, user_id: remote.userId }]).catch(() => undefined);
    }
  } else if (item.table.startsWith('catalog:')) {
    await pushCatalog(remote, item.table.slice(8), item.key, item.op, item.payload);
  }
}

async function pushCatalog(remote: Remote, table: string, key: string, op: 'upsert' | 'delete', payload: unknown) {
  if (table === 'exams') {
    if (op === 'delete') {
      if (!isUuid(key)) return;
      // Se outra questão no servidor ainda usa a prova, ela fica lá: só não aparece mais neste aparelho
      await remote.remove('exams', { id: key }).catch((e: Error) => {
        if (!/foreign key|23503/i.test(e.message)) throw e;
      });
    } else await remote.upsert('exams', [M.examToRow(payload as never)], 'id');
  } else if (table === 'questions') {
    if (op === 'delete') return removeQuestions(remote, [key]);
    const q = payload as Parameters<typeof M.questionToRow>[0];
    if (q.origin === 'demonstracao') return;
    // A prova precisa existir antes da questão
    const exam = await db.exams.get(q.examId);
    if (exam) await remote.upsert('exams', [M.examToRow(exam)], 'id');
    await remote.upsert('questions', [M.questionToRow(q)], 'id');
    const imgs = (await db.images.bulkGet(q.imageIds)).filter((x): x is QuestionImage => !!x);
    for (const im of imgs) {
      let storagePath: string | null = null;
      if (im.blob) {
        storagePath = `${q.id}/${im.id}.${im.mime.includes('jpeg') ? 'jpg' : 'png'}`;
        await remote.uploadImage(storagePath, im.blob, im.mime);
      }
      await remote.upsert(
        'question_images',
        [{ id: im.id, question_id: q.id, storage_path: storagePath, url: storagePath ? null : (im.url ?? null), mime: im.mime, caption: im.caption ?? null }],
        'id',
      );
    }
  } else if (table === 'institutions') {
    await remote.upsert('institutions', [M.institutionToRow(payload as never)], 'id');
  } else if (table === 'boards') {
    await remote.upsert('boards', [M.boardToRow(payload as never)], 'id');
  }
}

/** Existe alteração local ainda não enviada para este registro? */
async function hasPending(table: string, key: string) {
  return (
    (await db.outbox
      .where('table')
      .equals(table)
      .filter((o) => o.key === key)
      .count()) > 0
  );
}

/**
 * O pull incremental só enxerga linhas novas ou alteradas, não as apagadas. Por isso, compara os
 * IDs do servidor com os do aparelho: some daqui a questão que já esteve no servidor e foi apagada
 * lá (por um administrador, em outro aparelho). Questões ainda na fila de envio (ex.: importadas por
 * quem não é administrador, que ficam só no aparelho) e as de demonstração não são tocadas.
 */
async function dropQuestionsDeletedOnServer(remote: Remote) {
  const onServer = new Set(await remote.listIds('questions'));
  const pending = new Set((await db.outbox.where('table').equals('catalog:questions').toArray()).map((o) => o.key));
  const gone = (await db.questions.filter((q) => q.origin !== 'demonstracao' && !onServer.has(q.id) && !pending.has(q.id)).toArray()).map((q) => q.id);
  if (gone.length) await purgeQuestions(gone, false);
}

export async function pull(remote: Remote): Promise<number> {
  let pulled = 0;

  // Catálogo
  const inst = await remote.pull('institutions', await cursor('institutions'));
  if (inst.length) await db.institutions.bulkPut(inst.map(M.rowToInstitution));
  await setCursor('institutions', inst);
  const boards = await remote.pull('boards', await cursor('boards'));
  if (boards.length) await db.boards.bulkPut(boards.map(M.rowToBoard));
  await setCursor('boards', boards);
  const exams = await remote.pull('exams', await cursor('exams'));
  if (exams.length) await db.exams.bulkPut(exams.map(M.rowToExam));
  await setCursor('exams', exams);
  const qs = await remote.pull('questions', await cursor('questions'));
  for (const r of qs) {
    const q = M.rowToQuestion(r);
    if (await hasPending('catalog:questions', q.id)) continue;
    await db.questions.put(q);
  }
  await setCursor('questions', qs);
  await dropQuestionsDeletedOnServer(remote);
  const imgs = await remote.pull('question_images', await cursor('question_images'));
  for (const r of imgs) {
    const id = r.id as string;
    const existing = await db.images.get(id);
    if (existing?.blob) continue;
    const path = r.storage_path as string | null;
    const blob = path ? await remote.downloadImage(path) : null;
    await db.images.put({ id, questionId: (r.question_id as string) ?? null, mime: (r.mime as string) ?? 'image/png', blob: blob ?? undefined, url: (r.url as string) ?? null });
  }
  await setCursor('question_images', imgs);
  pulled += inst.length + boards.length + exams.length + qs.length + imgs.length;

  // Dados do usuário
  const settings = await remote.pull('user_settings', await cursor('user_settings'));
  for (const r of settings) {
    const s = M.rowToSettings(r) as Settings;
    const local = await db.settings.get('me');
    const fresher = (s.updatedAt ?? 0) >= (local?.updatedAt ?? 0) && !(await hasPending('settings', 'me'));
    // Num aparelho ainda não configurado, as preferências salvas na conta prevalecem.
    if (!local || (!local.onboarded && s.onboarded) || fresher) await db.settings.put({ ...s, id: 'me' });
  }
  await setCursor('user_settings', settings);

  const sims = await remote.pull('simulados', await cursor('simulados'));
  for (const r of sims) {
    const s = M.rowToSimulado(r) as Simulado;
    const local = await db.simulados.get(s.id);
    // Simulado finalizado nunca volta a "em andamento"
    if (local?.status === 'finalizado' && s.status !== 'finalizado') continue;
    if (local && (local.updatedAt ?? 0) > (s.updatedAt ?? 0) && (await hasPending('simulados', s.id))) continue;
    await db.simulados.put(s);
  }
  await setCursor('simulados', sims);

  const atts = await remote.pull('attempts', await cursor('attempts'));
  if (atts.length) await db.attempts.bulkPut(atts.map(M.rowToAttempt) as Attempt[]);
  await setCursor('attempts', atts);

  const revs = await remote.pull('review_states', await cursor('review_states'));
  for (const r of revs) {
    const s = M.rowToReview(r) as ReviewState;
    const local = await db.reviews.get(s.questionId);
    if (local && local.updatedAt > s.updatedAt) continue;
    await db.reviews.put(s);
  }
  await setCursor('review_states', revs);

  const marks = await remote.pull('question_marks', await cursor('question_marks'));
  for (const r of marks) {
    const m = M.rowToMark(r) as QuestionMark;
    if (await hasPending('marks', m.questionId)) continue;
    await db.marks.put(m);
  }
  await setCursor('question_marks', marks);

  return pulled + settings.length + sims.length + atts.length + revs.length + marks.length;
}

let running: Promise<SyncReport> | null = null;

export function syncNow(remote: Remote): Promise<SyncReport> {
  if (running) return running;
  running = (async () => {
    const report: SyncReport = { pushed: 0, pulled: 0, skippedCatalog: 0, error: null, at: Date.now() };
    try {
      const p = await push(remote);
      report.pushed = p.pushed;
      report.skippedCatalog = p.skippedCatalog;
      report.pulled = await pull(remote);
      if (p.failed.length) report.error = `${p.failed.length} item(ns) recusado(s) pelo servidor e mantido(s) na fila: ${p.failed[0]}`;
    } catch (e) {
      report.error = (e as Error).message || String(e);
    }
    await db.meta.put({ key: 'lastSync', value: report });
    return report;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Ao trocar de conta, os cursores são zerados para baixar tudo da nova conta. */
export async function resetCursors() {
  const keys = (await db.meta.toArray()).filter((m) => m.key.startsWith('cursor:')).map((m) => m.key);
  await db.meta.bulkDelete(keys);
}
