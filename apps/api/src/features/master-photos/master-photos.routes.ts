import {
  apiErrorSchema,
  idSchema,
  MASTER_PHOTO_VARIANT_WIDTHS,
  masterPhotoContentTypeSchema,
  masterPhotoResponseSchema,
  type StaffRole,
} from '@hair-lab/contracts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { makeRequireStaff } from '../../shared/auth';
import { env } from '../../shared/config/env';
import { buildError } from '../../shared/http/error-handler';
import {
  ImageTooSmallError,
  removeMasterPhoto,
  saveMasterPhoto,
  UnsuitableImageError,
} from './master-photos.service';

/**
 * Админка: фото мастеров (issue #315, PR1).
 *
 * `POST /admin/masters/:id/photo` — загрузка/замена (multipart, поле `photo`);
 * `DELETE /admin/masters/:id/photo` — снятие фото (идемпотентно).
 *
 * Доступ — только роль `admin`: фото формирует публичный образ салона, это решение
 * администратора, а не операционная работа смены (ср. матрицу ролей #252, где `manager`
 * ведёт день, а `admin` отвечает за то, что видит клиент). Без cookie `hl_staff_session` —
 * 401, чужая роль — 403.
 *
 * Ограничения загрузки: одно поле `photo`, тип `image/webp|jpeg|png`, размер ≤
 * `MASTER_PHOTO_MAX_BYTES`. Реальный формат дополнительно проверяет `sharp` при декодировании:
 * подделанный `content-type` даст 400, а не 500.
 *
 * ПДн в логи не попадают: пишем только id мастера и сотрудника — имён файлов и содержимого
 * в логах нет.
 */

const PHOTO_ROLES: readonly StaffRole[] = ['admin'];

/** Поле multipart, в котором приходит файл. Одно: галерею разведём отдельной задачей (#12). */
const PHOTO_FIELD = 'photo';

/** Ошибка от `@fastify/multipart` при превышении `fileSize` — даёт `FST_REQ_FILE_TOO_LARGE`. */
const FILE_TOO_LARGE_CODE = 'FST_REQ_FILE_TOO_LARGE';

export const masterPhotosRoutes: FastifyPluginAsyncZod = async (app) => {
  const requireAdmin = makeRequireStaff(PHOTO_ROLES);

  app.post(
    '/admin/masters/:id/photo',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'Загрузить или заменить фото мастера (multipart, поле photo)',
        consumes: ['multipart/form-data'],
        params: z.object({ id: idSchema }),
        response: {
          200: masterPhotoResponseSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = request.authStaff;
      if (staff === null) return reply.status(401).send(buildError('unauthorized', request.id));

      const master = await app.db.master.findUnique({
        where: { id: request.params.id },
        select: { id: true, fullName: true, bio: true, photoUrl: true },
      });
      if (master === null) return reply.status(404).send(buildError('not_found', request.id));

      const part = await request.file();
      if (part === undefined || part.fieldname !== PHOTO_FIELD) {
        return reply
          .status(400)
          .send(
            buildError('validation_error', request.id, [
              { path: PHOTO_FIELD, message: 'ожидается файл' },
            ]),
          );
      }

      const declaredType = masterPhotoContentTypeSchema.safeParse(part.mimetype);
      if (!declaredType.success) {
        return reply
          .status(400)
          .send(
            buildError('validation_error', request.id, [
              { path: PHOTO_FIELD, message: 'поддерживаются webp, jpeg и png' },
            ]),
          );
      }

      let data: Buffer;
      try {
        data = await part.toBuffer();
      } catch (error) {
        // Превышение размера `@fastify/multipart` бросает до чтения всего тела — отдаём 400.
        if ((error as { code?: string }).code === FILE_TOO_LARGE_CODE) {
          return reply.status(400).send(
            buildError('validation_error', request.id, [
              {
                path: PHOTO_FIELD,
                message: `файл больше ${Math.round(env.MASTER_PHOTO_MAX_BYTES / 1024 / 1024)} МБ`,
              },
            ]),
          );
        }
        throw error;
      }

      try {
        const photoUrl = await saveMasterPhoto(app.db, env.UPLOADS_DIR, master.id, data);
        request.log.info(
          { requestId: request.id, staffId: staff.id, masterId: master.id },
          'admin: фото мастера обновлено',
        );
        return {
          master: {
            id: master.id,
            fullName: master.fullName,
            bio: master.bio ?? undefined,
            photoUrl,
          },
        };
      } catch (error) {
        // Порядок важен: `ImageTooSmallError` — наследник, и его надо поймать первым,
        // иначе он подменится общим текстом про битое изображение (действия-то разные: тут
        // надо взять фото шире, там — другой файл).
        if (error instanceof ImageTooSmallError) {
          return reply.status(400).send(
            buildError('validation_error', request.id, [
              {
                path: PHOTO_FIELD,
                message: `изображение слишком узкое: минимум ${MASTER_PHOTO_VARIANT_WIDTHS[0]}px по ширине`,
              },
            ]),
          );
        }
        if (error instanceof UnsuitableImageError) {
          return reply
            .status(400)
            .send(
              buildError('validation_error', request.id, [
                { path: PHOTO_FIELD, message: 'не удалось прочитать изображение' },
              ]),
            );
        }
        throw error;
      }
    },
  );

  app.delete(
    '/admin/masters/:id/photo',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'Снять фото мастера (идемпотентно)',
        params: z.object({ id: idSchema }),
        response: {
          200: masterPhotoResponseSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = request.authStaff;
      if (staff === null) return reply.status(401).send(buildError('unauthorized', request.id));

      const master = await app.db.master.findUnique({
        where: { id: request.params.id },
        select: { id: true, fullName: true, bio: true },
      });
      if (master === null) return reply.status(404).send(buildError('not_found', request.id));

      await removeMasterPhoto(app.db, env.UPLOADS_DIR, master.id);
      request.log.info(
        { requestId: request.id, staffId: staff.id, masterId: master.id },
        'admin: фото мастера снято',
      );
      return {
        master: { id: master.id, fullName: master.fullName, bio: master.bio ?? undefined },
      };
    },
  );
};
