#!/usr/bin/env node
/**
 * Генерация фото для макетов «Каскада» (issue #307).
 *
 * Зачем: заказчику нужны фотореалистичные кадры в тёмно-тёплой гамме темы C
 * (ТЗ-1: «лица фотореалистичные, созданы ИИ»). Скрипт фиксирует единый
 * промпт-шаблон, чтобы серия была цельной, а не лоскутным одеялом.
 *
 * Провайдер: polza.ai, OpenAI-совместимый флоу.
 *   POST /v1/images/generations → { requestId }
 *   GET  /v1/images/{requestId} → { status, images: [url] }
 *
 * Запуск:
 *   POLZA_API_KEY=pza_... node scripts/gen-kaskad-photos.mjs --set masters
 *   POLZA_API_KEY=pza_... node scripts/gen-kaskad-photos.mjs --set masters --dry-run
 *
 * Ключ берётся из `POLZA_API_KEY`, иначе из `~/.pi/agent/auth.json` (провайдер polza-ai).
 * Кадры пишутся в `.pi/artifacts/kaskad-mockups/photos/` (в git не попадают).
 */

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, '.pi/artifacts/kaskad-mockups/photos');
const API = 'https://polza.ai/api/v1';
const MODEL = 'black-forest-labs/flux-3-image';
const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 180_000;

/**
 * Единый стилевой хвост промпта: тёмно-шоколадный фон, тёплый карамельный свет,
 * премиальная редакционная подача, без текста и вывесок. Держит серию цельной.
 */
const STYLE =
  'premium editorial salon photography, dark chocolate brown background, ' +
  'warm caramel and beige lighting, soft rim light, shallow depth of field, ' +
  'natural skin and hair texture, no text, no signage, no watermark';

/** Наборы кадров. Ключ — имя файла без расширения. */
const SETS = {
  masters: {
    'master-dmitry': `Portrait of a confident male barber in his early 30s with short dark hair and a neat beard, wearing a black apron over a dark shirt, arms relaxed, looking at camera, waist-up, ${STYLE}`,
    'master-artem': `Portrait of a young male hairstylist in his mid 20s with a modern fade haircut, clean-shaven, wearing a dark grey t-shirt and black apron, friendly calm expression, waist-up, ${STYLE}`,
    'master-olga': `Portrait of an elegant female colorist in her late 30s with long caramel-brown wavy hair, wearing a beige blouse and dark apron, warm confident smile, waist-up, ${STYLE}`,
    'master-ekaterina': `Portrait of a friendly female stylist in her late 20s with a shoulder-length bob in warm chestnut color, wearing a cream top and dark apron, gentle smile, waist-up, ${STYLE}`,
  },
};

function readArg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

function hasFlag(name) {
  return process.argv.includes(name);
}

async function resolveKey() {
  if (process.env.POLZA_API_KEY) return process.env.POLZA_API_KEY;
  const authPath = join(homedir(), '.pi/agent/auth.json');
  if (existsSync(authPath)) {
    const auth = JSON.parse(await readFile(authPath, 'utf8'));
    const key = auth['polza-ai']?.key;
    if (key) return key;
  }
  throw new Error('Нет ключа: задайте POLZA_API_KEY или запись polza-ai в ~/.pi/agent/auth.json');
}

async function startGeneration(key, prompt) {
  const res = await fetch(`${API}/images/generations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt, n: 1, size: '1024x1024' }),
  });
  if (!res.ok) throw new Error(`запуск: HTTP ${res.status} ${await res.text()}`);
  const body = await res.json();
  if (!body.requestId) throw new Error(`нет requestId в ответе: ${JSON.stringify(body)}`);
  return body.requestId;
}

/** Обёртка с повторами: провайдер иногда рвёт соединение при частых запросах. */
async function withRetry(label, fn, attempts = 4) {
  let last;
  for (let i = 1; i <= attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (i < attempts) await new Promise((r) => setTimeout(r, 3000 * i));
    }
  }
  throw new Error(`${label}: ${last.message}`);
}

async function pollResult(key, requestId) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  for (;;) {
    const res = await fetch(`${API}/images/${requestId}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error(`опрос: HTTP ${res.status}`);
    const body = await res.json();
    if (body.status === 'COMPLETED') {
      const url = body.images?.[0] ?? body.url;
      if (!url) throw new Error(`COMPLETED без URL: ${JSON.stringify(body)}`);
      return url;
    }
    if (body.status === 'FAILED' || body.status === 'ERROR') {
      throw new Error(`генерация отклонена: ${JSON.stringify(body)}`);
    }
    if (Date.now() > deadline) throw new Error(`таймаут ожидания ${requestId}`);
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`скачивание: HTTP ${res.status}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
}

async function main() {
  const setName = readArg('--set') ?? 'masters';
  const only = readArg('--only');
  const dryRun = hasFlag('--dry-run');
  const set = SETS[setName];
  if (!set)
    throw new Error(`неизвестный набор «${setName}», доступны: ${Object.keys(SETS).join(', ')}`);

  const frames = Object.entries(set).filter(([name]) => !only || name === only);
  console.log(`Набор «${setName}»: ${frames.length} кадр(ов), модель ${MODEL}`);
  if (dryRun) {
    for (const [name, prompt] of frames) console.log(`\n${name}\n  ${prompt}`);
    console.log('\n--dry-run: запросы не отправлены.');
    return;
  }

  const key = await resolveKey();
  await mkdir(OUT_DIR, { recursive: true });

  let ok = 0;
  for (const [name, prompt] of frames) {
    const dest = join(OUT_DIR, `${name}.png`);
    if (hasFlag('--skip-existing') && existsSync(dest)) {
      console.log(`· ${name} … пропуск (уже есть)`);
      ok += 1;
      continue;
    }
    process.stdout.write(`· ${name} … `);
    try {
      const url = await withRetry(name, async () => {
        const requestId = await startGeneration(key, prompt);
        return pollResult(key, requestId);
      });
      await download(url, dest);
      console.log('готово');
      ok += 1;
    } catch (error) {
      console.log(`ОШИБКА: ${error.message}`);
    }
    // Пауза между кадрами: снижает шанс обрыва на частых запросах.
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.log(`\nИтог: ${ok}/${frames.length}. Каталог: ${OUT_DIR}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
