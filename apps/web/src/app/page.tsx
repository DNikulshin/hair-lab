import Link from 'next/link';
import { getMasters, getServices } from '@/features/catalog/api/catalog-api';
import { groupServicesByCategory } from '@/features/catalog/model/group-services';
import { PriceList } from '@/features/catalog/ui/price-list';
import { HeroCarousel } from '@/features/home/ui/hero-carousel';
import { WorksGallery } from '@/features/home/ui/works-gallery';
import { siteConfig } from '@/shared/config/site';
import { ButtonLink } from '@/shared/ui/button';
import { Container } from '@/shared/ui/container';
import { Section } from '@/shared/ui/section';

/**
 * Динамический рендер: на главной превью каталога, и fallback «временно недоступен»
 * нельзя кэшировать как статическую страницу. Кэш данных в `catalog-api` отключён
 * (`no-store`) до появления on-demand revalidation.
 */
export const dynamic = 'force-dynamic';

/**
 * Главная: герой, прайс по категориям, мастера, запись и контакты.
 *
 * Структура — по макету C «Тёмный премиум» (issue #307): герой с крупным заголовком,
 * прайс списком (а не карточками), контакты отдельным блоком. Логики здесь нет:
 * данные приходят из общего загрузчика `catalog-api`, группировка — из `group-services`.
 *
 * Первый экран и галерея «Наши работы» несут изображения (ТЗ-1): 3D-карусель `HeroCarousel`
 * и сетка `WorksGallery`. Кадры статичны и живут в `public/works/`, поэтому показываются
 * независимо от доступности API.
 */
export default async function HomePage() {
  const [services, masters] = await Promise.all([getServices(), getMasters()]);
  const groups = services.ok ? groupServicesByCategory(services.data) : [];
  const masterList = masters.ok ? masters.data : [];
  const phoneHref = siteConfig.phone ? `tel:${siteConfig.phone.replace(/[^+\d]/g, '')}` : null;

  return (
    <main>
      {/* Герой: крупный заголовок и действия слева, 3D-карусель кадров справа. */}
      <section className="border-b border-border bg-surface-raised">
        <Container className="grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[1fr_minmax(0,32rem)]">
          <div className="flex flex-col gap-8">
            <p className="text-xs uppercase tracking-[0.24em] text-accent">
              {siteConfig.city}
              {siteConfig.address ? ' · ЖК Каскад Парк' : ''}
            </p>
            <h1 className="max-w-4xl font-display text-[clamp(2.25rem,7vw,4.5rem)] font-normal uppercase leading-[1.05] tracking-[0.01em]">
              {siteConfig.name}
              <span className="block text-[clamp(1.25rem,3.2vw,2rem)] tracking-[0.06em] text-muted">
                салон красоты
              </span>
            </h1>
            <p className="max-w-xl text-base text-muted sm:text-lg">{siteConfig.description}</p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/book">Записаться онлайн</ButtonLink>
              {phoneHref ? (
                <ButtonLink href={phoneHref} variant="ghost">
                  {siteConfig.phone}
                </ButtonLink>
              ) : null}
            </div>
          </div>
          <HeroCarousel />
        </Container>
      </section>

      <Container className="flex flex-col gap-16 py-14 sm:py-20">
        <Section
          id="home-price"
          title="Услуги и цены"
          description={`Прайс ${siteConfig.name}: стрижки, окрашивание, тонирование и тотал блонд.`}
          action={
            <Link href="/services" className="text-sm text-muted underline hover:text-ink">
              Все услуги
            </Link>
          }
        >
          {!services.ok ? (
            <p className="text-sm text-muted">Услуги и цены временно недоступны.</p>
          ) : groups.length === 0 ? (
            <p className="text-sm text-muted">Прайс обновляется — загляните чуть позже.</p>
          ) : (
            <PriceList groups={groups} />
          )}
        </Section>

        <Section
          id="home-masters"
          title="Мастера"
          action={
            <Link href="/masters" className="text-sm text-muted underline hover:text-ink">
              Все мастера
            </Link>
          }
        >
          {!masters.ok ? (
            <p className="text-sm text-muted">Список мастеров временно недоступен.</p>
          ) : masterList.length === 0 ? (
            <p className="text-sm text-muted">
              Состав мастеров обновляется — загляните чуть позже.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-3">
              {masterList.map((master) => (
                <li
                  key={master.id}
                  className="flex items-center gap-3 rounded-card border border-border px-4 py-2.5"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-9 items-center justify-center rounded-full border border-border font-display text-xs text-muted"
                  >
                    {master.fullName
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part.charAt(0).toUpperCase())
                      .join('')}
                  </span>
                  <span className="flex flex-col">
                    <span className="text-sm">{master.fullName}</span>
                    {master.bio ? <span className="text-xs text-muted">{master.bio}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          id="home-works"
          title="Наши работы"
          description={`Стрижки, окрашивание и уход — как это выглядит в салоне ${siteConfig.name}.`}
        >
          <WorksGallery />
        </Section>

        {/* Запись: акцентная полоса с телефоном как альтернативой онлайн-записи. */}
        <section className="flex flex-wrap items-center justify-between gap-6 border-t border-ink pt-8">
          <div className="flex flex-col gap-1.5">
            <h2 className="font-display text-2xl font-normal">Записаться на визит</h2>
            <p className="max-w-md text-sm text-muted">
              Выберите услугу, мастера и свободное время — подтверждение придёт на почту.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href="/book">Выбрать услугу</ButtonLink>
            {phoneHref ? (
              <ButtonLink href={phoneHref} variant="ghost">
                Позвонить
              </ButtonLink>
            ) : null}
          </div>
        </section>

        {siteConfig.address || siteConfig.phone ? (
          <Section id="home-contacts" title="Контакты">
            <dl className="grid gap-6 sm:grid-cols-2">
              {siteConfig.phone && phoneHref ? (
                <div className="flex flex-col gap-1">
                  <dt className="text-xs uppercase tracking-[0.16em] text-muted">Телефон</dt>
                  <dd>
                    <a href={phoneHref} className="font-display text-xl hover:text-accent">
                      {siteConfig.phone}
                    </a>
                  </dd>
                </div>
              ) : null}
              {siteConfig.address ? (
                <div className="flex flex-col gap-1">
                  <dt className="text-xs uppercase tracking-[0.16em] text-muted">Адрес</dt>
                  <dd className="font-display text-xl">{siteConfig.address}</dd>
                </div>
              ) : null}
            </dl>
          </Section>
        ) : null}
      </Container>
    </main>
  );
}
