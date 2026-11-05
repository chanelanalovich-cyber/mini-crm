import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { humanError } from '../lib/errorMapper';
import type { CrmObject } from '../types';

// M5: PostgREST SDK — уже репозиторий; обёрток над ним не заводим (запрет 8).
export function useObjects() {
  const [data, setData] = useState<CrmObject[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    // RLS: manager видит все, executor — только объекты со своими задачами (AC-4)
    setError(null);
    const { data: rows, error: err } = await supabase
      .from('objects')
      .select('*')
      .order('created_at', { ascending: false });
    if (err) setError(humanError(err));
    else setData((rows ?? []) as CrmObject[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function create(name: string, address: string): Promise<string | null> {
    // created_by подставляет DEFAULT auth.uid(); WITH CHECK требует его же (I7)
    const { error: err } = await supabase.from('objects').insert({ name, address: address || null });
    if (err) return humanError(err);
    await refresh();
    return null;
  }

  async function update(id: string, name: string, address: string): Promise<string | null> {
    const { error: err } = await supabase
      .from('objects')
      .update({ name, address: address || null })
      .eq('id', id);
    if (err) return humanError(err);
    await refresh();
    return null;
  }

  async function remove(id: string): Promise<string | null> {
    const { error: err } = await supabase.from('objects').delete().eq('id', id);
    if (err) return humanError(err); // 23503 → «Сначала удалите или перенесите задачи»
    await refresh();
    return null;
  }

  return { data, error, loading, refresh, create, update, remove };
}
