import { useEffect } from 'react';
import { getTodayDaily } from '../data/repo';
import { useSettings } from '../ui/hooks';

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

async function notify(title: string, body: string) {
  const reg = await navigator.serviceWorker?.getRegistration();
  const icon = `${import.meta.env.BASE_URL}icons/icon-192.png`;
  if (reg) await reg.showNotification(title, { body, icon, badge: icon, tag: 'lembrete-diario' });
  else new Notification(title, { body, icon });
}

/**
 * Lembrete local: dispara no horário escolhido enquanto o app estiver aberto ou em segundo plano
 * recente. Com o app fechado, só notificações push (que exigem servidor com chaves VAPID) ou o
 * evento recorrente no calendário (arquivo .ics) garantem o aviso.
 */
export function ReminderScheduler() {
  const s = useSettings();
  useEffect(() => {
    if (!s?.reminderEnabled || !notificationsSupported() || Notification.permission !== 'granted') return;
    const [h, m] = s.reminderTime.split(':').map(Number);
    const now = new Date();
    const at = new Date(now);
    at.setHours(h, m, 0, 0);
    if (at <= now) at.setDate(at.getDate() + 1);
    const t = setTimeout(async () => {
      const today = await getTodayDaily();
      if (today?.status === 'finalizado') return;
      const key = `notified:${new Date().toDateString()}`;
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
      await notify('Hora do simulado', 'Seu simulado diário está pronto. Bons estudos!');
    }, at.getTime() - now.getTime());
    return () => clearTimeout(t);
  }, [s?.reminderEnabled, s?.reminderTime]);
  return null;
}

/** Evento diário recorrente no calendário do aparelho (funciona no iPhone sem servidor). */
export function downloadReminderIcs(time: string) {
  const [h, m] = time.split(':');
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const end = `${String((Number(h) + (Number(m) >= 30 ? 1 : 0)) % 24).padStart(2, '0')}${String((Number(m) + 30) % 60).padStart(2, '0')}00`;
  const url = location.origin;
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//R1 Diario//PT-BR',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:r1-diario-${Date.now()}@local`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${ymd}T${h}${m}00`,
    `DTEND:${ymd}T${end}`,
    'RRULE:FREQ=DAILY',
    'SUMMARY:Simulado diário — R1 Diário',
    `DESCRIPTION:Abra o app e faça seu simulado de hoje: ${url}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'TRIGGER:PT0M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Hora do simulado diário',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'lembrete-simulado-diario.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
