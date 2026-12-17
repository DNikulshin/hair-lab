'use client';

import type { Master, StaffAccount } from '@hair-lab/contracts';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  deleteMasterPhoto,
  fetchAdminMasters,
  fetchCurrentStaff,
  logoutStaff,
  uploadMasterPhoto,
} from '../api/admin-api';
import { mapAdminError } from '../model/map-admin-error';
import { StaffLoginForm } from './staff-login-form';

/**
 * Рабочее место сотрудника: фото мастеров (issue #315, PR2).
 *
 * Порядок загрузки тот же, что у `AdminScreen` и `RefundsScreen`: сначала `GET /api/staff/me` —
 * без сессии показываем форму входа, а не пустой список (сотрудник решил бы, что мастеров нет).
 * `401` возвращает экран к форме входа, сбой сервиса — отдельное сообщение с «Повторить»:
 * пустой список и недоступный сервис выглядят по-разному и требуют разных действий.
 *
 * Список мастеров — публичный `GET /api/masters`: отдельного админского нет, публичного
 * достаточно (мастера, их `photoUrl` и услуги). Фото грузится отдельным запросом на мастера,
 * состояние (`busyId`) держит только одну операцию за раз: параллельные загрузки в одном
 * экране не нужны, а блокировка исключает двойной клик по «Удалить».
 *
 * Предпросмотр до загрузки — `URL.createObjectURL` на выбранный файл. Адрес освобождается
 * в `useEffect`, иначе браузер держит ссылку на файл до перезагрузки страницы.
 *
 * ПДн: в `localStorage` ничего не пишем, содержимое файла не логируем; данные только в памяти.
 */

export interface MastersScreenProps {
  /** Часовой пояс салона: в админке мастеров он пока не нужен, но протокол экранов общий. */
  timeZone: string;
}

type Phase = 'checking' | 'login' | 'list';
type ListState = 'loading' | 'ready' | 'unavailable';

/** Сообщение под конкретным мастером: успех или ошибка. Живёт до следующей операции. */
interface Feedback {
  kind: 'ok' | 'error';
  text: string;
}

/** Принятые форматы: те же, что декодирует API (`masterPhotoContentTypeSchema`). */
const ACCEPT = 'image/webp,image/jpeg,image/png';

