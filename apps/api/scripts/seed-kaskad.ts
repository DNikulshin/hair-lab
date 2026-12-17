/**
 * Сид каталога салона «Каскад» (issue #307).
 *
 * Зачем: заказчику нужен живой сайт для просмотра — с его прайсом и мастерами, а не
 * демо-данные «Стриж Lab». Прайс взят из ТЗ (`TEMP/TZ-2.md`), мастера — вымышленные.
 *
 * Запуск (нужен DATABASE_URL; на стенде — адрес его БД):
 *   pnpm --filter @hair-lab/api exec tsx --env-file-if-exists=../../.env scripts/seed-kaskad.ts
 *
 * Идемпотентность: скрипт **обновляет каталог по имени** (upsert), а не удаляет его целиком:
 * на стенде могут быть записи клиентов (`appointments`), которые ссылаются на услуги и мастеров,
 * и их нельзя ломать. Услуги/категории/мастера из этого списка обновляются, остальные гасятся
 * (`isActive: false`) — они остаются в БД ради истории, но не показываются публично.
 * `--dry-run` только печатает план.
 *
 * Диапазоны цен («5 500–8 000 ₽») в схеме — одно число `priceKopecks`: берём нижнюю границу,
 * вилку пишем в описании. Сноска про материалы — тоже в описании.
 */

import { createPrismaClient } from '../src/shared/db/client';
import { env } from '../src/shared/config/env';
// Импорт напрямую из сервиса, а не из `index.ts` фичи: публичный API фичи — маршруты,
// а сиду нужна внутренняя функция записи. Скрипты вне слоёв (`check-arch` смотрит только `src`).
import { saveMasterPhoto } from '../src/features/master-photos/master-photos.service';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Корень репозитория: файл лежит в `apps/api/scripts`, то есть тремя уровнями глубже. */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/**
 * Каталог фото для сида. Те же кадры, что в витрине README: отдельной копии не заводим,
 * иначе два набора разойдутся. Путь переопределяется `SEED_PHOTOS_DIR`.
 */
const SEED_PHOTOS_DIR = process.env.SEED_PHOTOS_DIR?.trim()
  ? resolve(process.env.SEED_PHOTOS_DIR)
  : join(REPO_ROOT, 'docs/showcase');

type SeedService = {
  name: string;
  /** Цена в рублях (нижняя граница диапазона). */
  price: number;
  durationMin: number;
  description?: string;
};

type SeedCategory = {
  name: string;
  services: SeedService[];
};

/** Прайс из ТЗ-2. Порядок услуг — как в документе. */
const CATALOG: SeedCategory[] = [
  {
    name: 'Стрижки',
    services: [
      { name: 'Женская стрижка — короткие волосы', price: 2000, durationMin: 60 },
      { name: 'Женская стрижка — средние волосы', price: 2500, durationMin: 75 },
      { name: 'Женская стрижка — длинные волосы', price: 3000, durationMin: 90 },
      { name: 'Мужская стрижка машинкой (1 насадка)', price: 1200, durationMin: 30 },
      { name: 'Мужская стрижка машинкой (2 насадки)', price: 1400, durationMin: 40 },
      { name: 'Модельная мужская стрижка', price: 1800, durationMin: 50 },
      { name: 'Детская стрижка (до 7 лет)', price: 1600, durationMin: 40 },
      { name: 'Стрижка чёлки', price: 600, durationMin: 20, description: '600–1 000 ₽' },
      { name: 'Подравнивание кончиков', price: 1500, durationMin: 40 },
    ],
  },
  {
    name: 'Окрашивание',
    services: [
      {
        name: 'Окрашивание корней',
        price: 3000,
        durationMin: 60,
        description: 'от 3 000 ₽, материалы не включены',
      },
      {
        name: 'Окрашивание коротких волос',
        price: 4000,
        durationMin: 90,
        description: 'от 4 000 ₽, материалы не включены',
      },
      {
        name: 'Окрашивание средних волос',
        price: 5000,
        durationMin: 120,
        description: 'от 5 000 ₽, материалы не включены',
      },
      {
        name: 'Окрашивание длинных волос',
        price: 6000,
        durationMin: 150,
        description: 'от 6 000 ₽, материалы не включены',
      },
      {
        name: 'Мелирование',
        price: 5500,
        durationMin: 150,
        description: '5 500–8 000 ₽, материалы не включены',
      },
      { name: 'AirTouch', price: 12000, durationMin: 210 },
      {
        name: 'Сложное окрашивание',
        price: 12000,
        durationMin: 210,
        description: 'от 12 000 ₽, материалы не включены',
      },
    ],
  },
  {
    name: 'Тонировка',
    services: [
      {
        name: 'Тонирование — короткие волосы',
        price: 3500,
        durationMin: 60,
        description: 'материалы не включены',
      },
      {
        name: 'Тонирование — средние волосы',
        price: 4000,
        durationMin: 75,
        description: 'материалы не включены',
      },
      {
        name: 'Тонирование — длинные волосы',
        price: 4500,
        durationMin: 90,
        description: 'материалы не включены',
      },
    ],
  },
  {
    name: 'Тотал блонд',
    services: [
      {
        name: 'Тотал блонд — короткие волосы',
        price: 4500,
        durationMin: 120,
        description: 'без тонировки',
      },
      {
        name: 'Тотал блонд — средние волосы',
        price: 5000,
        durationMin: 150,
        description: 'без тонировки',
      },
      {
        name: 'Тотал блонд — длинные волосы',
        price: 5500,
        durationMin: 180,
        description: 'без тонировки',
      },
    ],
  },
];

