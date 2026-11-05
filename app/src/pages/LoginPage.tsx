import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';

// AC-2: вход по email/паролю, регистрации НЕТ (ни формы, ни ссылки).
// Signup отключён и в конфиге проекта — /auth/v1/signup закрыт.
export function LoginPage() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await signIn(email.trim(), password);
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <main style={{ maxWidth: 360, margin: '80px auto' }}>
      <h1>мини-CRM — Объекты и задачи</h1>
      <form onSubmit={onSubmit}>
        <label> Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username"
          />
        </label>
        <label> Пароль
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        </label>
        <button type="submit" disabled={busy}>
          {busy ? 'Входим…' : 'Войти'}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}
