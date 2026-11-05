import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { availableActions } from '../domain/permissions';
import type { TaskStatus } from '../domain/permissions';
import { useTasks } from '../hooks/useTasks';
import { useTaskHistory } from '../hooks/useTaskHistory';
import { useProfiles, fullNameOf } from '../hooks/useProfiles';

// T-15: поля задачи, кнопки строго из availableActions (AC-5), переходы
// только через rpc transition_task, история с автором и временем (AC-9),
// форма комментария при возврате (R4).
export function TaskPage() {
  const { taskId = '' } = useParams();
  const { role } = useAuth();
  const isManager = role === 'manager';
  const { data: tasks, loading: tasksLoading, error: tasksError, updateFields, transition } = useTasks();
  const { data: history, error: historyError, refresh: refreshHistory } = useTaskHistory(taskId);
  const { data: profiles } = useProfiles();

  // единственная задача из отфильтрованного набора (RLS сам решает, видна ли)
  const task = tasks.find((t) => t.id === taskId);

  const [actionError, setActionError] = useState<string | null>(null);
  const [reworkComment, setReworkComment] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAssignee, setEditAssignee] = useState('');
  const [saving, setSaving] = useState(false);

  // модальные поля правки (только manager, только 4 поля — R6)
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!task) return;
    setEditTitle(task.title);
    setEditDescription(task.description ?? '');
    setEditAssignee(task.assignee_id);
  }, [task?.id, task?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  async function doTransition(to: TaskStatus) {
    setActionError(null);
    if (to === 'rework' && reworkComment.trim() === '') {
      // то же правило проверяет база (PT422) — предупреждение только чтобы не ждать круг
      setActionError('Опишите, что нужно доработать');
      return;
    }
    const err = await transition(taskId, to, to === 'rework' ? reworkComment.trim() : null);
    if (err) setActionError(err);
    else {
      setReworkComment('');
      await refreshHistory(); // I4: триггер/RPC записал историю — перечитываем
    }
  }

  async function onSaveFields() {
    setSaving(true);
    setActionError(null);
    const err = await updateFields(taskId, {
      title: editTitle.trim(),
      description: editDescription.trim() || null,
      assignee_id: editAssignee,
    });
    setSaving(false);
    if (err) setActionError(err);
    else setEditing(false);
  }

  const actions = task ? availableActions(task.status, role) : [];

  const STATUS_LABEL: Record<string, string> = {
    new: 'Новая',
    in_progress: 'В работе',
    on_review: 'На проверке',
    rework: 'Доработка',
    done: 'Принята',
  };

  function historyLine(from: TaskStatus | null, to: string) {
    const f = from ? STATUS_LABEL[from] ?? from : 'создание';
    return `${f} → ${STATUS_LABEL[to] ?? to}`;
  }

  if (tasksLoading) return <p>Загрузка…</p>;
  if (tasksError) return <p role="alert">{tasksError}</p>;
  if (!task)
    return (
      <main style={{ maxWidth: 720, margin: '0 auto' }}>
        <p><Link to="/">← Объекты</Link></p>
        <p>Задача не найдена или недоступна.</p>
      </main>
    );

  return (
    <main style={{ maxWidth: 720, margin: '0 auto' }}>
      <p><Link to={task.object ? `/objects/${task.object_id}` : '/'}>← {task.object?.name ?? 'Объект'}</Link></p>
      {!editing && <h1>{task.title}</h1>}

      <dl>
        <dt>Статус</dt>
        <dd>{STATUS_LABEL[task.status] ?? task.status}</dd>
        <dt>Исполнитель</dt>
        <dd>{fullNameOf(profiles, task.assignee_id)}</dd>
      </dl>
      <p>{task.description}</p>

      {isManager &&
        (editing ? (
          <section>
            <h3>Правка задачи</h3>
            <label>Название
              <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </label>
            <label>Описание
              <input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
            </label>
            <label>Исполнитель
              <select value={editAssignee} onChange={(e) => setEditAssignee(e.target.value)}>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>{p.full_name}</option>
                ))}
              </select>
            </label>
            <button onClick={onSaveFields} disabled={saving || !editTitle.trim()}>Сохранить</button>
            <button onClick={() => setEditing(false)}>Отменить</button>
          </section>
        ) : (
          <button onClick={() => setEditing(true)}>Править задачу</button>
        ))}

      {actions.length > 0 && (
        <section>
          <h3>Действия</h3>
          {actions.map((a) => (
            <p key={a.to}>
              <button onClick={() => doTransition(a.to)}>{a.label}</button>
              {a.to === 'rework' && (
                <input
                  placeholder="Что нужно доработать"
                  value={reworkComment}
                  onChange={(e) => setReworkComment(e.target.value)}
                />
              )}
            </p>
          ))}
        </section>
      )}
      {actions.length === 0 && (
        <p role="note">Действий для вашей роли в этом статусе нет.</p>
      )}
      {actionError && <p role="alert">{actionError}</p>}

      <section>
        <h3>История переходов</h3>
        {historyError && <p role="alert">{historyError}</p>}
        <ol>
          {history.map((h) => (
            <li key={h.id}>
              {historyLine(h.from_status, h.to_status)} — {fullNameOf(profiles, h.actor_id)},{' '}
              {new Date(h.created_at).toLocaleString()}
              {h.comment && <> · «{h.comment}»</>}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
