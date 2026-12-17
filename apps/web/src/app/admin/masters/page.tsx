import type { Metadata } from 'next';
import { MastersScreen } from '@/features/admin';
import { siteConfig } from '@/shared/config/site';
import { ButtonLink } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Container } from '@/shared/ui/container';
import { DemoCredentialsHint } from '@/shared/ui/demo-credentials-hint';

/**
 * Админка салона: фото мастеров (issue #315, PR2).
 *
 * Страница тонкая: сессию сотрудника проверяет клиентский компонент (`GET /api/staff/me`),
 * потому что серверного механизма сессий в web нет, а паттерн клиентского фетча через
 * Route Handlers-прокси уже есть в админке записей и возвратов. `force-dynamic` — данные
 * персональные, кэшировать нечего; service worker `/admin` в кэш не кладёт (см. `sw-policy`).
 *
 * `robots: noindex`: рабочее место сотрудника в поиске не нужно.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Мастера',
  robots: { index: false },
};

export default function AdminMastersPage() {
  return (
    <main>
      <Container className="max-w-3xl py-12 sm:py-16">
        <Card className="gap-6 p-6">
          <div className="flex flex-col gap-2 border-b border-border pb-5">
            <h1 className="text-[clamp(1.75rem,4vw,2.25rem)] font-extralight leading-tight">
              Мастера
            </h1>
            <p className="text-sm text-muted">
              Фото мастеров для сайта и карточки в каталоге. Загруженное фото оптимизируется
              автоматически, удаление возвращает заглушку с инициалами.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 border-b border-border pb-5">
            <ButtonLink href="/admin" variant="ghost" size="sm">
              К записям дня
            </ButtonLink>
            <ButtonLink href="/admin/refunds" variant="ghost" size="sm">
              Возвраты
            </ButtonLink>
          </div>
          <DemoCredentialsHint />
          <MastersScreen timeZone={siteConfig.timeZone} />
        </Card>
      </Container>
    </main>
  );
}
