import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useTasks } from '../hooks/useTasks';
import { useProfiles, fullNameOf } from '../hooks/useProfiles';
import type { TaskStatus } from '../domain/permissions';

// T-16: задачи исполнителя, сгруппированные по статусу (AC-3).
// Постановщику экран показывает все задачи (допущение: постановщик не
// редактирует статусы руками — только видит, что живёт).
const ORDER: TaskStatus[] = ['new', 'in_progress', 'on_review', 'rework', 'done'];
const STATUS_LABEL: Record<string, string> = {
  new: 'Новая',
  in_progress: 'В работе',
  on_review: 'На проверке',
  rework: 'Доработка',
  done: 'Принята',
};

export function MyTasksPage() {
  const { role } = useAuth();
  const { data: tasks, loading, error } = useTasks();
  const { data: profiles } = useProfiles();

  if (loading) return <p>Загрузка…</p>;
  if (error) return <p role="alert">{error}</p>;

  return (
    <main style={{ maxWidth: 720, margin: '0 auto' }}>
      <p><Link to="/">← Объекты</Link></p>
      <h1>{role === 'executor' ? 'Мои задачи' : 'Все задачи'}</h1>
      {tasks.length === 0 && <p>Задач нет.</p>}
      {ORDER.map((status) => {
        const group = tasks.filter((t) => t.status === status);
        if (group.length === 0) return null;
        return (
          <section key={status}>
            <h2>{STATUS_LABEL[status]} ({group.length})</h2>
            <ul>
              {group.map((t) => (
                <li key={t.id}>
                  <Link to={`/tasks/${t.id}`}>{t.title}</Link>
                  {' — '}{t.object?.name ?? 'объект'}
                  {', '}{fullNameOf(profiles, t.assignee_id)}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </main>
  );
}
