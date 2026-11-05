import { Navigate, Route, Routes, Link, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './auth/AuthContext';
import { LoginPage } from './pages/LoginPage';
import { ObjectsPage } from './pages/ObjectsPage';
import { ObjectPage } from './pages/ObjectPage';
import { TaskPage } from './pages/TaskPage';
import { MyTasksPage } from './pages/MyTasksPage';

// M3 guard: нет сессии → /login; есть на /login → /
function RequireAuth({ children }: { children: ReactNode }) {
  const { session, role, loading } = useAuth();
  if (loading) return <p>Загрузка…</p>;
  if (!session) return <Navigate to="/login" replace />;
  if (!role)
    return (
      <>
        <Nav />
        <p>
          У вашей учётки не назначена роль (app_metadata.role). Попросите руководителя
          назначить её SQL-обновлением raw_app_meta_data и войдите заново.
        </p>
      </>
    );
  return <>{children}</>;
}

function Nav() {
  const { session, signOut } = useAuth();
  const user = session?.user?.user_metadata?.full_name ?? session?.user?.email ?? '';
  return (
    <nav>
      <Link to="/">Объекты</Link>
      <Link to="/my-tasks">Мои задачи</Link>
      <span> | {user}</span>
      <button onClick={() => signOut()}>Выйти</button>
    </nav>
  );
}

export function App() {
  const { session, loading } = useAuth();
  const location = useLocation();

  if (loading) return <p>Загрузка…</p>;
  if (session && location.pathname === '/login') return <Navigate to="/" replace />;

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <ObjectsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/objects/:objectId"
        element={
          <RequireAuth>
            <ObjectPage />
          </RequireAuth>
        }
      />
      <Route
        path="/tasks/:taskId"
        element={
          <RequireAuth>
            <TaskPage />
          </RequireAuth>
        }
      />
      <Route
        path="/my-tasks"
        element={
          <RequireAuth>
            <MyTasksPage />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
