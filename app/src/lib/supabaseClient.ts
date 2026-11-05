import { createClient } from '@supabase/supabase-js';

// NFR-05 / запрет 9 PROMPT.md: только anon key. service_role во фронтенде
// никогда не появляется: он ничего не должен уметь в браузере.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Ошибка остаётся видимой в консоли, но не роняет бандл на сборке
  console.error(
    'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY не заданы. ' +
      'Скопируйте .env.example в .env.local и заполните из Supabase Dashboard → Project Settings → API.',
  );
}

export const supabase = createClient(
  supabaseUrl ?? 'http://localhost-unconfigured',
  supabaseAnonKey ?? 'unconfigured',
);
