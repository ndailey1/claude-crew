import { Crew, type CrewHost, type StoredAgent } from './crew'
import {
  addCrew,
  crewDir,
  cleanName,
  loadIndex,
  removeCrew,
  renameCrew,
  showCrew,
  type CrewIndex
} from './crews'
import { planBlock } from './plan'
import type { AccountCheck, CrewEvent, CrewList } from '../shared/types'

// How long the crew menu's counts wait for more changes before they are sent.
const LIST_DELAY_MS = 300

// Every saved crew, all running at once. One is on screen: the dashboard's calls go to it and
// only its events reach the dashboard. The others keep working; the crew menu shows who is
// busy and who needs the Owner, and their alerts still notify (see Alerts).
export class Fleet {
  private index: CrewIndex
  private crews = new Map<string, Crew>()
  private listTimer: NodeJS.Timeout | null = null
  private listSent = ''

  constructor(
    // To the dashboard.
    private send: (event: CrewEvent) => void,
    // Every crew's events, for notifications and the dock badge.
    private alert: (crewId: string, event: CrewEvent) => void
  ) {
    this.index = loadIndex()
    for (const c of this.index.crews) this.open(c.id)
  }

  get shownId(): string {
    return this.index.active
  }

  get shown(): Crew {
    return this.crews.get(this.index.active)!
  }

  // All crews, the one on screen first.
  get all(): [string, Crew][] {
    return [...this.crews].sort(
      ([a], [b]) => +(b === this.index.active) - +(a === this.index.active)
    )
  }

  private open(id: string): Crew {
    const host: CrewHost = {
      others: () => [...this.crews].flatMap(([k, c]) => (k === id ? [] : c.members())),
      list: () => this.list(),
      name: () => this.name(id),
      create: (name, roster) => this.create(name, roster)
    }
    const crew = new Crew(crewDir(id), (event) => this.event(id, event), host)
    this.crews.set(id, crew)
    return crew
  }

  private event(id: string, event: CrewEvent): void {
    this.alert(id, event)
    // The plan's usage is shared by every crew.
    if (id === this.index.active || event.type === 'rate_limit') this.send(event)
    if (event.type === 'agent' || event.type === 'permission' || event.type === 'roster')
      this.listChanged()
  }

  name(id: string): string {
    return this.index.crews.find((c) => c.id === id)?.name ?? 'Crew'
  }

  list(): CrewList {
    return {
      active: this.index.active,
      crews: this.index.crews.flatMap((c) => {
        const crew = this.crews.get(c.id)
        return crew ? [{ id: c.id, name: c.name, ...crew.summary() }] : []
      })
    }
  }

  // The crew menu's counts, sent when they change (a burst of changes is sent once).
  private listChanged(): void {
    if (this.listTimer) return
    this.listTimer = setTimeout(() => {
      this.listTimer = null
      this.sendList()
    }, LIST_DELAY_MS)
  }

  private sendList(): void {
    const crews = this.list()
    const json = JSON.stringify(crews)
    if (json === this.listSent) return
    this.listSent = json
    this.send({ type: 'crews', crews })
  }

  show(id: string): void {
    if (id === this.index.active) return
    if (!this.crews.has(id)) throw new Error('That crew is gone')
    this.index = showCrew(this.index, id)
    this.send({ type: 'switched', snapshot: this.shown.snapshot() })
  }

  private create(name: string, roster: StoredAgent[]): Crew {
    const [index, id] = addCrew(this.index, name, roster)
    this.index = index
    const crew = this.open(id)
    this.show(id)
    return crew
  }

  rename(id: string, name: string): void {
    const clean = cleanName(name)
    if (!clean) throw new Error('A crew needs a name')
    this.index = renameCrew(this.index, id, clean)
    this.sendList()
  }

  // Its worktrees stay on disk, and worktree clean-up keeps finding them.
  remove(id: string): void {
    const crew = this.crews.get(id)
    if (!crew) throw new Error('That crew is gone')
    if (id === this.index.active) throw new Error('Switch to another crew before removing this one')
    if (crew.busy())
      throw new Error(`${this.name(id)} is still working: switch to it and stop its work first`)
    const repos = crew.repos()
    crew.shutdown()
    this.index = removeCrew(this.index, id)
    this.crews.delete(id)
    this.shown.rememberRepos(repos)
    this.sendList()
  }

  // ---- What the Owner does for every crew at once ----

  // Away is about the Owner, not one crew: every crew keeps working without them.
  setAway(on: boolean): void {
    for (const [, crew] of this.all) crew.setAway(on)
  }

  isAway(): boolean {
    return this.shown.isAway()
  }

  // Signing in lets every crew's held queues go on.
  async checkPlan(): Promise<AccountCheck> {
    const result = await this.shown.checkPlan()
    if (!planBlock()) for (const [, crew] of this.all) crew.resumePlanPauses()
    return result
  }

  async maybeDailyBriefings(): Promise<void> {
    for (const [, crew] of this.all) await crew.maybeDailyBriefing().catch(() => false)
  }

  async runSchedules(): Promise<void> {
    for (const [, crew] of this.all) await crew.runSchedules().catch(() => undefined)
  }

  shutdown(): void {
    for (const [, crew] of this.all) crew.shutdown()
  }
}
