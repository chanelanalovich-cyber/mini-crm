import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useObjects } from '../hooks/useObjects';

// T-13: список объектов; manager — CRUD, executor — только чтение (AC-4).
export function ObjectsPage() {
  const { role } = useAuth();
  const { data, error, loading, create, update, remove } = useObjects();
  const isManager = role === 'manager';

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAddress, setEditAddress] = useState('');

  async function onCreate() {
    setFormError(null);
    const err = await create(name.trim(), address.trim());
    if (err) setFormError(err);
    else {
      setName('');
      setAddress('');
    }
  }

  async function onSaveEdit(id: string) {
    setFormError(null);
    const err = await update(id, editName.trim(), editAddress.trim());
    if (err) setFormError(err);
    else setEditingId(null);
  }

  async function onDelete(id: string) {
    setFormError(null);
    const err = await remove(id);
    if (err) setFormError(err);
  }

  return (
    <main style={{ maxWidth: 720, margin: '0 auto' }}>
      <h1>Объекты</h1>
      {loading && <p>Загрузка…</p>}
      {error && <p role="alert">{error}</p>}

      {isManager && (
        <section>
          <h2>Новый объект</h2>
          <label>Название
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>Адрес
            <input value={address} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <button onClick={onCreate} disabled={!name.trim()}>Создать</button>
        </section>
      )}
      {formError && <p role="alert">{formError}</p>}

      {!loading && !error && data.length === 0 && <p>Объектов пока нет.</p>}
      <ul>
        {data.map((o) =>
          editingId === o.id ? (
            <li key={o.id}>
              <label>Название
                <input value={editName} onChange={(e) => setEditName(e.target.value)} />
              </label>
              <label>Адрес
                <input value={editAddress} onChange={(e) => setEditAddress(e.target.value)} />
              </label>
              <button onClick={() => onSaveEdit(o.id)} disabled={!editName.trim()}>Сохранить</button>
              <button onClick={() => setEditingId(null)}>Отменить</button>
            </li>
          ) : (
            <li key={o.id}>
              <Link to={`/objects/${o.id}`}>{o.name}</Link>
              {o.address ? ` — ${o.address}` : ''}
              {isManager && (
                <>
                  {' '}
                  <button onClick={() => { setEditingId(o.id); setEditName(o.name); setEditAddress(o.address ?? '' ); }}>
                    Править
                  </button>{' '}
                  <button onClick={() => onDelete(o.id)}>Удалить</button>
                </>
              )}
            </li>
          ),
        )}
      </ul>
    </main>
  );
}
