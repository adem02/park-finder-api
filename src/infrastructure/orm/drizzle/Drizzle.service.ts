import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { drizzle, NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from './schema';
import { poolConfigFromEnv } from './pool-config';

/** The database, or the transaction a TransactionRunner opened: both expose the same queries. */
export type Database = PgDatabase<NodePgQueryResultHKT, typeof schema>;

@Injectable()
export class DrizzleService implements OnModuleDestroy {
  private readonly logger = new Logger(DrizzleService.name);
  private readonly pool: Pool;
  private readonly root: Database;
  /** Follows a call across its awaits: holds the transaction opened by runInTransaction, if any. */
  private readonly currentTransaction = new AsyncLocalStorage<Database>();

  constructor() {
    this.pool = new Pool(poolConfigFromEnv(process.env));
    // An idle connection cut by Supabase or the network emits 'error' on the pool; without a
    // listener Node crashes the process. The pool drops that connection and opens a new one.
    this.pool.on('error', (error) => {
      this.logger.warn(
        `Idle database connection lost, the pool will reconnect: ${error.message}`,
      );
    });
    this.root = drizzle(this.pool, { schema });
  }

  /**
   * What repositories query: the running transaction when there is one, the database otherwise.
   * A repository that opens its own transaction inside one gets a savepoint.
   */
  get db(): Database {
    return this.currentTransaction.getStore() ?? this.root;
  }

  async runInTransaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.currentTransaction.getStore()) return work();

    return this.root.transaction((tx) => this.currentTransaction.run(tx, work));
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
