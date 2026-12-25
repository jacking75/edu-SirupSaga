import type { SessionState } from "../net/SessionMachine";

interface Task { ms: number; fn: () => void; handle?: ReturnType<typeof setInterval> }

/**
 * 기능별 주기 작업을 세션 수명에 묶는다. 입장(Entering) 뒤부터 돌고 Leaving·Closed에서 모두 멈춘다.
 * 다음 세션이 시작되면 같은 작업을 다시 시작한다.
 */
export class Scheduler {
  private readonly tasks: Task[] = [];
  private running = false;

  /** 주기 작업을 등록한다. 반환 함수로 등록을 해제한다. */
  every(ms: number, fn: () => void): () => void {
    const task: Task = { ms, fn };
    this.tasks.push(task);
    if (this.running) this.start(task);
    return () => { this.stop(task); const index = this.tasks.indexOf(task); if (index >= 0) this.tasks.splice(index, 1); };
  }

  /** SessionMachine 상태 변화(`SessionEvents.state`)를 그대로 넘긴다. */
  sync(state: SessionState): void {
    const active = state === "Entering" || state === "Active" || state === "Transferring" || state === "Recovering";
    if (active && !this.running) { this.running = true; for (const task of this.tasks) this.start(task); }
    else if (!active && this.running) { this.running = false; for (const task of this.tasks) this.stop(task); }
  }

  private start(task: Task): void { if (!task.handle) task.handle = setInterval(task.fn, task.ms); }
  private stop(task: Task): void { if (task.handle) clearInterval(task.handle); task.handle = undefined; }
}
