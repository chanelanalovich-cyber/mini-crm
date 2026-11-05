import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useObjects } from '../hooks/useObjects';
import { useTasks } from '../hooks/useTasks';
import { useProfiles, fullNameOf } from '../hooks/useProfiles';

// T-14: карточка объекта + задачи объекта (AC-1: под тремя учётками наборы разные).
export function ObjectPage() {
  const { objectId = '' } = useParams();
  const { role } = useAuth();
  const isManager = role === 'manager';
  const { data: objects } = useObjects();
  const { data: tasks, loading, error, create } = useTasks({ objectId });
  const { data: profiles } = useProfiles();

  const object = objects.find((o) => o.id === objectId);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  async function onCreateTask() {
    setFormError(null);
    if (!assignee) {
      setFormError('Выберите исполнителя');
      return;
    }
    const err = await create({ object_id: objectId, title: title.trim(), description, assignee_id: assignee });
    if (err) setFormError(err);
    else {
      setTitle('');
      setDescription('');
      setAssignee('');
    }
  }

  const STATUS_LABEL: Record<string, string> = {
    new: 'Новая',
    in_progress: 'В работе',
    on_review: 'На проверке',
    rework: 'Доработка',
    done: 'Принята',
  };

  return (
    <main style={{ maxWidth: 720, margin: '0 auto' }}>
      <p><Link to="/">← Объекты</Link></p>
      <h1>{object?.name ?? 'Объект'}</h1>
      {object?.address && <p>{object.address}</p>}

      <h2>Задачи</h2>
      {loading && <p>Загрузка…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && tasks.length === 0 && <p>Задач нет.</p>}

      <ul>
        {tasks.map((t) => (
          <li key={t.id}>
            <Link to={`/tasks/${t.id}`}>{t.title}</Link>
            {' — '}{STATUS_LABEL[t.status] ?? t.status}
            {', '}{fullNameOf(profiles, t.assignee_id)}
          </li>
        ))}
      </ul>

      {isManager && (
        <section>
          <h3>Новая задача</h3>
          <label>Название
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>Описание
            <input value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label>Исполнитель
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">— выбрать —</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.full_name}</option>
              ))}
            </select>
          </label>
          <button onClick={onCreateTask} disabled={!title.trim()}>Создать</button>
        </section>
      )}
      {formError && <p role="alert">{formError}</p>}
    </main>
  );
}
