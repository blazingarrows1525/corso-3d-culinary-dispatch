export interface SqlRunResult {
  changes: number;
}

export interface DbClient {
  readonly dialect: "postgres" | "sqlite";
  get<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T | undefined>;
  all<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<SqlRunResult>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
