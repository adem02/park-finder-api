/**
 * Unit of work: every repository write made inside `work` commits together, or none does.
 * Calls nested in a running transaction join it.
 */
export interface TransactionRunner {
  run<T>(work: () => Promise<T>): Promise<T>;
}
