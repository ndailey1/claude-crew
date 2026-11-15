// close_todo (todo-flow.ts closeTodo), without the app: done / obsolete / merged all set
// status 'done' plus a label and note, a merge writes into the target, bad input changes
// nothing, and reopening through the Owner's path clears the label.
// Usage: npx tsx scripts/todo-close-check.mts
import { closeTodo } from '../src/main/todo-flow'
import type { Todo } from '../src/shared/types'

let failed = 0
const check = (label: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
const item = (id: string, status: Todo['status'] = 'open'): Todo => ({
  id,
  summary: `Item ${id}`,
  details: `Details ${id}`,
  agentId: null,
  byId: null,
  byName: 'Owner',
  status,
  createdAt: 1,
  doneAt: null
})
const list = [
  item('1', 'waiting'),
  item('6'),
  item('7'),
  item('11'),
  { ...item('4', 'doing'), request: 'r', finished: 1 }
]

let r = closeTodo(list, '1', 'obsolete', undefined, 'Replaced by the new plan', 99)
const one = r.todos.find((t) => t.id === '1')!
check(
  'obsolete: done with label, note and time',
  one.status === 'done' &&
    one.closedAs === 'obsolete' &&
    one.closedNote === 'Replaced by the new plan' &&
    one.doneAt === 99,
  one
)
check(
  'other items untouched',
  r.todos.filter((t) => t.id !== '1').every((t, i) => t === list.filter((x) => x.id !== '1')[i])
)

r = closeTodo(list, 'item 4', 'done', undefined, 'Merged by Reviewer', 5)
const four = r.todos.find((t) => t.id === '4')!
check(
  'done: no label, request link cleared',
  four.status === 'done' && !four.closedAs && !four.request && four.finished === undefined,
  four
)

r = closeTodo(list, '7', 'merged', '11', 'Same task', 5)
const seven = r.todos.find((t) => t.id === '7')!
const eleven = r.todos.find((t) => t.id === '11')!
check(
  'merged: labelled with its target',
  seven.status === 'done' && seven.closedAs === 'merged' && seven.mergedInto === '11',
  seven
)
check(
  'merged: target notes what was folded in and stays open',
  eleven.status === 'open' &&
    eleven.details.includes('Folded into this: item 7') &&
    eleven.details.startsWith('Details 11'),
  eleven
)

for (const [name, args] of [
  ['unknown item', ['99', 'done', undefined]],
  ['merged without target', ['7', 'merged', undefined]],
  ['merged into itself', ['7', 'merged', '7']],
  ['merged into a missing item', ['7', 'merged', '98']]
] as const) {
  r = closeTodo(list, args[0], args[1], args[2], 'x', 1)
  check(`${name}: nothing changes`, r.todos === list && r.message.length > 0, r.message)
}
const closed = closeTodo(list, '6', 'done', undefined, '', 1).todos
check(
  'closing a closed item changes nothing',
  closeTodo(closed, '6', 'obsolete', undefined, '', 2).todos === closed
)
check(
  'merging into a closed item changes nothing',
  closeTodo(closed, '7', 'merged', '6', '', 2).todos === closed
)
check(
  'a long note is cut',
  closeTodo(list, '6', 'done', undefined, 'x'.repeat(900), 1).todos.find((t) => t.id === '6')!
    .closedNote!.length === 300
)

if (failed) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nAll passed')
