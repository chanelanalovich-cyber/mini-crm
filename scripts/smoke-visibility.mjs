// Дым-проверка этапа 3–4 через реальный HTTP-контур PostgREST (не UI):
// вход под каждой учёткой; executor видит только свои задачи и только
// объекты со своими задачами (AC-3/AC-4).
// Env: SUPABASE_URL, ANON_KEY, SUPABASE_TEST_PASSWORD.

const URL0 = process.env.SUPABASE_URL;
const ANON = process.env.ANON_KEY;
const PASS = process.env.SUPABASE_TEST_PASSWORD;
if (!URL0 || !ANON || !PASS) { console.error('env не заданы'); process.exit(2); }

async function login(email) {
  const res = await fetch(`${URL0}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASS }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${email}: HTTP ${res.status} ${body.msg ?? body.error_description ?? ''}`);
  return body.access_token;
}

function headers(token) {
  return { apikey: ANON, authorization: `Bearer ${token}` };
}

async function list(token, path) {
  const res = await fetch(`${URL0}/rest/v1/${path}`, { headers: headers(token) });
  if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status} ${await res.text()}`);
  return await res.json();
}

let fails = 0;
async function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${name}`);
  if (!cond) fails += 1;
}

const m = await login('manager@minicrm.test');
const e1 = await login('executor1@minicrm.test');
const e2 = await login('executor2@minicrm.test');
console.log('вход: 3/3 учётки.');

// JWT содержит role?
const payload = e2Payload(e2);
function e2Payload(tok) {
  return JSON.parse(Buffer.from(tok.split('.')[1], 'base64').toString('utf8'));
}
check('executor JWT app_metadata.role = executor', payload.app_metadata?.role === 'executor');

const mObjects = await list(m, 'objects?select=id,name');
const e1Objects = await list(e1, 'objects?select=id,name');
const e2Objects = await list(e2, 'objects?select=id,name');
const mTasks = await list(m, 'tasks?select=id,assignee_id,status');
const e1Tasks = await list(e1, 'tasks?select=id,assignee_id,status');
const e2Tasks = await list(e2, 'tasks?select=id,assignee_id,status');

// id исполнителей берём из JWT (sub)
const sub = (tok) => e2Payload(tok).sub;
const e1uuid = sub(e1);
const e2uuid = sub(e2);
const mId = sub(m);

check('manager видит 3 объекта', mObjects.length === 3);
check('executor1 видит подмножество объектов manager', isSubset(e1Objects, mObjects));
check('executor1 видит только свои 5 задач (по сиду)', e1Tasks.length === 5);
check('все задачи executor1 — his', e1Tasks.every((t) => t.assignee_id === e1uuid));
check('все задачи executor2 — его, а не executor1', e2Tasks.every((t) => t.assignee_id === e2uuid));
check('task наборы не пересекаются', !e1Tasks.some((t) => t.assignee_id === e2uuid));
check('у manager все 9 задач', mTasks.length === 9);

const e1Chatohka = e1Tasks[0];
if (e1Chatohka) {
  const res = await fetch(`${URL0}/rest/v1/tasks?id=eq.${e1Chatohka.id}`, {
    method: 'PATCH',
    headers: { ...headers(e1), 'content-type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ title: 'взлом' }),
  });
  const rows = await res.json();
  check('executor PATCH своей задачи → 0 строк', Array.isArray(rows) && rows.length === 0);
}

// история executor1 по своей задаче
const hisTask = e1Tasks.find((t) => t.status !== 'new');
const hist = await list(e1, `task_status_history?task_id=eq.${hisTask.id}&order=created_at.asc`);
check('история видна исполнителю (AC-9)', hist.length >= 2);

console.log(fails === 0 ? 'SMOKE OK' : `SMOKE FAILED: ${fails}`);
process.exit(fails === 0 ? 0 : 1);

function isSubset(a, b) {
  const ids = new Set(b.map((x) => x.id));
  return a.every((x) => ids.has(x.id));
}
