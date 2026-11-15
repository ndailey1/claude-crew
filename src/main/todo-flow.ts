// When a to-do item the CEO is working on is done: every task it handed out has finished AND
// the CEO has nothing more to do for the request (no step of its own running or waiting, such
// as the report on the last task, which may lead to a further delegation).
export function todoDone(finished: number, handedOut: number, ceoHasWork: boolean): boolean {
  return !ceoHasWork && handedOut > 0 && finished >= handedOut
}
