import express, { type Express, type Request, type Response } from 'express';
import QRCode from 'qrcode';
import { addMarketInvoices } from './marketInvoice.js';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { loadConfig, type AppConfig } from './config.js';
import { SolanaRpcClient } from './chain.js';
import { PaymentService, ValidationError } from './service.js';
import { OrderStore } from './store.js';
import { errorPage, indexPage, payPage, receiptPage } from './ui.js';

export interface AppOptions {
  service: PaymentService;
  config: AppConfig;
}

function clientError(res: Response, status: number, message: string) {
  res.status(status).json({ error: message });
}

export function createApp({ service, config }: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  addMarketInvoices(app, service, config);

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      cluster: config.cluster,
      rpcUrl: config.rpcUrl,
      merchantWallet: config.merchantWallet,
      tokenMint: config.tokenMint,
      tokenSymbol: config.tokenSymbol,
      tokenDecimals: config.tokenDecimals,
      devnetOnly: true,
    });
  });

  // ---- pages --------------------------------------------------------------

  app.get('/', (_req, res) => {
    res.type('html').send(indexPage(service.listOrders(), config));
  });

  app.get('/pay/:id', (req, res) => {
    const view = service.getOrder(req.params.id);
    if (!view) return res.status(404).type('html').send(errorPage(404, '주문을 찾을 수 없습니다.', config));
    res.type('html').send(payPage(view, config));
  });

  app.get('/r/:id', (req, res) => {
    const view = service.getOrder(req.params.id);
    if (!view) return res.status(404).type('html').send(errorPage(404, '주문을 찾을 수 없습니다.', config));
    if (view.order.status !== 'PAID' || !view.receipt) {
      // No receipt exists until the chain says the payment happened.
      return res.redirect(303, `/pay/${view.order.id}`);
    }
    res.type('html').send(receiptPage(view.receipt, view.order, config));
  });

  app.get('/qr/:id.png', async (req, res) => {
    const view = service.getOrder(req.params.id);
    if (!view) return res.status(404).json({ error: 'order not found' });
    try {
      const png = await QRCode.toBuffer(view.payUrl, {
        type: 'png',
        width: 512,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      res.type('png').set('cache-control', 'no-store').send(png);
    } catch {
      clientError(res, 500, 'QR generation failed');
    }
  });

  // ---- API ----------------------------------------------------------------

  app.post('/api/orders', async (req: Request, res: Response) => {
    const { amount, note } = (req.body ?? {}) as { amount?: unknown; note?: unknown };
    try {
      const view = await service.createOrder({
        amount: typeof amount === 'string' ? amount : String(amount ?? ''),
        note: typeof note === 'string' ? note : undefined,
      });
      res.status(201).json({ order: view.order, payUrl: view.payUrl });
    } catch (err) {
      if (err instanceof ValidationError) return clientError(res, 400, err.message);
      console.error('[orders] create failed', err);
      clientError(res, 500, '주문 생성 중 오류가 발생했습니다.');
    }
  });

  app.get('/api/orders', (_req, res) => {
    res.json({ orders: service.listOrders() });
  });

  app.get('/api/orders/:id', (req, res) => {
    const view = service.getOrder(req.params.id);
    if (!view) return clientError(res, 404, 'order not found');
    res.json(view);
  });

  /**
   * Trigger a chain check. The body is ignored on purpose: a client can ask the
   * server to look again, but it can never supply the signature or the amount
   * that would mark an order paid.
   */
  app.post('/api/orders/:id/check', async (req, res) => {
    try {
      const outcome = await service.checkOrder(req.params.id);
      if (!outcome) return clientError(res, 404, 'order not found');
      res.json({ order: outcome.order, result: outcome.result, receipt: outcome.receipt });
    } catch (err) {
      console.error('[orders] check failed', err);
      clientError(res, 502, `온체인 확인에 실패했습니다: ${(err as Error).message}`);
    }
  });

  app.get('/api/receipts/:id', (req, res) => {
    const receipt = service.getReceipt(req.params.id);
    if (!receipt) return clientError(res, 404, 'receipt not found');
    res.json({ receipt });
  });

  app.use((_req, res) => clientError(res, 404, 'not found'));

  return app;
}

function lanHint(port: number): string[] {
  const hints: string[] = [];
  let interfaces: ReturnType<typeof os.networkInterfaces>;
  try { interfaces = os.networkInterfaces(); } catch { return hints; }
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) hints.push(`http://${entry.address}:${port}`);
    }
  }
  return hints;
}

async function main() {
  const config = loadConfig();
  const store = new OrderStore(config.dataDir);
  const chain = new SolanaRpcClient(config.rpcUrl);
  const service = new PaymentService({ store, chain, config });
  const app = createApp({ service, config });

  app.listen(config.port, config.host, () => {
    console.log('');
    console.log('  DalloPay · Solana Pay 데모 (Solana devnet · Test funds only)');
    console.log(`  local:   http://localhost:${config.port}`);
    for (const hint of lanHint(config.port)) console.log(`  network: ${hint}   ← 폰 지갑이 같은 Wi-Fi에 있을 때 QR 스캔용`);
    console.log(`  cluster: ${config.cluster}  rpc: ${config.rpcUrl}`);
    console.log(`  merchant: ${config.merchantWallet}`);
    console.log(`  token:    ${config.tokenSymbol} (${config.tokenMint}) decimals=${config.tokenDecimals}`);
    console.log('');
  });
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
