import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Каталог раздачи загруженных файлов для тестов (issue #315, PR2).
 *
 * `env` читает `UPLOADS_DIR` при импорте, поэтому задать переменную внутри теста поздно:
 * значение фиксируется раньше, чем тест успевает его выставить. Без этого каталог остаётся
 * дефолтным `./uploads` — то есть тесты писали бы в репозиторий.
 *
 * Путь детерминированный (не `mkdtemp`): конфиг вычисляется в каждом воркере, и уникальное
 * имя на воркер разошлось бы с тем, куда тест положил файл. Домен `printRoutes` берёт
 * `root` один раз при сборке сервера — каталог должен совпадать у всех.
 */
const uploadsDir = join(tmpdir(), 'hair-lab-test-uploads');
mkdirSync(uploadsDir, { recursive: true });

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Unit-тесты в БД не ходят, но конфигурация требует DATABASE_URL:
    // подставляем заведомо фиктивное значение (проверяется только префикс).
    env: {
      DATABASE_URL: 'postgresql://unit_test:unit_test@127.0.0.1:5432/unit_test',
      UPLOADS_DIR: uploadsDir,
    },
  },
});
