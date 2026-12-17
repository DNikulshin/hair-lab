/**
 * Публичный API фичи админки.
 *
 * Страницы `app/admin`, `app/admin/refunds` и `app/admin/masters` рендерят `AdminScreen`,
 * `RefundsScreen` и `MastersScreen`; запросы (`api/`) и чистые помощники (`model/`) остаются
 * внутренними — снаружи нужны только экраны.
 */
export { AdminScreen, type AdminScreenProps } from './ui/admin-screen';
export { MastersScreen, type MastersScreenProps } from './ui/masters-screen';
export { RefundsScreen, type RefundsScreenProps } from './ui/refunds-screen';
