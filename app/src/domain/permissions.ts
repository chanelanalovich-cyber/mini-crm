// M4: единственная доменная логика на клиенте — какие кнопки рисовать.
// Чистая функция, не импортирует supabase, тестируется без сети.
// Не решает, что «можно» — что «можно», решает база (матрица + RLS + RPC).
import type { Role } from '../auth/AuthContext';

export type TaskStatus = 'new' | 'in_progress' | 'on_review' | 'rework' | 'done';

export interface TransitionAction {
  to: TaskStatus;
  label: string;
}

// Матрица зеркалит справочник status_transitions (SPEC §6).
// Источник истины для ЗАПРЕТА — база; клиент зеркалит её только для кнопок.
const TRANSITIONS: Array<{ from: TaskStatus; to: TaskStatus; role: Role; label: string }> = [
  { from: 'new', to: 'in_progress', role: 'executor', label: 'Взять в работу' },
  { from: 'in_progress', to: 'on_review', role: 'executor', label: 'Отправить на проверку' },
  { from: 'on_review', to: 'done', role: 'manager', label: 'Принять' },
  { from: 'on_review', to: 'rework', role: 'manager', label: 'Вернуть на доработку' },
  { from: 'rework', to: 'in_progress', role: 'executor', label: 'Возобновить работу' },
];

export function availableActions(status: TaskStatus, role: Role | null): TransitionAction[] {
  if (!role) return [];
  return TRANSITIONS.filter((t) => t.from === status && t.role === role).map(({ to, label }) => ({
    to,
    label,
  }));
}
