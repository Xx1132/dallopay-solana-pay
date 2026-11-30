/**
 * Generates the README/demo screenshots from the real running app.
 *
 *   npx playwright install chromium      # once (downloads a headless browser)
 *   npm run screenshots                  # new sample order → checkout page
 *   npm run screenshots -- --order <id>  # existing order (also captures the receipt if PAID)
 *
 * The Express app is started in-process on an ephemeral port, so nothing else
 * has to be running. Images land in docs/screenshots/.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { loadConfig } from '../src/config.js';
import { SolanaRpcClient } from '../src/chain.js';
import { PaymentService } from '../src/service.js';
import { OrderStore } from '../src/store.js';
import { createApp } from '../src/server.js';
import { formatAmountExact } from '../src/amount.js';
import { parseArgs } from './lib.js';

const OUT_DIR = path.resolve('docs/screenshots');

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const store = new OrderStore(config.dataDir);
  const service = new PaymentService({ store, chain: new SolanaRpcClient(config.rpcUrl), config });
  const app = createApp({ service, config });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  const payName = typeof args['pay-name'] === 'string' ? args['pay-name'] : '01-checkout-devnet';
  const receiptName = typeof args['receipt-name'] === 'string' ? args['receipt-name'] : '02-receipt-devnet';
  const orderId = typeof args.order === 'string' ? args.order : '';
  let view = orderId ? service.getOrder(orderId) : null;
  if (!view) {
    const amount = typeof args.amount === 'string' ? args.amount : '0.10';
    const note = typeof args.note === 'string' ? args.note : 'Busan demo · 해외 스태프 정산';
    view = await service.createOrder({ amount, note });
    console.log(`· 샘플 주문 생성 ${view.order.orderNo} (${amount} ${config.tokenSymbol})`);
  }
  const order = view.order;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });

  try {
    // 1) checkout page (QR + link + devnet banner). Skip with --receipt-only
    //    when the order is already PAID and the pre-payment shot is the one we keep.
    if (!args['receipt-only']) {
      await page.goto(`${base}/pay/${order.id}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(600);
      const payShot = path.join(OUT_DIR, `${payName}.png`);
      await page.screenshot({ path: payShot, fullPage: true });
      console.log(`✓ ${payShot}`);
    }

    // 2) receipt page — only exists once the chain confirms the payment
    const checked = await service.checkOrder(order.id);
    if (checked?.order.status === 'PAID' && checked.receipt) {
      await page.goto(`${base}/r/${order.id}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(400);
      const receiptShot = path.join(OUT_DIR, `${receiptName}.png`);
      await page.screenshot({ path: receiptShot, fullPage: true });
      console.log(`✓ ${receiptShot}`);
      console.log(`  영수증 ${checked.receipt.receiptNo} · ${checked.receipt.explorerUrl}`);
    } else {
      console.log('· 아직 PAID가 아니어서 영수증 화면은 캡처하지 않았습니다 (devnet 결제 후 다시 실행).');
      console.log(`  주문 ${order.orderNo} · ${formatAmountExact(order.amountBaseUnits, order.tokenDecimals)} ${order.tokenSymbol} · ${base}/pay/${order.id}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
