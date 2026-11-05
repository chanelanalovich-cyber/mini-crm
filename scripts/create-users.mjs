// scripts/create-users.mjs — T-06: пользователи через admin API GoTrue.
//
// Запуск для локального стека (ничего копировать не нужно):
//   node scripts/create-users.mjs --password=<пароль трёх учёток>
//
// Запуск против облака:
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SERVICE_ROLE_KEY=<sb_secret_… или service_role> \
//   node scripts/create-users.mjs --password=<пароль>
//
// Пароль также можно положить в env SUPABASE_TEST_PASSWORD или в app/.env и
// запустить с `node --env-file=app/.env scripts/create-users.mjs`.
//
// Service role в репозитории НЕ хранится: для локального стека скрипт сам
// читает `supabase status` — ключ не попадает ни в файл, ни в историю команд.
// Роль кладётся в app_metadata (ADR-03): user_metadata пользователь меняет
// сам через updateUser, это была бы эскалация прав.

import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
const pwArg = args.find((a) => a.startsWith('--password='));
const LOCAL = args.includes('--local');

let SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || null;
let SERVICE_ROLE_KEY =
  process.env.SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || null;
let PASSWORD =
  process.env.SUPABASE_TEST_PASSWORD ||
  (pwArg ? pwArg.slice('--password='.length) : null);

// Локально CLI сам знает URL и service_role — берём оттуда, если не заданы.
// Против облака этот блок не срабатывает: URL и ключ приходят из env.
if ((LOCAL || !SUPABASE_URL || !SERVICE_ROLE_KEY) && !process.env.SUPABASE_URL) {
  try {
    const status = JSON.parse(
      execSync('supabase status -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString(),
    );
    SUPABASE_URL ||= status.API_URL;
    SERVICE_ROLE_KEY ||= status.SERVICE_ROLE_KEY;
  } catch {
    // CLI не установлен или стек не запущен — разберётся проверка ниже
  }
}

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error(
    'Не заданы SUPABASE_URL / SERVICE_ROLE_KEY.\n' +
      'Локально: запустите `supabase start`, затем `node scripts/create-users.mjs --password=<пароль>`.\n' +
      'Облако:  SUPABASE_URL=https://<ref>.supabase.co SERVICE_ROLE_KEY=<secret> node scripts/create-users.mjs --password=<пароль>',
  );
  process.exit(1);
}

if (!PASSWORD) {
  console.error(
    'Не задан пароль учёток. Передайте --password=<пароль> или env SUPABASE_TEST_PASSWORD.',
  );
  process.exit(1);
}

const USERS = [
  { email: 'manager@minicrm.test', role: 'manager', full_name: 'Анна Ковалёва' },
  { email: 'executor1@minicrm.test', role: 'executor', full_name: 'Иван Петров' },
  { email: 'executor2@minicrm.test', role: 'executor', full_name: 'Ольга Сидорова' },
];

async function adminCreate(user) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'apikey': SERVICE_ROLE_KEY,
      'authorization': `Bearer ${SERVICE_ROLE_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      email: user.email,
      password: PASSWORD,
      email_confirm: true,               // без писем: стек локальный/тестовый
      user_metadata: { full_name: user.full_name },
      app_metadata: { role: user.role }, // роль только тут (запрет 4 PROMPT.md)
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok && !(res.status === 422 && body.code === 422)) {
    console.error(`${user.email}: HTTP ${res.status} ${JSON.stringify(body)}`);
    return false;
  }
  if (res.status === 422) {
    console.log(`${user.email}: уже существует, пропущен`);
    return true;
  }
  console.log(`${user.email}: создан (role=${user.role})`);
  return true;
}

let ok = true;
for (const u of USERS) ok = (await adminCreate(u)) && ok;
process.exit(ok ? 0 : 1);
