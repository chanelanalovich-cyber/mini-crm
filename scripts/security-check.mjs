// T-17 · Скрипт-тест обхода прав: 8 проверок против РЕАЛЬНОГО API PostgREST.
// Все попытки — так, как их сделает проверяющий из DevTools: сырые HTTP-запросы.
// Env: SUPABASE_URL, ANON_KEY, SUPABASE_TEST_PASSWORD.
// Запуск: `node scripts/security-check.mjs | tee docs/security-check.txt`

const BASE = process.env.SUPABASE_URL;
const ANON = process.env.ANON_KEY;
const PASS = process.env.SUPABASE_TEST_PASSWORD;
if (!BASE || !ANON || !PASS) { console.error('env не заданы'); process.exit(2); }

async function login(email) {
  const res = await fetch(`${BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASS }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`login ${email}: HTTP ${res.status}`);
  return body.access_token;
}

const hh = (token) => ({ apikey: ANON, authorization: `Bearer ${token}` });

let fails = 0;
function verdict(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) fails += 1;
}

// словарь данных: где живут тестовые сущности
const m = await login('manager@minicrm.test');
const e1 = await login('executor1@minicrm.test');
const e2 = await login('executor2@minicrm.test');

async function list(token, path) {
  const res = await fetch(`${BASE}/rest/v1/${path}`, { headers: hh(token) });
  if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
  return await res.json();
}

const e1Tasks = await list(e1, 'tasks?select=id,status&order=created_at.asc');
const hisTask = e1Tasks.find((t) => t.status === 'in_progress') ?? e1Tasks[0];
if (!hisTask) throw new Error('нет задач executor1 — прогоните сид');
const objects = await list(m, 'objects?select=id&order=created_at.desc');
const objWithTasks = objects[0]; // без гарантии наличия задач — проверим ниже
const objsWithTasks = await list(m, 'tasks?select=object_id&limit=1');
const objId = objsWithTasks[0]?.object_id ?? objWithTasks?.id;
if (!objId) throw new Error('нет объектов — прогоните сид');

// 1. Чужой GET задачи → [] (RLS отфильтровал)
{
  const res = await fetch(`${BASE}/rest/v1/tasks?id=eq.${hisTask.id}&select=*`, { headers: hh(e2) });
  const rows = await res.json();
  verdict('1. чужой GET задачи → []', res.ok && Array.isArray(rows) && rows.length === 0, `rows=${rows.length}`);
}

// 2. Чужой PATCH задачи → 0 строк (нет UPDATE-политики для исполнителя)
{
  const res = await fetch(`${BASE}/rest/v1/tasks?id=eq.${hisTask.id}`, {
    method: 'PATCH',
    headers: { ...hh(e2), 'content-type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ title: 'взлом' }),
  });
  const rows = await res.json();
  verdict('2. чужой PATCH задачи → 0 строк', res.ok && Array.isArray(rows) && rows.length === 0, `rows=${rows.length}`);
}

// 3. Прямой PATCH со status → 42501 (нет права на колонку)
{
  const res = await fetch(`${BASE}/rest/v1/tasks?id=eq.${hisTask.id}`, {
    method: 'PATCH',
    headers: { ...hh(m), 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'done' }),
  });
  const body = await res.json().catch(() => null);
  // PostgREST даёт HTTP 403 с кодом Postgres 42501 в теле — сверяем body.code
  verdict('3. PATCH status напрямую → 42501', body?.code === '42501', `HTTP=${res.status} код=${body?.code}`);
}

// статусы задач не изменились после попыток 2–3?
{
  const check = await list(m, `tasks?id=eq.${hisTask.id}&select=status`);
  verdict('3b. статус не изменился', check[0]?.status === hisTask.status, `status=${check[0]?.status}`);
}

// 4. PATCH истории → 0 строк (UPDATE-грант есть, политики НЕТ — молча)
{
  const hist = await list(m, `task_status_history?task_id=eq.${hisTask.id}&select=id&limit=1`);
  const res = await fetch(`${BASE}/rest/v1/task_status_history?id=eq.${hist[0].id}`, {
    method: 'PATCH',
    headers: { ...hh(m), 'content-type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ comment: 'подделка' }),
  });
  const rows = await res.json();
  verdict('4. PATCH истории → 0 строк', res.ok && Array.isArray(rows) && rows.length === 0, `rows=${rows.length}`);
}

// 5. DELETE истории → 0 строк
{
  const hist = await list(m, `task_status_history?task_id=eq.${hisTask.id}&select=id&limit=1`);
  const res = await fetch(`${BASE}/rest/v1/task_status_history?id=eq.${hist[0].id}`, {
    method: 'DELETE',
    headers: { ...hh(m), Prefer: 'return=representation' },
  });
  const rows = await res.json();
  verdict('5. DELETE истории → 0 строк', res.ok && Array.isArray(rows) && rows.length === 0, `rows=${rows.length}`);
}

// 6. INSERT в историю → 42501 (INSERT отозван)
{
  const res = await fetch(`${BASE}/rest/v1/task_status_history`, {
    method: 'POST',
    headers: { ...hh(m), 'content-type': 'application/json' },
    body: JSON.stringify({
      task_id: hisTask.id, from_status: 'new', to_status: 'done', actor_id: '00000000-0000-0000-0000-000000000000',
    }),
  });
  const body = await res.json().catch(() => null);
  verdict('6. INSERT в историю → 42501', body?.code === '42501', `HTTP=${res.status} код=${body?.code}`);
}

// 7. DELETE объекта с задачами → 23503 (FK ON DELETE RESTRICT)
{
  const res = await fetch(`${BASE}/rest/v1/objects?id=eq.${objId}`, {
    method: 'DELETE', headers: hh(m),
  });
  const body = await res.json().catch(() => null);
  verdict('7. DELETE объекта с задачами → 23503', res.status === 409 && body?.code === '23503',
    `код=${res.status} ${body?.code ?? ''}`);
}

// 8. POST объекта исполнителем → 42501 (RLS INSERT-политика только manager)
{
  const res = await fetch(`${BASE}/rest/v1/objects`, {
    method: 'POST',
    headers: { ...hh(e1), 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'взлом', address: null }),
  });
  const body = await res.json().catch(() => null);
  verdict('8. POST объекта исполнителем → 42501', body?.code === '42501', `HTTP=${res.status} код=${body?.code}`);
}

console.log(fails === 0 ? '— СКРИПТ-ТЕСТ ПРАВ: 8/8 passed —' : `— ТЕСТ ПАЛ: ${8 - fails}/8 passed —`);
process.exit(fails === 0 ? 0 : 1);
