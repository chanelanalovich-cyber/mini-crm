// Типы строк PostgREST — зеркалят схему данных (SPEC §5).
import type { TaskStatus } from './domain/permissions';

export interface Profile {
  id: string;
  full_name: string;
}

export interface CrmObject {
  id: string;
  name: string;
  address: string | null;
  created_by: string;
  created_at: string;
}

export interface Task {
  id: string;
  object_id: string;
  title: string;
  description: string | null;
  assignee_id: string;
  status: TaskStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
  // при select с вложенным объектом
  object?: Pick<CrmObject, 'id' | 'name'>;
}

export interface TaskStatusHistoryRow {
  id: string;
  task_id: string;
  from_status: TaskStatus | null;
  to_status: TaskStatus;
  actor_id: string;
  comment: string | null;
  created_at: string;
}
