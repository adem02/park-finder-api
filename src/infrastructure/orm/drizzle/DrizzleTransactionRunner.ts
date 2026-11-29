import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../application/gateway';
import { DrizzleService } from './Drizzle.service';

@Injectable()
export class DrizzleTransactionRunner implements TransactionRunner {
  constructor(private readonly drizzleService: DrizzleService) {}

  run<T>(work: () => Promise<T>): Promise<T> {
    return this.drizzleService.runInTransaction(work);
  }
}
