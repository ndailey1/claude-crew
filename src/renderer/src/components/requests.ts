import type { RequestTask } from '../../../shared/types'

// "3 handed out · 1 done · 1 failed · 1 working": the counts a request shows, zero ones left out.
export function requestCounts(tasks: RequestTask[]): string {
  const n = (s: RequestTask['status']): number => tasks.filter((t) => t.status === s).length
  const parts = [`${tasks.length} handed out`]
  if (n('done')) parts.push(`${n('done')} done`)
  if (n('failed')) parts.push(`${n('failed')} failed`)
  if (n('working')) parts.push(`${n('working')} working`)
  if (n('waiting')) parts.push(`${n('waiting')} waiting`)
  return parts.join(' · ')
}

export const TASK_STATUS: Record<RequestTask['status'], string> = {
  working: 'Working on it',
  waiting: 'Waiting to start',
  done: 'Done',
  failed: 'Failed or stopped'
}
