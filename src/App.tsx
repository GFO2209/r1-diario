import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ensureSeed } from './data/repo';
import { AuthProvider } from './sync/auth';
import { AppShell } from './ui/AppShell';
import { useSettings } from './ui/hooks';
import { applyTheme } from './ui/theme';
import { UpdateBanner } from './pwa/UpdateBanner';
import { ReminderScheduler } from './pwa/reminders';
import Home from './pages/Home';
import Onboarding from './pages/Onboarding';
import Simulados from './pages/Simulados';
import Questoes from './pages/Questoes';
import Desempenho from './pages/Desempenho';
import Perfil from './pages/Perfil';
import SimuladoRun from './pages/SimuladoRun';
import SimuladoResult from './pages/SimuladoResult';
import ReviewQuestion from './pages/ReviewQuestion';
import QuestionDetail from './pages/QuestionDetail';
import Conta from './pages/Conta';
import NovoSimulado from './pages/NovoSimulado';

const Admin = lazy(() => import('./pages/admin/Admin'));
const ImportPdf = lazy(() => import('./pages/admin/ImportPdf'));
const ImportFile = lazy(() => import('./pages/admin/ImportFile'));
const QuestionEditor = lazy(() => import('./pages/admin/QuestionEditor'));
const Catalog = lazy(() => import('./pages/admin/Catalog'));

function Gate() {
  const settings = useSettings();
  const loc = useLocation();
  useEffect(() => {
    if (settings) applyTheme(settings.theme);
  }, [settings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!settings) return <Splash />;
  if (!settings.onboarded && loc.pathname !== '/bem-vindo' && loc.pathname !== '/conta') return <Navigate to="/bem-vindo" replace />;
  return (
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route path="/bem-vindo" element={<Onboarding />} />
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="simulados" element={<Simulados />} />
          <Route path="simulados/novo" element={<NovoSimulado />} />
          <Route path="questoes" element={<Questoes />} />
          <Route path="questao/:id" element={<QuestionDetail />} />
          <Route path="desempenho" element={<Desempenho />} />
          <Route path="perfil" element={<Perfil />} />
          <Route path="conta" element={<Conta />} />
          <Route path="simulado/:id/resultado" element={<SimuladoResult />} />
          <Route path="simulado/:id/revisao/:n" element={<ReviewQuestion />} />
          <Route path="admin" element={<Admin />} />
          <Route path="admin/importar-pdf" element={<ImportPdf />} />
          <Route path="admin/importar-arquivo" element={<ImportFile />} />
          <Route path="admin/questao/:id" element={<QuestionEditor />} />
          <Route path="admin/catalogo" element={<Catalog />} />
        </Route>
        <Route path="/simulado/:id" element={<SimuladoRun />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

function Splash() {
  return <div className="grid min-h-dvh place-items-center text-sm text-muted">Carregando…</div>;
}

export function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ensureSeed()
      .then(() => setReady(true))
      .catch((e) => setError(String(e?.message ?? e)));
    navigator.storage?.persist?.().catch(() => undefined);
  }, []);
  if (error)
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div>
          <p className="font-semibold">Não foi possível abrir o banco de dados local.</p>
          <p className="mt-2 text-sm text-muted">{error}</p>
          <p className="mt-2 text-sm text-muted">No iPhone, verifique se a navegação privada está desativada.</p>
        </div>
      </div>
    );
  if (!ready) return <Splash />;
  return (
    <AuthProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Gate />
        <UpdateBanner />
        <ReminderScheduler />
      </BrowserRouter>
    </AuthProvider>
  );
}
