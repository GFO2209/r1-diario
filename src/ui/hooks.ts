import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { DEFAULT_SETTINGS } from '../data/repo';
import type { Institution, QuestionImage, Settings } from '../domain/types';

export function useSettings(): Settings | undefined {
  return useLiveQuery(async () => (await db.settings.get('me')) ?? { ...DEFAULT_SETTINGS }, []);
}

export function useInstitutionMap(): Map<string, Institution> {
  const list = useLiveQuery(() => db.institutions.toArray(), []);
  return useMemo(() => new Map((list ?? []).map((i) => [i.id, i])), [list]);
}

export function useBoardMap() {
  const list = useLiveQuery(() => db.boards.toArray(), []);
  return useMemo(() => new Map((list ?? []).map((b) => [b.id, b])), [list]);
}

/** URLs de objeto para as imagens de uma questão (liberadas ao desmontar). */
export function useQuestionImages(ids: string[]) {
  const key = ids.join(',');
  const imgs = useLiveQuery(async (): Promise<(QuestionImage | undefined)[]> => (ids.length ? db.images.bulkGet(ids) : []), [key]);
  const [urls, setUrls] = useState<{ id: string; src: string; caption?: string | null }[]>([]);
  useEffect(() => {
    const made: string[] = [];
    const list = (imgs ?? [])
      .filter((x) => !!x)
      .map((im) => {
        if (im!.blob) {
          const u = URL.createObjectURL(im!.blob);
          made.push(u);
          return { id: im!.id, src: u, caption: im!.caption };
        }
        return im!.url ? { id: im!.id, src: im!.url, caption: im!.caption } : null;
      })
      .filter((x): x is { id: string; src: string; caption: string | null | undefined } => !!x);
    setUrls(list);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [imgs]);
  return urls;
}

export function useOnline() {
  const [on, setOn] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const a = () => setOn(true);
    const b = () => setOn(false);
    window.addEventListener('online', a);
    window.addEventListener('offline', b);
    return () => {
      window.removeEventListener('online', a);
      window.removeEventListener('offline', b);
    };
  }, []);
  return on;
}