/** Вымышленные мастера: имена и данные не принадлежат реальным людям. */
type SeedMaster = {
  fullName: string;
  bio: string;
  /** Категории, которые мастер выполняет. */
  categories: string[];
  /**
   * Имя файла фото в `SEED_PHOTOS_DIR` (#315, часть 3), без расширения.
   *
   * Файлы — те же кадры, что в витрине README (`docs/showcase/`): заказчику нужен живой
   * сайт с лицами, а не заглушки. Грузятся через тот же `optimizeMasterPhoto`, что и загрузка
   * из админки, — иначе набор вариантов и форма URL разошлись бы с реальными (issue #315).
   */
  photo: string;
};

const MASTERS: SeedMaster[] = [
  {
    fullName: 'Дмитрий Ковалёв',
    bio: 'Барбер, мужские стрижки и укладки, 9 лет практики.',
    categories: ['Стрижки'],
    photo: 'master-dmitry',
  },
  {
    fullName: 'Артём Соколов',
    bio: 'Мужские стрижки машинкой и модельные, 5 лет практики.',
    categories: ['Стрижки'],
    photo: 'master-artem',
  },
  {
    fullName: 'Ольга Мартынова',
    bio: 'Колорист, окрашивание и тонирование, 11 лет практики.',
    categories: ['Окрашивание', 'Тонировка', 'Тотал блонд'],
    photo: 'master-olga',
  },
  {
    fullName: 'Екатерина Лаврова',
    bio: 'Женские и детские стрижки, уход, 7 лет практики.',
    categories: ['Стрижки'],
    photo: 'master-ekaterina',
  },
];

/** Рабочие часы: пн–сб (1–6), 10:00–20:00. Вс — выходной. */
const WORK_DAYS = [1, 2, 3, 4, 5, 6];
const WORK_START_MINUTE = 10 * 60;
const WORK_END_MINUTE = 20 * 60;

const dryRun = process.argv.includes('--dry-run');

/**
 * Кладёт фото мастера в хранилище и записывает ссылку в БД.
 *
 * Использует `saveMasterPhoto` — тот же код, что и загрузка из админки: иначе набор ширин,
 * форма URL и правила (отказ на слишком узком фото) разошлись бы с реальным поведением API.
 *
 * Отсутствие файла — ошибка сида, а не «мастер без фото»: молчаливое пропускание оставило бы
 * витрину без лиц, и это заметили бы только глазами.
 * @param db клиент Prisma
 * @param masterId идентификатор мастера
 * @param photoName имя файла в `SEED_PHOTOS_DIR` без расширения
 */
