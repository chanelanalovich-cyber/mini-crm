import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { humanError } from '../lib/errorMapper';
import type { Task } from '../types';
import type { TaskStatus } from '../domain/permissions';

export function useTasks(filter?: { objectId?: string }) {
  const [data, setData] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    // RLS: manager — все, executor — только assignee_id = auth.uid() (AC-3)
    let query = supabase
      .from('tasks')
      .select('*,object:objects(id,name)')
      .order('created_at', { ascending: false });
    if (filter?.objectId) query = query.eq('object_id', filter.objectId);

    setError(null);
    const { data: rows, error: err } = await query;
    if (err) setError(humanError(err));
    else setData((rows ?? []) as Task[]);
    setLoading(false);
  }, [filter?.objectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function create(input: {
    object_id: string;
    title: string;
    description?: string | null;
    assignee_id: string;
  }): Promise<string | null> {
    // status всегда 'new' (RLS WITH CHECK); created_by подставит DEFAULT auth.uid()
    const { error: err } = await supabase.from('tasks').insert({
      object_id: input.object_id,
      title: input.title,
      description: input.description || null,
      assignee_id: input.assignee_id,
      status: 'new',
    });
    if (err) return humanError(err);
    await refresh();
    return null;
  }

  // Только manager (грант на 4 колонки); статус здесь не меняется никогда
  async function updateFields(
    id: string,
    fields: Partial<Pick<Task, 'title' | 'description' | 'assignee_id' | 'object_id'>>,
  ): Promise<string | null> {
    const { error: err } = await supabase.from('tasks').update(fields).eq('id', id);
    if (err) return humanError(err);
    await refresh();
    return null;
  }

  async function remove(id: string): Promise<string | null> {
    const { error: err } = await supabase.from('tasks').delete().eq('id', id);
    if (err) return humanError(err);
    await refresh();
    return null;
  }

  // Единственный путь смены статуса — RPC (ADR-02)
  async function transition(
    taskId: string,
    to: TaskStatus,
    comment?: string | null,
  ): Promise<string | null> {
    const { error: err } = await supabase.rpc('transition_task', {
      p_task_id: taskId,
      p_new_status: to,
      p_comment: comment ?? null,
    });
    if (err) return humanError(err);
    await refresh();
    return null;
  }

  return { data, error, loading, refresh, create, updateFields, remove, transition };
}
