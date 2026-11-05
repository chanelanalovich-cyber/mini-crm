import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { humanError } from '../lib/errorMapper';
import type { Profile } from '../types';

// Исполнители для выбора assignee + подписи авторов/акторов истории.
// Профиль не содержит email — он никому не нужен на экранах (SPEC §5).
export function useProfiles() {
  const [data, setData] = useState<Profile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setError(null);
    const { data: rows, error: err } = await supabase
      .from('profiles')
      .select('id,full_name')
      .order('full_name');
    if (err) setError(humanError(err));
    else setData(rows ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { data, error, loading, refresh };
}

export function fullNameOf(profiles: Profile[], id: string): string {
  return profiles.find((p) => p.id === id)?.full_name ?? '—';
}
