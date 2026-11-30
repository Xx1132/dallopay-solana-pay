/** Shared data shapes for the DalloPay Solana Pay demo. */

export type OrderStatus = 'PENDING' | 'PAID';

export type RejectReason =
  | 'transaction_failed'
  | 'transaction_not_found'
  | 'no_transfer_found'
  | 'reference_mismatch'
  | 'recipient_mismatch'
  | 'mint_mismatch'
  | 'amount_mismatch'
  /** The signature already settled a different order — replay attempt. */
  | 'signature_already_used';

export interface RejectedAttempt {
  signature: string;
  slot: number | null;
  blockTime: number | null;
  reason: RejectReason;
  detail: string;
  checkedAt: string;
}

export interface Order {
  /** Internal id (also the receipt id — one receipt per order). */
  id: string;
  /** Human-readable order number, e.g. DP-20261130-4F2A. */
  orderNo: string;
  /** Integer base units, stored as a string ("100000"). */
  amountBaseUnits: string;
  /** Display amount, e.g. "0.10". */
  amountDisplay: string;
  tokenSymbol: string;
  tokenMint: string;
  tokenDecimals: number;
  /** Recipient wallet (token account owner). */
  merchantWallet: string;
  /** Single-use Solana Pay reference public key for this order. */
  reference: string;
  /** Memo carried in the Solana Pay URL and the on-chain memo instruction. */
  memo: string;
  label: string;
  message: string;
  cluster: string;
  status: OrderStatus;
  createdAt: string;
  paidAt: string | null;
  receiptId: string | null;
  /** Transactions that mentioned the reference but failed verification. */
  rejectedAttempts: RejectedAttempt[];
  lastCheckedAt: string | null;
}

export interface Receipt {
  id: string;
  receiptNo: string;
  orderId: string;
  orderNo: string;
  /** Base58 transaction signature confirmed on devnet. */
  signature: string;
  slot: number;
  blockTime: number | null;
  amountBaseUnits: string;
  amountDisplay: string;
  tokenSymbol: string;
  tokenMint: string;
  tokenDecimals: number;
  recipient: string;
  /** Wallet that sent the tokens (owner of the source token account). */
  payer: string | null;
  reference: string;
  memo: string | null;
  cluster: string;
  explorerUrl: string;
  issuedAt: string;
  /** sha256 over the canonical JSON of the receipt body (tamper check). */
  receiptHash: string;
}

export interface PaymentProof {
  signature: string;
  slot: number;
  blockTime: number | null;
  payer: string | null;
  memo: string | null;
  /** Amount that was actually verified on chain (base units). */
  amountBaseUnits: string;
  tokenMint: string;
}

export type CheckState = 'paid' | 'pending' | 'rejected';

export interface CheckResult {
  state: CheckState;
  /** Present when state === 'paid'. */
  payment?: PaymentProof;
  /** Present when state === 'pending' — the reference was never mentioned on chain. */
  pendingReason?: string;
  /** Transactions that matched the reference but failed verification. */
  rejectedAttempts: RejectedAttempt[];
  checkedAt: string;
}
