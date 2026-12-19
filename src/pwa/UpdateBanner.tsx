import { useEffect, useState } from 'react';
import { Button } from '../ui/components';

export function UpdateBanner() {
  const [apply, setApply] = useState<null | (() => void)>(null);
  useEffect(() => {
    const on = (e: Event) => setApply(() => (e as CustomEvent).detail as () => void);
    window.addEventListener('app:update-available', on);
    return () => window.removeEventListener('app:update-available', on);
  }, []);
  if (!apply) return null;
  return (
    <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+76px)] z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-lg">
      <p className="flex-1 text-sm">Há uma nova versão do app.</p>
      <Button size="sm" onClick={() => apply()}>
        Atualizar
      </Button>
    </div>
  );
}
