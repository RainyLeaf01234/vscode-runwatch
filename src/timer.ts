export class RunTimer {
  private readonly starts = new WeakMap<object, number>();
  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  start(execution: object): void {
    this.starts.set(execution, this.now());
  }

  end(execution: object): number | undefined {
    const start = this.starts.get(execution);
    if (start === undefined) {
      return undefined;
    }
    this.starts.delete(execution);
    return this.now() - start;
  }
}
