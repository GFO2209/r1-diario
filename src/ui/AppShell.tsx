import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { IconBook, IconChart, IconHome, IconStack, IconUser } from './icons';
import { cx } from './components';
import { useOnline } from './hooks';

const TABS = [
  { to: '/', label: 'Início', Icon: IconHome, end: true },
  // resultado e revisão de um simulado (/simulado/:id/...) pertencem à aba Simulados
  { to: '/simulados', label: 'Simulados', Icon: IconStack, also: /^\/simulado\// },
  // detalhe de uma questão pertence à aba Questões
  { to: '/questoes', label: 'Questões', Icon: IconBook, also: /^\/questao\// },
  { to: '/desempenho', label: 'Desempenho', Icon: IconChart },
  { to: '/perfil', label: 'Perfil', Icon: IconUser },
];

export function AppShell() {
  const online = useOnline();
  const { pathname } = useLocation();
  return (
    <div className="min-h-dvh">
      {!online && (
        <div className="pt-safe sticky top-0 z-30 bg-warn-soft text-center text-[13px] text-warn">
          <div className="py-1">Offline — suas respostas ficam salvas no aparelho e sincronizam depois.</div>
        </div>
      )}
      <main>
        <Outlet />
      </main>
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur" aria-label="Navegação principal">
        <div className="mx-auto grid h-16 max-w-xl grid-cols-5">
          {TABS.map(({ to, label, Icon, end, also }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cx('flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive || also?.test(pathname) ? 'text-accent' : 'text-faint hover:text-muted')}
            >
              <Icon size={22} />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
