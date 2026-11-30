import fs from 'node:fs';
import path from 'node:path';
import type { Order, Receipt } from './types.js';

/**
 * Tiny JSON file store. Orders and receipts live in two files under DATA_DIR
 * (git-ignored) and are rewritten atomically (tmp file + rename) so a crashed
 * demo run cannot leave half-written JSON behind.
 *
 * Not a database: single process, single demo. A production build would swap
 * this for Postgres and a unique index on receipts.signature.
 */

interface StoreShape {
  orders: Record<string, Order>;
  receipts: Record<string, Receipt>;
}

function emptyStore(): StoreShape {
  return { orders: {}, receipts: {} };
}

export class OrderStore {
  private readonly file: string;
  private readonly receiptFile: string;
  private data: StoreShape;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'orders.json');
    this.receiptFile = path.join(dataDir, 'receipts.json');
    fs.mkdirSync(dataDir, { recursive: true });
    this.data = {
      orders: this.readJson<Record<string, Order>>(this.file, {}),
      receipts: this.readJson<Record<string, Receipt>>(this.receiptFile, {}),
    };
  }

  private readJson<T>(file: string, fallback: T): T {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      if (!raw.trim()) return fallback;
      return JSON.parse(raw) as T;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
      throw err;
    }
  }

  private writeAtomic(file: string, value: unknown): void {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, file);
  }

  private persist(): void {
    this.writeAtomic(this.file, this.data.orders);
    this.writeAtomic(this.receiptFile, this.data.receipts);
  }

  // ---- orders -------------------------------------------------------------

  insertOrder(order: Order): Order {
    this.data.orders[order.id] = order;
    this.persist();
    return order;
  }

  getOrder(id: string): Order | undefined {
    const found = this.data.orders[id];
    return found ? structuredClone(found) : undefined;
  }

  findOrderByNo(orderNo: string): Order | undefined {
    const found = Object.values(this.data.orders).find((o) => o.orderNo === orderNo);
    return found ? structuredClone(found) : undefined;
  }

  listOrders(): Order[] {
    return Object.values(this.data.orders)
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((o) => structuredClone(o));
  }

  updateOrder(id: string, patch: Partial<Order>): Order {
    const current = this.data.orders[id];
    if (!current) throw new Error(`order not found: ${id}`);
    const next: Order = { ...current, ...patch };
    this.data.orders[id] = next;
    this.persist();
    return structuredClone(next);
  }

  // ---- receipts -----------------------------------------------------------

  getReceipt(id: string): Receipt | undefined {
    const found = this.data.receipts[id];
    return found ? structuredClone(found) : undefined;
  }

  getReceiptBySignature(signature: string): Receipt | undefined {
    const found = Object.values(this.data.receipts).find((r) => r.signature === signature);
    return found ? structuredClone(found) : undefined;
  }

  listReceipts(): Receipt[] {
    return Object.values(this.data.receipts).map((r) => structuredClone(r));
  }

  /** Insert once per id. Returns the stored receipt (existing one wins). */
  insertReceiptIfAbsent(receipt: Receipt): { receipt: Receipt; created: boolean } {
    const existingById = this.data.receipts[receipt.id];
    if (existingById) return { receipt: structuredClone(existingById), created: false };
    const existingBySig = Object.values(this.data.receipts).find((r) => r.signature === receipt.signature);
    if (existingBySig) return { receipt: structuredClone(existingBySig), created: false };
    this.data.receipts[receipt.id] = receipt;
    this.persist();
    return { receipt: structuredClone(receipt), created: true };
  }

  reset(): void {
    this.data = emptyStore();
    this.persist();
  }
}

export type { StoreShape };
