import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSettings } from '../ui/hooks';
import { useAuth } from '../sync/auth';
import { Button, Field, inputCls, Notice, Page, Segmented } from '../ui/components';

export default function Conta() {
  const auth = useAuth();
  const nav = useNavigate();
  const settings = useSettings();
  const [mode, setMode] = useState<'entrar' | 'criar' | 'link'>('entrar');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!auth.configured)
    return (
      <Page title="Conta" back="/perfil">
        <Notice>
          <p className="font-medium">Sincronização ainda não configurada</p>
          <p className="mt-1">
            Para ter conta e sincronizar entre aparelhos, o app precisa de um projeto Supabase (variáveis <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> no build). As
            instruções estão no README. Enquanto isso, tudo funciona no modo local e seus dados ficam neste aparelho.
          </p>
        </Notice>
      </Page>
    );

  if (auth.session)
    return (
      <Page title="Conta" back="/perfil">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-[13px] text-muted">Conectado como</div>
          <div className="mt-0.5 text-[16px] font-medium">{auth.email}</div>
          {auth.isAdmin && <div className="mt-1 text-[13px] text-accent">Administrador do banco de questões</div>}
          <div className="mt-3 text-[13px] text-muted">
            {auth.syncing
              ? 'Sincronizando…'
              : auth.lastSync?.error
                ? `Erro: ${auth.lastSync.error}`
                : auth.lastSync
                  ? `Última sincronização: ${new Date(auth.lastSync.at).toLocaleString('pt-BR')}`
                  : 'Ainda não sincronizado.'}
            {auth.pending ? ` · ${auth.pending} pendente(s)` : ''}
          </div>
          {!!auth.lastSync?.skippedCatalog && !auth.isAdmin && (
            <p className="mt-2 text-[12px] text-faint">
              {auth.lastSync.skippedCatalog} item(ns) do banco de questões importados aqui ficam só neste aparelho: apenas administradores publicam questões no servidor.
            </p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="secondary" disabled={auth.syncing} onClick={() => auth.sync()}>
              Sincronizar agora
            </Button>
            <Button variant="danger" onClick={() => auth.signOut()}>
              Sair
            </Button>
          </div>
        </div>
        {settings && !settings.onboarded && auth.lastSync && !auth.syncing && (
          <Notice tone="warn" className="mt-3">
            Esta conta ainda não tem preferências de estudo salvas.{' '}
            <button className="font-medium underline" onClick={() => nav('/bem-vindo')}>
              Configurar agora
            </button>
          </Notice>
        )}
        {settings?.onboarded && (
          <Button block className="mt-3" onClick={() => nav('/')}>
            Ir para o início
          </Button>
        )}
        <p className="mt-3 text-[12px] text-faint">Ao sair, os dados continuam neste aparelho. Ao entrar com outra conta, o histórico desta conta não é enviado para a outra.</p>
      </Page>
    );

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    const err = mode === 'entrar' ? await auth.signIn(email, password) : mode === 'criar' ? await auth.signUp(email, password) : await auth.magicLink(email);
    setBusy(false);
    if (err) setMsg({ tone: 'bad', text: err });
    else if (mode === 'criar') setMsg({ tone: 'ok', text: 'Conta criada. Confirme pelo link enviado ao seu e-mail e depois entre.' });
    else if (mode === 'link') setMsg({ tone: 'ok', text: 'Enviamos um link de acesso para o seu e-mail.' });
  };

  return (
    <Page title="Conta" back="/perfil">
      <p className="mb-4 text-[15px] text-muted">Entre para guardar seu histórico na nuvem e continuar em outro aparelho. O app continua funcionando offline.</p>
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'entrar', label: 'Entrar' },
          { value: 'criar', label: 'Criar conta' },
          { value: 'link', label: 'Link por e-mail' },
        ]}
      />
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="E-mail">
          <input type="email" autoComplete="email" required className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {mode !== 'link' && (
          <Field label="Senha" hint={mode === 'criar' ? 'Mínimo de 8 caracteres.' : undefined}>
            <input type="password" autoComplete={mode === 'criar' ? 'new-password' : 'current-password'} required minLength={8} className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <Button type="submit" block size="lg" disabled={busy}>
          {busy ? 'Aguarde…' : mode === 'entrar' ? 'Entrar' : mode === 'criar' ? 'Criar conta' : 'Enviar link'}
        </Button>
      </form>
    </Page>
  );
}
