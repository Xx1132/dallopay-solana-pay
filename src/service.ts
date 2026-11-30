import { randomInt, randomUUID } from 'node:crypto';
import { generateKeyPairSigner } from '@solana/kit';
import { AmountError, formatAmountDisplay, formatAmountExact, parseAmountToBaseUnits } from './amount.js';
import type { AppConfig } from './config.js';
import type { ChainClient } from './chain.js';
import { buildPayUrl, parsePayUrl } from './link.js';
import { buildReceipt } from './receipt.js';
import type { OrderStore } from './store.js';
import type { CheckResult, Order, Receipt } from './types.js';
import { checkOrderPayment } from './verify.js';

export class ValidationError extends Error {}

export interface CreateOrderInput {
  /** Decimal string as typed by the seller, e.g. "0.10". */
  amount: string;
  /** Optional order note (item name / invoice reference). */
  note?: string;
}

export interface OrderView {
  order: Order;
  payUrl: string;
  receipt: Receipt | null;
}

export interface CheckOrderOutcome extends OrderView {
  result: CheckResult;
}

export interface ServiceOptions {
  store: OrderStore;
  chain: ChainClient;
  config: AppConfig;
  now?: () => Date;
}

function dateStamp(date: Date): string {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
}

function orderNoFor(date: Date): string {
  return `DP-${dateStamp(date)}-${randomInt(0, 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

/**
 * Business logic: create a payment request, check it on chain, issue a receipt
 * exactly once.
 */
export class PaymentService {
  private readonly store: OrderStore;
  private readonly chain: ChainClient;
  private readonly config: AppConfig;
  private readonly now: () => Date;
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(options: ServiceOptions) {
    this.store = options.store;
    this.chain = options.chain;
    this.config = options.config;
    this.now = options.now ?? (() => new Date());
  }

  /** Serialise checks per order so two concurrent polls cannot both issue receipts. */
  private withOrderLock<T>(orderId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(orderId) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    this.locks.set(
      orderId,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  async createOrder(input: CreateOrderInput): Promise<OrderView> {
    const rawAmount = String(input.amount ?? '').trim();
    let amountBaseUnits: bigint;
    try {
      amountBaseUnits = parseAmountToBaseUnits(rawAmount, this.config.tokenDecimals);
    } catch (err) {
      if (err instanceof AmountError) throw new ValidationError(err.message);
      throw err;
    }
    if (amountBaseUnits <= 0n) throw new ValidationError('금액은 0보다 커야 합니다.');

    const maxBaseUnits = parseAmountToBaseUnits(String(this.config.maxOrderAmount), this.config.tokenDecimals);
    if (amountBaseUnits > maxBaseUnits) {
      throw new ValidationError(
        `데모 주문 한도는 ${this.config.maxOrderAmount} ${this.config.tokenSymbol}입니다 (devnet 테스트 자금).`,
      );
    }

    const createdAt = this.now();
    const orderNo = orderNoFor(createdAt);
    // A Solana Pay reference is just a unique public key. Its secret is thrown
    // away — nobody ever signs with it, the payer only mentions it.
    const referenceSigner = await generateKeyPairSigner();
    const reference = referenceSigner.address;
    const amountDisplay = formatAmountDisplay(amountBaseUnits, this.config.tokenDecimals);
    const note = (input.note ?? '').trim().slice(0, 80);

    const order: Order = {
      id: randomUUID(),
      orderNo,
      amountBaseUnits: amountBaseUnits.toString(),
      amountDisplay,
      tokenSymbol: this.config.tokenSymbol,
      tokenMint: this.config.tokenMint,
      tokenDecimals: this.config.tokenDecimals,
      merchantWallet: this.config.merchantWallet,
      reference,
      memo: `DalloPay:${orderNo}`,
      label: this.config.label,
      message: note ? `${note} · ${orderNo}` : `Solana devnet 결제 ${orderNo}`,
      cluster: this.config.cluster,
      status: 'PENDING',
      createdAt: createdAt.toISOString(),
      paidAt: null,
      receiptId: null,
      rejectedAttempts: [],
      lastCheckedAt: null,
    };

    // Self-check: the URL we are about to show must parse back as a transfer
    // request with the same recipient, mint, reference and amount.
    const payUrl = buildPayUrl(order);
    const parsed = parsePayUrl(payUrl);
    const parsedBaseUnits =
      parsed.amount === undefined ? null : BigInt(Math.round(parsed.amount * 10 ** order.tokenDecimals));
    if (
      parsed.recipient !== order.merchantWallet ||
      parsed.splToken !== order.tokenMint ||
      !parsed.reference.includes(order.reference) ||
      parsedBaseUnits !== amountBaseUnits ||
      parsed.memo !== order.memo
    ) {
      throw new Error(
        `생성한 Solana Pay URL이 주문 내용과 일치하지 않습니다 (self-check 실패: ${formatAmountExact(
          order.amountBaseUnits,
          order.tokenDecimals,
        )} ${order.tokenSymbol}).`,
      );
    }

    this.store.insertOrder(order);
    return { order, payUrl, receipt: null };
  }

  getOrder(id: string): OrderView | null {
    const order = this.store.getOrder(id) ?? this.store.findOrderByNo(id);
    if (!order) return null;
    return { order, payUrl: buildPayUrl(order), receipt: order.receiptId ? this.store.getReceipt(order.receiptId) ?? null : null };
  }

  listOrders(): OrderView[] {
    return this.store.listOrders().map((order) => ({
      order,
      payUrl: buildPayUrl(order),
      receipt: order.receiptId ? this.store.getReceipt(order.receiptId) ?? null : null,
    }));
  }

  getReceipt(id: string): Receipt | null {
    return this.store.getReceipt(id) ?? null;
  }

  /**
   * Verify the order against the chain. The only input is the order id — the
   * caller cannot name a transaction, so a client can never mark an order paid
   * by assertion.
   */
  async checkOrder(id: string): Promise<CheckOrderOutcome | null> {
    const existing = this.store.getOrder(id) ?? this.store.findOrderByNo(id);
    if (!existing) return null;

    if (existing.status === 'PAID') {
      const receipt = existing.receiptId ? this.store.getReceipt(existing.receiptId) ?? null : null;
      return {
        order: existing,
        payUrl: buildPayUrl(existing),
        receipt,
        result: { state: 'paid', rejectedAttempts: existing.rejectedAttempts, checkedAt: existing.lastCheckedAt ?? existing.createdAt },
      };
    }

    return this.withOrderLock(existing.id, async () => {
      const order = this.store.getOrder(existing.id);
      if (!order) return null;
      if (order.status === 'PAID') {
        const receipt = order.receiptId ? this.store.getReceipt(order.receiptId) ?? null : null;
        return {
          order,
          payUrl: buildPayUrl(order),
          receipt,
          result: { state: 'paid', rejectedAttempts: order.rejectedAttempts, checkedAt: order.lastCheckedAt ?? order.createdAt },
        };
      }

      const checkedAt = this.now().toISOString();
      const result = await checkOrderPayment(order, this.chain);

      if (result.state === 'paid' && result.payment) {
        const payment = result.payment;

        // Replay guard: one on-chain signature settles exactly one order.
        const alreadyUsed = this.store.getReceiptBySignature(payment.signature);
        if (alreadyUsed && alreadyUsed.orderId !== order.id) {
          const rejected = {
            signature: payment.signature,
            slot: payment.slot,
            blockTime: payment.blockTime,
            reason: 'signature_already_used' as const,
            detail: `이 서명은 이미 주문 ${alreadyUsed.orderNo}의 영수증으로 사용되었습니다.`,
            checkedAt,
          };
          const updated = this.store.updateOrder(order.id, {
            lastCheckedAt: checkedAt,
            rejectedAttempts: mergeAttempts(order.rejectedAttempts, [...result.rejectedAttempts, rejected]),
          });
          return { order: updated, payUrl: buildPayUrl(updated), receipt: null, result: { ...result, state: 'rejected', payment: undefined, rejectedAttempts: mergeAttempts(order.rejectedAttempts, [...result.rejectedAttempts, rejected]) } };
        }

        // Idempotent: a second check of the same signature returns the same receipt.
        const receipt =
          (order.receiptId ? this.store.getReceipt(order.receiptId) : undefined) ??
          this.store.insertReceiptIfAbsent(buildReceipt(order, payment, this.config, this.now())).receipt;

        const updated = this.store.updateOrder(order.id, {
          status: 'PAID',
          paidAt: receipt.blockTime ? new Date(receipt.blockTime * 1000).toISOString() : checkedAt,
          receiptId: receipt.id,
          lastCheckedAt: checkedAt,
          rejectedAttempts: mergeAttempts(order.rejectedAttempts, result.rejectedAttempts),
        });
        return {
          order: updated,
          payUrl: buildPayUrl(updated),
          receipt,
          result: { ...result, rejectedAttempts: updated.rejectedAttempts },
        };
      }

      const attempts = mergeAttempts(order.rejectedAttempts, result.rejectedAttempts);
      const updated = this.store.updateOrder(order.id, {
        lastCheckedAt: checkedAt,
        rejectedAttempts: attempts,
      });
      return {
        order: updated,
        payUrl: buildPayUrl(updated),
        receipt: null,
        result: { ...result, rejectedAttempts: attempts },
      };
    });
  }
}

function mergeAttempts(existing: Order['rejectedAttempts'], incoming: Order['rejectedAttempts']) {
  const bySignature = new Map<string, Order['rejectedAttempts'][number]>();
  for (const attempt of [...existing, ...incoming]) bySignature.set(attempt.signature, attempt);
  return [...bySignature.values()];
}
