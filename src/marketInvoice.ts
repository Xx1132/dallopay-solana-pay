import type { Express } from 'express';
import { DEVNET_USDC_MINT, type AppConfig } from './config.js';
import type { PaymentService } from './service.js';
import { fileURLToPath } from 'node:url';
import { parseAmountToBaseUnits } from './amount.js';

interface Quote { usd: number; last_updated_at: number }
export type Snapshot = Record<string, Quote>;
const UNIT = 1_000_000n;

function microAmount(value: string): bigint {
  const amount = parseAmountToBaseUnits(value, 6);
  if (amount === 0n) throw new Error('Amount must be positive.');
  return amount;
}

export function assessInvoice(amount: string, denomination: 'SOL' | 'USD', quotes: Snapshot, now: number) {
  const quantity = microAmount(amount);
  for (const name of denomination === 'SOL' ? ['usd-coin', 'solana'] : ['usd-coin']) {
    const q = quotes[name];
    if (!q || !Number.isFinite(q.usd) || q.usd <= 0 || !Number.isSafeInteger(q.last_updated_at) ||
        q.last_updated_at > now + 10 || now - q.last_updated_at > 180) {
      return { action: 'hold' as const, reason: 'A required CoinGecko price is unavailable or stale.' };
    }
  }
  if (Math.abs(quotes['usd-coin'].usd - 1) > 0.005 + Number.EPSILON) {
    return { action: 'hold' as const, reason: 'USDC is outside the merchant’s 0.5% peg tolerance.' };
  }
  function price(usd: number) {
    const n = Math.round(usd * Number(UNIT));
    if (!Number.isSafeInteger(n) || n <= 0) throw new Error('Price outside supported precision.');
    return BigInt(n);
  }
  const basis = denomination === 'USD' ? UNIT : price(quotes.solana.usd);
  const usdc = price(quotes['usd-coin'].usd);
  const units = (quantity * basis + usdc - 1n) / usdc;
  const result = (units / UNIT).toString() + '.' + (units % UNIT).toString().padStart(6, '0');
  return { action: 'quote' as const, amount: result, reason: 'Fresh prices within merchant limits.' };
}

export async function fetchQuotes(): Promise<Snapshot> {
  const pro = process.env.COINGECKO_PRO_API_KEY;
  const demo = process.env.COINGECKO_DEMO_API_KEY;
  const base = pro ? 'https://pro-api.coingecko.com' : 'https://api.coingecko.com';
  const headers: Record<string, string> = {};
  if (pro) headers['x-cg-pro-api-key'] = pro;
  else if (demo) headers['x-cg-demo-api-key'] = demo;
  const result = await fetch(base + '/api/v3/simple/price?ids=usd-coin,solana&vs_currencies=usd&include_last_updated_at=true',
    { headers, signal: AbortSignal.timeout(7000) });
  if (!result.ok) throw new Error('CoinGecko returned HTTP ' + result.status);
  return await result.json() as Snapshot;
}

export function addMarketInvoices(app: Express, service: PaymentService, config: AppConfig, load = fetchQuotes) {
  app.get('/market-invoice', (_req, res) => res.sendFile(fileURLToPath(new URL('../public/market-invoice.html', import.meta.url))));
  app.post('/api/market-invoices', async (req, res) => {
    if (config.cluster !== 'devnet' || config.tokenMint !== DEVNET_USDC_MINT || config.tokenDecimals !== 6) {
      return res.status(409).json({ error: 'Market invoices require Circle USDC on Solana devnet.' });
    }
    const { amount, denomination } = req.body ?? {};
    if (typeof amount !== 'string' || (denomination !== 'USD' && denomination !== 'SOL')) {
      return res.status(400).json({ error: 'Choose USD or SOL and enter an amount.' });
    }
    try { microAmount(amount); } catch (err) { return res.status(400).json({ error: (err as Error).message }); }
    let prices: Snapshot;
    try { prices = await load(); } catch {
      return res.status(503).json({ action: 'hold', reason: 'CoinGecko is unavailable. Retry when the feed returns.' });
    }
    try {
      const decision = assessInvoice(amount, denomination, prices, Math.floor(Date.now() / 1000));
      if (decision.action === 'hold') return res.status(409).json({ ...decision, prices });
      if (Number(decision.amount) > config.maxOrderAmount) return res.status(400).json({ error: 'Converted amount exceeds the demo order limit.', decision, prices });
      const view = await service.createOrder({ amount: decision.amount, note: amount + ' ' + denomination + ' priced with CoinGecko' });
      res.status(201).json({ decision, prices, checkout: '/pay/' + view.order.id });
    } catch { res.status(502).json({ error: 'Unable to create a market invoice.' }); }
  });
}
