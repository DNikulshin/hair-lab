import { idSchema } from '@hair-lab/contracts';
import { jsonErrorResponse, proxyToApi } from '@/shared/api/route-proxy';

/**
 * `POST|DELETE /api/admin/masters/[id]/photo` — фото мастера (issue #315, PR2).
 *
 * `POST` — загрузка или замена: тело `multipart/form-data` с одним файловым полем `photo`.
 * Прокси передаёт тело потоком (`request.body`), не буферизуя его в памяти web: пятимегабайтный
 * файл незачем держать в куче Route Handler. `content-type` с `boundary` берётся из входящего
 * запроса — без него API не разберёт части.
 *
 * `DELETE` — снятие фото; идемпотентно, тела у запроса нет.
 *
 * Размер и тип файла проверяет API (`MASTER_PHOTO_MAX_BYTES`, `image/webp|jpeg|png`): web
 * не дублирует эту проверку, иначе расхождение лимитов давало бы разные ответы на одинаковый
 * файл. Идентификатор проверяется здесь — битый путь дешевле отклонить до сети.
 *
 * Cookie сотрудника и `Origin` прокси пробрасывает — по ним API проверяет сессию и CSRF
 * (нужна роль `admin`). Содержимое файла не логируется.
 */
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;

  if (!idSchema.safeParse(id).success) {
    return jsonErrorResponse(400, 'validation_error', 'Некорректный идентификатор мастера');
  }

  return proxyToApi(
    `/admin/masters/${encodeURIComponent(id)}/photo`,
    {
      method: 'POST',
      // `content-type` с `boundary` не задаём: прокси возьмёт его из входящего запроса.
      body: request.body,
      // Потоковое тело нельзя отправить без `duplex` — fetch требует явного указания.
      duplex: 'half',
    } as RequestInit,
    request,
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;

  if (!idSchema.safeParse(id).success) {
    return jsonErrorResponse(400, 'validation_error', 'Некорректный идентификатор мастера');
  }

  return proxyToApi(
    `/admin/masters/${encodeURIComponent(id)}/photo`,
    { method: 'DELETE' },
    request,
  );
}
