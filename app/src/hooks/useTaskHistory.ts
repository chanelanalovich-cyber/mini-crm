import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { humanError } from '../lib/errorMapper';
import type { TaskStatusHistoryRow } from '../types';

// Только SELECT — таблица append-only (AC-8); RLS отдаёт только историю
// видимых задач (AC-9).
export function useTaskHistory(taskId: string | undefined) {
  const [data, setData] = useState<TaskStatusHistoryRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    const { data: rows, error: err } = await supabase
      .from('task_status_history')
      .select('*')
      .eq('task_id', taskId)
      .order('created_at', { ascending: true });
    if (err) setError(humanError(err));
    else setData((rows ?? []) as TaskStatusHistoryRow[]);
    setLoading(false);
  }, [taskId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { data, error, loading, refresh };
}