async function seedMasterPhoto(
  db: ReturnType<typeof createPrismaClient>,
  masterId: string,
  photoName: string,
): Promise<void> {
  const file = join(SEED_PHOTOS_DIR, `${photoName}.webp`);
  let data: Buffer;
  try {
    data = await readFile(file);
  } catch {
    throw new Error(`нет файла фото ${file}: задайте SEED_PHOTOS_DIR или добавьте файл в git`);
  }

  await saveMasterPhoto(db, env.UPLOADS_DIR, masterId, data);
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('Не задан DATABASE_URL: укажите строку подключения к БД стенда.');
  }

  const totalServices = CATALOG.reduce((sum, category) => sum + category.services.length, 0);
  console.log(
    `План: ${CATALOG.length} категорий, ${totalServices} услуг, ${MASTERS.length} мастеров.`,
  );

  if (dryRun) {
    for (const category of CATALOG) {
      console.log(`\n${category.name}`);
      for (const service of category.services) {
        console.log(`  ${service.name} — ${service.price} ₽, ${service.durationMin} мин`);
      }
    }
    console.log('\n--dry-run: изменения не записаны.');
    return;
  }

  const db = createPrismaClient(databaseUrl);
  try {
    // Каталог обновляем по имени: удалять нельзя — на стенде есть записи клиентов,
    // которые ссылаются на услуги и мастеров (FK appointments).
    const categoryIds = new Map<string, string>();
    for (const [index, category] of CATALOG.entries()) {
      const existing = await db.serviceCategory.findFirst({ where: { name: category.name } });
      const saved = existing
        ? await db.serviceCategory.update({
            where: { id: existing.id },
            data: { sortOrder: index, isActive: true },
          })
        : await db.serviceCategory.create({
            data: { name: category.name, sortOrder: index, isActive: true },
          });
      categoryIds.set(category.name, saved.id);
    }

    // Услуги, которых нет в списке ТЗ, гасим: история записей сохраняется.
    await db.service.updateMany({
      where: { name: { notIn: CATALOG.flatMap((c) => c.services.map((s) => s.name)) } },
      data: { isActive: false },
    });

    const serviceIdsByCategory = new Map<string, string[]>();
    for (const category of CATALOG) {
      const ids: string[] = [];
      for (const [index, service] of category.services.entries()) {
        const data = {
          description: service.description ?? null,
          durationMin: service.durationMin,
          priceKopecks: service.price * 100,
          sortOrder: index,
          isActive: true,
          categoryId: categoryIds.get(category.name),
        };
        const existing = await db.service.findFirst({ where: { name: service.name } });
        const saved = existing
          ? await db.service.update({ where: { id: existing.id }, data })
          : await db.service.create({ data: { name: service.name, ...data } });
        ids.push(saved.id);
      }
      serviceIdsByCategory.set(category.name, ids);
    }

    // Мастера, которых нет в списке, гасим: их история записей сохраняется.
    await db.master.updateMany({
      where: { fullName: { notIn: MASTERS.map((m) => m.fullName) } },
      data: { isActive: false },
    });

    for (const master of MASTERS) {
      const data = { bio: master.bio, isActive: true };
      const existing = await db.master.findFirst({ where: { fullName: master.fullName } });
      const saved = existing
        ? await db.master.update({ where: { id: existing.id }, data })
        : await db.master.create({ data: { fullName: master.fullName, ...data } });

      // Фото: `saveMasterPhoto` и нарезает варианты, и записывает ссылку — тот же код,
      // что и загрузка из админки. Отдельного шага с `photo_url` не нужно, и разойтись
      // файлы и ссылка не могут.
      await seedMasterPhoto(db, saved.id, master.photo);

      const serviceIds = master.categories.flatMap(
        (category) => serviceIdsByCategory.get(category) ?? [],
      );
      // Связи пересобираем: мастер должен уметь ровно те услуги, что в списке.
      await db.masterService.deleteMany({ where: { masterId: saved.id } });
      await db.masterService.createMany({
        data: serviceIds.map((serviceId) => ({ masterId: saved.id, serviceId })),
      });

      // Часы: пересобираем тем же приёмом (уникальный ключ masterId+dayOfWeek+startMinute).
      await db.masterWorkingHours.deleteMany({ where: { masterId: saved.id } });
      await db.masterWorkingHours.createMany({
        data: WORK_DAYS.map((dayOfWeek) => ({
          masterId: saved.id,
          dayOfWeek,
          startMinute: WORK_START_MINUTE,
          endMinute: WORK_END_MINUTE,
        })),
      });
    }

    console.log(
      `Готово: ${CATALOG.length} категорий, ${totalServices} услуг, ${MASTERS.length} мастеров.`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
