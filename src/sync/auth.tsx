import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { db } from '../data/db';
import { resetCursors, syncNow, type SyncReport } from './engine';
import { appUrl, backendConfigured, getSupabase, supabaseRemote } from './supabase';

interface AuthState {
  configured: boolean;
  session: Session | null;
  email: string | null;
  isAdmin: boolean;
  syncing: boolean;
  lastSync: SyncReport | null;
  pending: number;
  signIn(email: string, password: string): Promise<string | null>;
  signUp(email: string, password: string): Promise<string | null>;
  magicLink(email: string): Promise<string | null>;
  signOut(): Promise<void>;
  sync(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth fora do AuthProvider');
  return v;
}

const PERIOD_MS = 5 * 60 * 1000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const sb = getSupabase();
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<SyncReport | null>(null);
  const [pending, setPending] = useState(0);
  const adminRef = useRef(false);
  // A sincronização espera o papel (admin) e a troca de conta serem resolvidos: sem isso, a primeira
  // sincronização ao abrir o app rodaria como usuário comum e com os cursores da conta anterior.
  const readyRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    db.meta.get('lastSync').then((m) => m && setLastSync(m.value as SyncReport));
    const tick = () => db.outbox.count().then(setPending);
    tick();
    const t = setInterval(tick, 3000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_ev, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  // Papel (admin) e troca de conta
  useEffect(() => {
    if (!sb || !session) {
      setIsAdmin(false);
      adminRef.current = false;
      return;
    }
    readyRef.current = (async () => {
      const prev = (await db.meta.get('syncUser'))?.value;
      if (prev && prev !== session.user.id) await resetCursors();
      await db.meta.put({ key: 'syncUser', value: session.user.id });
      const { data } = await sb.from('profiles').select('role').eq('id', session.user.id).maybeSingle();
      const admin = data?.role === 'admin';
      adminRef.current = admin;
      setIsAdmin(admin);
    })().catch(() => {
      adminRef.current = false; // sem conexão: sincroniza como usuário comum (o catálogo fica na fila)
    });
  }, [sb, session]);

  const sync = useCallback(async () => {
    if (!sb || !session || !navigator.onLine) return;
    setSyncing(true);
    try {
      await readyRef.current;
      const rep = await syncNow(supabaseRemote(sb, session.user.id, adminRef.current));
      setLastSync(rep);
      setPending(await db.outbox.count());
    } finally {
      setSyncing(false);
    }
  }, [sb, session]);

  // Gatilhos: login, volta da conexão, app em primeiro plano, periódico, e após eventos do app
  useEffect(() => {
    if (!session) return;
    sync();
    const onOnline = () => sync();
    const onVisible = () => document.visibilityState === 'visible' && sync();
    const onEvent = () => sync();
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('app:sync', onEvent);
    const t = setInterval(sync, PERIOD_MS);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('app:sync', onEvent);
      clearInterval(t);
    };
  }, [session, sync]);

  const value = useMemo<AuthState>(
    () => ({
      configured: backendConfigured,
      session,
      email: session?.user.email ?? null,
      isAdmin,
      syncing,
      lastSync,
      pending,
      async signIn(email, password) {
        if (!sb) return 'Servidor não configurado.';
        const { error } = await sb.auth.signInWithPassword({ email, password });
        return error ? traduz(error.message) : null;
      },
      async signUp(email, password) {
        if (!sb) return 'Servidor não configurado.';
        const { error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: appUrl() } });
        return error ? traduz(error.message) : null;
      },
      async magicLink(email) {
        if (!sb) return 'Servidor não configurado.';
        const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: appUrl() } });
        return error ? traduz(error.message) : null;
      },
      async signOut() {
        await sb?.auth.signOut();
      },
      sync,
    }),
    [sb, session, isAdmin, syncing, lastSync, pending, sync],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Pede uma sincronização (ex.: ao finalizar um simulado). */
export function requestSync() {
  window.dispatchEvent(new Event('app:sync'));
}

function traduz(msg: string) {
  if (/invalid login/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/already registered/i.test(msg)) return 'Este e-mail já tem conta. Use "Entrar".';
  if (/password should be/i.test(msg)) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (/email not confirmed/i.test(msg)) return 'Confirme seu e-mail pelo link enviado antes de entrar.';
  if (/rate limit/i.test(msg)) return 'Muitas tentativas. Aguarde alguns minutos.';
  if (/signups? not allowed|signup.*disabled/i.test(msg)) return 'Novos cadastros estão fechados neste app. Se você já tem conta, use "Entrar".';
  return msg;
}
