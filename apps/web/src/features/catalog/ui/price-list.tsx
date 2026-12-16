import type { Service } from '@hair-lab/contracts';
import { formatPrice } from '../model/format';
import type { ServiceGroup } from '../model/group-services';

type PriceListProps = {
  groups: readonly ServiceGroup[];
};

/**
 * Прайс списком по категориям — форма темы «Каскад» (макет C).
 *
 * Отличие от `CategorySection` (карточки «Разметки»): строка «услуга … цена» с волосяной
 * линейкой и `tabular-nums`, как в ТЗ-2. Длительность показываем мелкой подписью: она нужна
 * для выбора, но не конкурирует с ценой за внимание.
 *
 * Компонент нейтрален к теме: цвета берутся из токенов (`text-ink`, `text-muted`, `border-border`),
 * поэтому работает и в «Разметке», и в «Каскаде».
 */
export function PriceList({ groups }: PriceListProps) {
  return (
    <div className="flex flex-col gap-10">
      {groups.map((group) => {
        const headingId = `price-${group.categoryId ?? 'uncategorized'}`;
        return (
          <section
            key={group.categoryId ?? 'uncategorized'}
            aria-labelledby={headingId}
            className="flex flex-col gap-3"
          >
            <h3
              id={headingId}
              className="text-sm font-medium uppercase tracking-[0.14em] text-accent"
            >
              {group.title}
            </h3>
            <ul className="flex flex-col">
              {group.items.map((service) => (
                <PriceRow key={service.id} service={service} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function PriceRow({ service }: { service: Service }) {
  return (
    <li className="flex items-baseline justify-between gap-4 border-b border-border py-3.5">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-base">{service.name}</span>
        {service.description ? (
          <span className="text-sm text-muted">{service.description}</span>
        ) : null}
      </span>
      <span className="shrink-0 font-display text-base font-normal tabular-nums">
        {formatPrice(service.price.amountMinor)}
      </span>
    </li>
  );
}