/** Заглушка с инициалами: та же логика, что у `MasterCard` в каталоге. */
function initials(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/** Строка мастера: превью, имя, загрузка/замена и снятие фото. */
function MasterRow({
  master,
  busy,
  feedback,
  onUpload,
  onDelete,
}: {
  master: Master;
  busy: boolean;
  feedback: Feedback | null;
  onUpload: (file: File) => void;
  onDelete: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  // Адрес предпросмотра освобождаем при смене файла и размонтировании: иначе утечка.
  useEffect(() => {
    return () => {
      if (preview !== null) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const shownUrl = preview ?? master.photoUrl ?? null;

  return (
    <li className="flex flex-col gap-3 rounded-card border border-border p-4">
      <div className="flex items-start gap-4">
        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-surface text-sm text-muted">
          {shownUrl === null ? (
            initials(master.fullName)
          ) : (
            // Обычный `<img>`: файл приходит от своего API, домены `next/image` не нужны
            // (тот же приём, что в `MasterCard` каталога).
            <img
              src={shownUrl}
              alt={`Фото: ${master.fullName}`}
              className="size-full object-cover"
            />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-medium">{master.fullName}</p>
          <p className="text-xs text-muted">
            {master.photoUrl === undefined ? 'Фото не загружено' : 'Фото загружено'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Сбрасываем значение: иначе повторный выбор того же файла не даст `change`.
            event.target.value = '';
            if (file === undefined) return;
            if (preview !== null) URL.revokeObjectURL(preview);
            setPreview(URL.createObjectURL(file));
            onUpload(file);
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? 'Загружаем…' : master.photoUrl === undefined ? 'Загрузить фото' : 'Заменить фото'}
        </Button>
        {master.photoUrl === undefined ? null : (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDelete}>
            Удалить
          </Button>
        )}
      </div>

      {feedback === null ? null : (
        <p
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`text-sm ${feedback.kind === 'error' ? 'text-danger' : 'text-muted'}`}
        >
          {feedback.text}
        </p>
      )}
    </li>
  );
}

export function MastersScreen({ timeZone }: MastersScreenProps) {
  void timeZone; // Зарезервировано протоколом экранов; в этом экране время не показывается.
  const [phase, setPhase] = useState<Phase>('checking');
  const [staff, setStaff] = useState<StaffAccount | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [listState, setListState] = useState<ListState>('loading');
  const [masters, setMasters] = useState<Master[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  // Одна операция за раз: id мастера, который сейчас грузит или удаляет фото.
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedbackById, setFeedbackById] = useState<Record<string, Feedback>>({});
  // Счётчики перезапускают эффекты: отдельно проверку сессии и загрузку списка.
  const [sessionToken, setSessionToken] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);

  // Сессия: 401 — форма входа, сеть — ошибка с повтором.
  useEffect(() => {
    let active = true;
    setSessionError(null);

    void (async () => {
      const session = await fetchCurrentStaff();
      if (!active) return;

      if (session.ok) {
        setStaff(session.data);
        setPhase('list');
        return;
      }
      if (session.failure.kind === 'http' && session.failure.status === 401) {
        setStaff(null);
        setPhase('login');
        return;
      }

      setSessionError(mapAdminError(session.failure));
      setPhase('checking');
    })();

    return () => {
      active = false;
    };
  }, [sessionToken]);

  useEffect(() => {
    if (phase !== 'list') return;

    let active = true;
    setListState('loading');
    setListError(null);

    void (async () => {
      const result = await fetchAdminMasters();
      if (!active) return;

      if (!result.ok) {
        if (result.failure.kind === 'http' && result.failure.status === 401) {
          setStaff(null);
          setPhase('login');
          return;
        }
        setListState('unavailable');
        setListError(mapAdminError(result.failure));
        return;
      }

      setMasters(result.data);
      setListState('ready');
    })();

    return () => {
      active = false;
    };
  }, [phase, reloadToken]);

  /** Записывает сообщение под мастером, не затирая остальные. */
  function setFeedback(id: string, feedback: Feedback | null) {
    setFeedbackById((current) => {
      const next = { ...current };
      if (feedback === null) delete next[id];
      else next[id] = feedback;
      return next;
    });
  }

  /** Общая обработка ответа API: 401 — к форме входа, прочее — сообщение об ошибке. */
  function handleFailure(id: string, failure: Parameters<typeof mapAdminError>[0]): void {
    if (failure.kind === 'http' && failure.status === 401) {
      setStaff(null);
      setPhase('login');
      return;
    }
    setFeedback(id, { kind: 'error', text: mapAdminError(failure) });
  }

  async function handleUpload(master: Master, file: File) {
    if (busyId !== null) return;
    setBusyId(master.id);
    setFeedback(master.id, null);

    const result = await uploadMasterPhoto(master.id, file);
    setBusyId(null);

    if (!result.ok) {
      handleFailure(master.id, result.failure);
      return;
    }

    const updated = result.data;
    setMasters((current) =>
      current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
    );
    setFeedback(master.id, { kind: 'ok', text: 'Фото обновлено.' });
  }

  async function handleDelete(master: Master) {
    if (busyId !== null) return;
    setBusyId(master.id);
    setFeedback(master.id, null);

    const result = await deleteMasterPhoto(master.id);
    setBusyId(null);

    if (!result.ok) {
      handleFailure(master.id, result.failure);
      return;
    }

    const updated = result.data;
    setMasters((current) =>
      current.map((item) => (item.id === updated.id ? { ...item, photoUrl: undefined } : item)),
    );
    setFeedback(master.id, { kind: 'ok', text: 'Фото снято. В каталоге — заглушка с инициалами.' });
  }

  function handleRetryList() {
    setReloadToken((token) => token + 1);
  }

  function handleRetrySession() {
    setPhase('checking');
    setSessionToken((token) => token + 1);
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    const result = await logoutStaff();
    setLoggingOut(false);

    if (!result.ok) {
      setListError(mapAdminError(result.failure));
      return;
    }

    setStaff(null);
    setMasters([]);
    setListError(null);
    setPhase('login');
  }

  function renderList() {
    if (listState === 'loading') {
      return (
        <p role="status" className="text-sm text-muted">
          Загружаем мастеров…
        </p>
      );
    }
    if (listState === 'unavailable') {
      return (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-sm text-danger">
            {listError ?? 'Не удалось загрузить мастеров. Попробуйте позже.'}
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={handleRetryList}>
            Повторить
          </Button>
        </div>
      );
    }
    if (masters.length === 0) {
      return <p className="text-sm text-muted">Мастеров пока нет.</p>;
    }

    return (
      <ul className="flex flex-col gap-3">
        {masters.map((master) => (
          <MasterRow
            key={master.id}
            master={master}
            busy={busyId === master.id}
            feedback={feedbackById[master.id] ?? null}
            onUpload={(file) => void handleUpload(master, file)}
            onDelete={() => void handleDelete(master)}
          />
        ))}
      </ul>
    );
  }

  if (phase === 'checking') {
    return sessionError === null ? (
      <p role="status" className="text-sm text-muted">
        Проверяем сессию…
      </p>
    ) : (
      <div className="flex flex-col gap-2">
        <p role="alert" className="text-sm text-danger">
          {sessionError}
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={handleRetrySession}>
          Повторить
        </Button>
      </div>
    );
  }

  if (phase === 'login') {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-light">Вход для сотрудников</h2>
          <p className="text-sm text-muted">
            Управление фото мастеров доступно только сотрудникам салона. Вход клиента здесь не
            работает.
          </p>
        </div>
        <StaffLoginForm
          onSuccess={(account) => {
            setStaff(account);
            setListError(null);
            setPhase('list');
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted">Фото мастеров</p>
          <h2 className="text-xl font-light">Мастера</h2>
          {staff === null ? null : <p className="text-xs text-muted">Вы вошли как {staff.email}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
          >
            {loggingOut ? 'Выходим…' : 'Выйти'}
          </Button>
        </div>
      </div>

      <p className="text-sm text-muted">
        Загрузите одно фото на мастера: API сам нарежет варианты (WebP 256/512/1024) и обновит
        карточку. Форматы — WebP, JPEG или PNG.
      </p>

      {renderList()}
    </div>
  );
}
