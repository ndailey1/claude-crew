import type { Todo } from '../shared/types'

// When a to-do item the CEO is working on is done: every task it handed out has finished AND
// the CEO has nothing more to do for the request (no step of its own running or waiting, such
// as the report on the last task, which may lead to a further delegation).
// A failed task nobody re-sent (`unretried`) keeps the item from being done.
export function todoDone(
  finished: number,
  handedOut: number,
  ceoHasWork: boolean,
  unretried = 0
): boolean {
  return !ceoHasWork && handedOut > 0 && finished >= handedOut && unretried === 0
}

// What becomes of an item under way once a task has ended: 'done', 'open' (everything handed
// out is in and the CEO is through, but a failed task was never re-sent, or nothing is left
// to wait for), or 'wait' (more work to come).
export function todoVerdict(
  finished: number,
  handedOut: number,
  ceoHasWork: boolean,
  unretried: number
): 'done' | 'open' | 'wait' {
  if (todoDone(finished, handedOut, ceoHasWork, unretried)) return 'done'
  return !ceoHasWork && finished >= handedOut ? 'open' : 'wait'
}

// What becomes of an item under way when the CEO's turn for its request ends: 'open' if the
// turn failed, otherwise as todoVerdict says. A task that failed fast and was re-sent counts,
// so a first task no longer active (handedOut 0) does not by itself reopen the item.
export function ceoTurnEnd(
  ok: boolean,
  finished: number,
  handedOut: number,
  ceoHasWork: boolean,
  unretried: number
): 'done' | 'open' | 'wait' {
  if (!ok) return 'open'
  return todoVerdict(finished, handedOut, ceoHasWork, unretried)
}

// Items under way whose request has no work left anywhere (no queued, running or held task, no
// CEO step): they would say "doing" for ever. `alive` says whether a request still has work.
export function staleTodos(todos: Todo[], alive: (request: string) => boolean): Todo[] {
  return todos.filter((t) => t.status === 'doing' && !(t.request && alive(t.request)))
}

// start_todo on an item: what the CEO's call does. An item under way is re-linked to the CEO's
// current request when that is a different one.
export function takeKind(todo: Todo, request: string | undefined): 'already' | 'relink' | 'take' {
  if (todo.status !== 'doing') return 'take'
  return !request || todo.request === request ? 'already' : 'relink'
}

const NOTE_MAX = 300

// The crew tool close_todo: the CEO closes an item as done, obsolete, or folded into another
// item. All three set status 'done' (so every view and the Owner's Reopen keep working) with
// a label and the CEO's note. Returns the new list and what to tell the CEO.
export function closeTodo(
  todos: Todo[],
  item: string,
  as: 'done' | 'obsolete' | 'merged',
  into: string | undefined,
  note: string,
  now: number
): { todos: Todo[]; message: string } {
  const num = (v: string): string => String(v).replace(/\D/g, '')
  const todo = todos.find((t) => t.id === num(item))
  if (!todo) return { todos, message: `No item ${item} on the to-do list (see read_todos).` }
  if (todo.status === 'done') return { todos, message: `Item ${todo.id} is already closed.` }
  const target = as === 'merged' ? todos.find((t) => t.id === num(into ?? '')) : undefined
  if (as === 'merged') {
    if (!target) return { todos, message: `Not closed: say which item it is folded into (into).` }
    if (target.id === todo.id)
      return { todos, message: 'Not closed: an item cannot merge into itself.' }
    if (target.status === 'done')
      return { todos, message: `Not closed: item ${target.id} is already closed.` }
  }
  const reason = note.trim().slice(0, NOTE_MAX)
  const closed: Todo = {
    ...todo,
    status: 'done',
    doneAt: now,
    request: undefined,
    finished: undefined,
    closedAs: as === 'done' ? undefined : as,
    closedNote: reason || undefined,
    mergedInto: target?.id
  }
  const fold = target
    ? `\n\nFolded into this: item ${todo.id} (${todo.summary})${reason ? `. ${reason}` : ''}`
    : ''
  return {
    todos: todos.map((t) =>
      t.id === todo.id
        ? closed
        : target && t.id === target.id
          ? { ...t, details: t.details + fold }
          : t
    ),
    message:
      `Item ${todo.id} closed as ${as === 'merged' ? `merged into item ${target?.id}` : as}. ` +
      'The Owner can reopen it from the list.'
  }
}
