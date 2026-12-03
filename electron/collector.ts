export interface CollectionResult<T> {
  value?: T;
  error?: string;
}

export interface CollectorOptions {
  timeoutMs: number;
  cacheMs: number;
}

interface PendingCollection<T> {
  result: Promise<CollectionResult<T>>;
  waits: Map<number, Promise<CollectionResult<T>>>;
}

/** 超时后仍保留原任务，直到它真正结束，避免反复轮询积压系统查询。 */
export class BoundedCollector<T> {
  private pending?: PendingCollection<T>;
  private cached?: CollectionResult<T>;
  private expiresAt = 0;

  public constructor(
    private readonly readValue: () => Promise<T>,
    private readonly options: CollectorOptions,
  ) {}

  public read(force = false, timeoutMs = this.options.timeoutMs): Promise<CollectionResult<T>> {
    if (this.pending) return this.waitFor(this.pending, timeoutMs);
    if (!force && this.cached && Date.now() < this.expiresAt) {
      return Promise.resolve(this.cached);
    }

    const result = Promise.resolve().then(this.readValue).then(
      (value: T): CollectionResult<T> => ({ value }),
      (): CollectionResult<T> => ({ error: '系统未能返回此项信息' }),
    );
    const pending: PendingCollection<T> = { result, waits: new Map() };
    this.pending = pending;
    void result.then((value: CollectionResult<T>): void => {
      this.cached = value;
      this.expiresAt = Date.now() + this.options.cacheMs;
      this.pending = undefined;
    });
    return this.waitFor(pending, timeoutMs);
  }

  private waitFor(pending: PendingCollection<T>, timeoutMs: number): Promise<CollectionResult<T>> {
    const existing = pending.waits.get(timeoutMs);
    if (existing) return existing;
    // 静态详情与实时监测可使用不同等待时间；每个期限只建立一个等待器。
    const visible = new Promise<CollectionResult<T>>((resolve): void => {
      const timer = setTimeout((): void => { resolve({ error: '读取超时，当前数据不可用' }); }, timeoutMs);
      void pending.result.then((value: CollectionResult<T>): void => {
        clearTimeout(timer);
        resolve(value);
      });
    });
    pending.waits.set(timeoutMs, visible);
    return visible;
  }
}
