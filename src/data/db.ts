import Dexie, { type Table } from 'dexie';
import type {
  Attempt,
  Board,
  Exam,
  Explanation,
  Institution,
  OutboxItem,
  Question,
  QuestionImage,
  QuestionMark,
  ReviewState,
  Settings,
  Simulado,
  SyncMeta,
} from '../domain/types';

export class AppDB extends Dexie {
  institutions!: Table<Institution, string>;
  boards!: Table<Board, string>;
  exams!: Table<Exam, string>;
  questions!: Table<Question, string>;
  images!: Table<QuestionImage, string>;
  simulados!: Table<Simulado, string>;
  attempts!: Table<Attempt, string>;
  reviews!: Table<ReviewState, string>;
  marks!: Table<QuestionMark, string>;
  settings!: Table<Settings, string>;
  explanations!: Table<Explanation, string>;
  outbox!: Table<OutboxItem, number>;
  meta!: Table<SyncMeta, string>;

  constructor(name = 'residencia-pwa') {
    super(name);
    this.version(1).stores({
      institutions: 'id, region',
      boards: 'id',
      exams: 'id, institutionId, year',
      questions: 'id, examId, institutionId, area, year, status, contentHash, topic, origin',
      images: 'id, questionId',
      simulados: 'id, kind, dateKey, status, createdAt',
      attempts: 'id, questionId, simuladoId, dateKey',
      reviews: 'questionId, status, dueDate',
      marks: 'questionId',
      settings: 'id',
      explanations: 'questionId',
      outbox: '++seq, table',
      meta: 'key',
    });
  }
}

export const db = new AppDB();

/** Tabelas locais de dados do usuário ↔ tabelas remotas (Supabase). */
export const USER_TABLES = {
  settings: 'user_settings',
  simulados: 'simulados',
  attempts: 'attempts',
  reviews: 'review_states',
  marks: 'question_marks',
} as const;
export type UserTable = keyof typeof USER_TABLES;

/** Tabelas do catálogo (somente administradores escrevem no servidor). */
export const CATALOG_TABLES = {
  institutions: 'institutions',
  boards: 'boards',
  exams: 'exams',
  questions: 'questions',
} as const;
export type CatalogTable = keyof typeof CATALOG_TABLES;

export async function enqueue(table: string, key: string, payload: unknown, op: 'upsert' | 'delete' = 'upsert') {
  // Mantém só a última alteração pendente de cada registro
  await db.outbox.where('table').equals(table).filter((o) => o.key === key).delete();
  await db.outbox.add({ table, key, op, payload, createdAt: Date.now() });
  if (table.startsWith('catalog:')) scheduleCatalogSync();
}

/** Versão em lote de `enqueue`, para centenas de registros de uma vez (ex.: apagar o banco inteiro). */
export async function enqueueMany(table: string, items: { key: string; op: 'upsert' | 'delete'; payload?: unknown }[]) {
  if (!items.length) return;
  const keys = new Set(items.map((i) => i.key));
  await db.outbox.where('table').equals(table).filter((o) => keys.has(o.key)).delete();
  const now = Date.now();
  await db.outbox.bulkAdd(items.map((i) => ({ table, key: i.key, op: i.op, payload: i.payload ?? null, createdAt: now })));
  if (table.startsWith('catalog:')) scheduleCatalogSync();
}

/** Mudanças no banco de questões (ex.: publicar uma prova) disparam uma sincronização logo em seguida. */
let catalogSyncTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleCatalogSync() {
  if (typeof window === 'undefined') return;
  clearTimeout(catalogSyncTimer);
  catalogSyncTimer = setTimeout(() => window.dispatchEvent(new Event('app:sync')), 1500);
}
