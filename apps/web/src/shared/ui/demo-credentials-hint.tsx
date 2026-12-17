import { readDemoCredentials } from '@/shared/config/demo-credentials';

/**
 * Подсказка с демонстрационным доступом в админку (стенды).
 *
 * Серверный компонент: значения приходят runtime-переменными контейнера (`DEMO_STAFF_EMAIL`,
 * `DEMO_STAFF_PASSWORD`), а клиентский компонент их не увидит — Next встраивает в бандл только
 * `NEXT_PUBLIC_*`. Поэтому креды читаются здесь и уходят в разметку готовыми строками.
 *
 * Показываем только на стендах и только полной парой (`readDemoCredentials`): на проде
 * переменных нет — компонент рендерит `null`, и на странице нет даже намёка на подсказку.
 * Это осознанно публичная информация уровня «стенд», не секрет.
 */
export function DemoCredentialsHint() {
  const demo = readDemoCredentials();
  if (demo === null) return null;

  return (
    <div className="flex flex-col gap-1 rounded-card border border-dashed border-border p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">
        Демо-доступ ({demo.env}) — для показа работы
      </p>
      <p className="text-sm">
        Почта: <span className="font-mono">{demo.email}</span>
      </p>
      <p className="text-sm">
        Пароль: <span className="font-mono">{demo.password}</span>
      </p>
      <p className="text-xs text-muted">
        Учётка демонстрационная: данные и действия на стенде не боевые.
      </p>
    </div>
  );
}
