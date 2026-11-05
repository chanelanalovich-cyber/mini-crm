import { describe, it, expect } from 'vitest';
import { availableActions, type TaskStatus } from './permissions';

// T-12 DoD: 10 комбинаций статус × роль зелёные.
// AC-5: у исполнителя в «Новая» нет «Принять».
describe('availableActions — 5 статусов × 2 роли', () => {
  const cases: Array<[TaskStatus, 'manager' | 'executor', string[]]> = [
    ['new', 'manager', []],
    ['new', 'executor', ['Взять в работу']],
    ['in_progress', 'manager', []],
    ['in_progress', 'executor', ['Отправить на проверку']],
    ['on_review', 'manager', ['Принять', 'Вернуть на доработку']],
    ['on_review', 'executor', []],
    ['rework', 'manager', []],
    ['rework', 'executor', ['Возобновить работу']],
    ['done', 'manager', []],
    ['done', 'executor', []],
  ];

  it.each(cases)('%s / %s -> %j', (status, role, labels) => {
    const actions = availableActions(status, role);
    expect(actions.map((a) => a.label)).toEqual(labels);
  });

  it('нет роли — нет кнопок', () => {
    expect(availableActions('new', null)).toEqual([]);
  });

  it('возврат на доработку требует комментарий — кнопка одна, форма доп. состояния на экране', () => {
    const a = availableActions('on_review', 'manager');
    const rework = a.find((x) => x.to === 'rework');
    expect(rework).toEqual({ to: 'rework', label: 'Вернуть на доработку' });
  });
});
