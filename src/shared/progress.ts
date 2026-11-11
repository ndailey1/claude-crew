// Levels and trophies: the game side of getting work done. All of it is worked out from what
// the crew has already recorded (tasks finished, to-do items done, schedules run and so on);
// nothing here changes how anyone works.

// XP for a teammate: finishing tasks is what counts, with a little for the effort in them.
export const xpOf = (usage: { tasks: number; turns: number }): number =>
  usage.tasks * 20 + usage.turns

// XP needed to reach a level (level 1 at 0, then 50, 150, 300, 500...): each level is 50 more
// than the last.
export const xpForLevel = (level: number): number => (50 * level * (level - 1)) / 2

export function levelOf(xp: number): number {
  let level = 1
  while (xpForLevel(level + 1) <= xp) level++
  return level
}

// How far through the current level, 0 to 1.
export function levelProgress(xp: number): number {
  const level = levelOf(xp)
  return (xp - xpForLevel(level)) / (xpForLevel(level + 1) - xpForLevel(level))
}

// What the trophies are judged on, counted from the crew's own records.
export interface Facts {
  // Tasks finished by everyone in the crew, and by each manager.
  tasks: number
  managerTasks: number[]
  topLevel: number
  delegated: boolean
  planApproved: boolean
  checklistDone: boolean
  scheduleRan: boolean
  todosDone: number
  crews: number
}

export interface Trophy {
  id: string
  name: string
  // How to earn it, in a few words.
  how: string
  earned: (f: Facts) => boolean
}

export const TROPHIES: Trophy[] = [
  { id: 'first-task', name: 'First day', how: 'Finish a first task', earned: (f) => f.tasks >= 1 },
  {
    id: 'ten-tasks',
    name: 'Getting things done',
    how: 'Finish 10 tasks',
    earned: (f) => f.tasks >= 10
  },
  {
    id: 'fifty-tasks',
    name: 'Well-oiled machine',
    how: 'Finish 50 tasks',
    earned: (f) => f.tasks >= 50
  },
  {
    id: 'whole-team',
    name: 'All hands',
    how: 'Every manager has finished a task',
    earned: (f) => f.managerTasks.length >= 2 && f.managerTasks.every((n) => n > 0)
  },
  {
    id: 'level-five',
    name: 'Rising star',
    how: 'A teammate reaches level 5',
    earned: (f) => f.topLevel >= 5
  },
  {
    id: 'delegated',
    name: 'Chain of command',
    how: 'The CEO hands a job to a manager',
    earned: (f) => f.delegated
  },
  {
    id: 'plan',
    name: 'Measure twice',
    how: 'Approve a plan before work starts',
    earned: (f) => f.planApproved
  },
  {
    id: 'checklist',
    name: 'Clean sweep',
    how: 'A teammate ticks off every step of a checklist',
    earned: (f) => f.checklistDone
  },
  {
    id: 'schedule',
    name: 'Like clockwork',
    how: 'A scheduled request runs',
    earned: (f) => f.scheduleRan
  },
  { id: 'todos', name: 'List tamer', how: 'Finish 5 to-do items', earned: (f) => f.todosDone >= 5 },
  { id: 'crews', name: 'Campus', how: 'Run 3 crews at once', earned: (f) => f.crews >= 3 }
]

export const earnedTrophies = (facts: Facts): string[] =>
  TROPHIES.filter((t) => t.earned(facts)).map((t) => t.id)
