import type { AgentSnapshot, Todo } from '../../../shared/types'
import { Modal } from './Modal'
import { TodoList } from './TodoList'

interface Props {
  agentId: string
  name: string
  todos: Todo[]
  crew: AgentSnapshot[]
  onClose: () => void
}

// A manager's own to-do list: its items in full, where the crew's queue on the Board shows one
// line each.
export function TodoDialog({ agentId, name, todos, crew, onClose }: Props): React.JSX.Element {
  return (
    <Modal label={`${name}'s to-do list`} onClose={onClose} closeOnBackdrop className="history">
      <header className="panel-head">
        <span>{name} · To-do</span>
      </header>
      <div className="modal-body history-body">
        <TodoList
          todos={todos.filter((t) => t.agentId === agentId)}
          crew={crew}
          detailed
          empty={`Nothing on ${name}'s list. Things you send here from their Comms, and fixes or improvements they suggest while working, are kept here in full.`}
        />
      </div>
      <footer className="panel-foot">
        <button onClick={onClose}>Close</button>
      </footer>
    </Modal>
  )
}
