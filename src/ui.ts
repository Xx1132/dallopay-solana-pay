import type { AppConfig } from './config.js';
import type { Order, Receipt } from './types.js';
import type { OrderView } from './service.js';

/** Server-rendered HTML (no build step, no framework) for the demo UI. */

const DEVNET_BANNER = 'Solana devnet · Test funds only';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shortAddress(value: string, head = 6, tail = 6): string {
  if (!value || value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function statusChip(status: Order['status']): string {
  return status === 'PAID'
    ? '<span class="chip chip-paid">결제 완료</span>'
    : '<span class="chip chip-wait">결제 대기</span>';
}

function timeLabel(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false });
}

function layout(options: { title: string; body: string; config: AppConfig; script?: string; wide?: boolean }): string {
  const { title, body, config, script, wide } = options;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} · DalloPay Solana Pay</title>
<style>
  :root {
    --ink: #0f172a;
    --muted: #64748b;
    --line: #e2e8f0;
    --bg: #f7f8fb;
    --card: #ffffff;
    --brand: #2563eb;
    --brand-soft: #eff4ff;
    --paid: #047857;
    --paid-soft: #e7f7ef;
    --warn: #b45309;
    --warn-soft: #fff4e5;
    --danger: #b91c1c;
    --danger-soft: #fdecec;
    --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Noto Sans KR", "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  a { color: var(--brand); text-decoration: none; }
  a:hover { text-decoration: underline; }
  header.top {
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    padding: 18px 28px; background: var(--card); border-bottom: 1px solid var(--line);
  }
  .brand { display: flex; align-items: baseline; gap: 10px; font-weight: 800; font-size: 20px; letter-spacing: -0.02em; }
  .brand small { font-weight: 500; color: var(--muted); font-size: 12px; letter-spacing: 0; }
  .devnet-badge {
    display: inline-flex; align-items: center; gap: 8px;
    background: var(--warn-soft); color: var(--warn); border: 1px solid #f4d9ac;
    padding: 7px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 700;
  }
  .devnet-badge .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--warn); }
  main { max-width: ${wide ? '1080px' : '880px'}; margin: 0 auto; padding: 34px 24px 64px; }
  h1 { font-size: 26px; margin: 0 0 8px; letter-spacing: -0.02em; }
  h2 { font-size: 16px; margin: 0 0 14px; }
  p.lead { color: var(--muted); margin: 0 0 26px; line-height: 1.55; font-size: 14.5px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 22px 24px; box-shadow: 0 1px 2px rgba(15,23,42,.04); }
  .grid { display: grid; gap: 20px; }
  .grid.two { grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); align-items: start; }
  @media (max-width: 720px) { .grid.two { grid-template-columns: 1fr; } header.top { flex-direction: column; align-items: flex-start; } }
  .amount { font-size: 40px; font-weight: 800; letter-spacing: -0.03em; margin: 4px 0 2px; }
  .amount span { font-size: 18px; font-weight: 700; color: var(--muted); margin-left: 6px; }
  .eyebrow { text-transform: uppercase; letter-spacing: .12em; font-size: 11px; font-weight: 700; color: var(--muted); }
  .kv { display: grid; grid-template-columns: 132px minmax(0, 1fr); gap: 9px 16px; font-size: 13.5px; }
  .kv dt { color: var(--muted); }
  .kv dd { margin: 0; font-family: var(--mono); font-size: 12.5px; word-break: break-all; }
  .chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; border-radius: 999px; font-size: 12px; font-weight: 700; }
  .chip-paid { background: var(--paid-soft); color: var(--paid); }
  .chip-wait { background: var(--brand-soft); color: var(--brand); }
  .chip-reject { background: var(--danger-soft); color: var(--danger); }
  .qr-wrap { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 18px; border: 1px dashed var(--line); border-radius: 14px; background: #fcfdff; }
  .qr-wrap img { width: 236px; height: 236px; image-rendering: pixelated; background: #fff; border-radius: 8px; }
  .qr-caption { font-size: 12.5px; color: var(--muted); text-align: center; line-height: 1.5; }
  code.link { display: block; font-family: var(--mono); font-size: 12px; line-height: 1.5; background: #0f172a; color: #d7e3ff; padding: 12px 14px; border-radius: 10px; word-break: break-all; }
  button, .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    font: inherit; font-weight: 700; font-size: 14px; padding: 11px 18px; border-radius: 10px;
    border: 1px solid transparent; background: var(--brand); color: #fff; cursor: pointer;
  }
  button.secondary, .btn.secondary { background: #fff; color: var(--ink); border-color: var(--line); }
  button:hover { filter: brightness(1.04); }
  input[type=text], input[type=number] {
    font: inherit; padding: 11px 13px; border: 1px solid var(--line); border-radius: 10px; width: 100%; background: #fff;
  }
  label.field { display: block; font-size: 13px; font-weight: 600; color: var(--muted); margin-bottom: 6px; }
  .row { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
  .row > .grow { flex: 1 1 180px; }
  table.list { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  table.list th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); padding: 5px 8px 10px; border-bottom: 1px solid var(--line); }
  table.list td { padding: 13px 8px; border-bottom: 1px solid #eef2f7; vertical-align: middle; }
  table.list tr:last-child td { border-bottom: none; }
  .mono { font-family: var(--mono); font-size: 12.5px; }
  .steps { counter-reset: step; list-style: none; padding: 0; margin: 0; display: grid; gap: 14px; }
  .steps li { position: relative; padding-left: 40px; font-size: 13.5px; line-height: 1.55; color: #334155; counter-increment: step; }
  .steps li::before {
    content: counter(step); position: absolute; left: 0; top: -1px; width: 26px; height: 26px; border-radius: 50%;
    background: var(--brand-soft); color: var(--brand); font-weight: 800; font-size: 13px; display: flex; align-items: center; justify-content: center;
  }
  .live { display: flex; align-items: center; gap: 9px; font-size: 13px; font-weight: 700; color: var(--brand); }
  .pulse { width: 9px; height: 9px; border-radius: 50%; background: var(--brand); box-shadow: 0 0 0 0 rgba(37,99,235,.45); animation: pulse 1.8s infinite; }
  @keyframes pulse { 0% { box-shadow: 0 0 0 0 rgba(37,99,235,.35); } 70% { box-shadow: 0 0 0 9px rgba(37,99,235,0); } 100% { box-shadow: 0 0 0 0 rgba(37,99,235,0); } }
  .notice { font-size: 12.5px; color: var(--muted); line-height: 1.6; }
  .attempt { border: 1px solid #f7d4d4; background: #fffafa; border-radius: 12px; padding: 13px 15px; font-size: 13px; }
  .attempt + .attempt { margin-top: 10px; }
  .attempt .why { color: var(--danger); font-weight: 700; }
  .receipt-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
  .hash { font-family: var(--mono); font-size: 11.5px; color: var(--muted); word-break: break-all; }
  footer.foot { max-width: 1080px; margin: 0 auto; padding: 22px 24px 40px; color: var(--muted); font-size: 12px; line-height: 1.7; }
  .stack > * + * { margin-top: 16px; }
  .divider { height: 1px; background: var(--line); margin: 18px 0; }
  .badge-inline { font-size: 11.5px; font-weight: 700; color: var(--paid); background: var(--paid-soft); border-radius: 6px; padding: 3px 8px; }
  .muted { color: var(--muted); }
</style>
</head>
<body>
<header class="top">
  <div class="brand">DalloPay <small>Solana Pay 결제 링크</small></div>
  <div class="devnet-badge"><span class="dot"></span>${DEVNET_BANNER}</div>
</header>
<main>
${body}
</main>
<footer class="foot">
  ${DEVNET_BANNER} · 이 데모는 Solana <strong>devnet</strong>의 테스트 자금만 사용하며 실제 결제 효력이 없습니다.<br />
  cluster: ${esc(config.cluster)} · token mint: ${esc(shortAddress(config.tokenMint, 8, 8))} · merchant: ${esc(shortAddress(config.merchantWallet, 8, 8))}
</footer>
${script ? `<script>${script}</script>` : ''}
</body>
</html>`;
}

export function indexPage(views: OrderView[], config: AppConfig): string {
  const rows = views
    .map(
      ({ order }) => `<tr>
        <td class="mono"><a href="/pay/${esc(order.id)}">${esc(order.orderNo)}</a></td>
        <td><strong>${esc(order.amountDisplay)}</strong> ${esc(order.tokenSymbol)}</td>
        <td>${statusChip(order.status)}</td>
        <td class="muted">${esc(timeLabel(order.createdAt))}</td>
        <td class="mono muted">${esc(shortAddress(order.reference, 5, 5))}</td>
        <td style="text-align:right"><a class="btn secondary" style="padding:7px 12px;font-size:13px" href="/pay/${esc(order.id)}">${
          order.status === 'PAID' ? '영수증' : '결제 화면'
        }</a></td>
      </tr>`,
    )
    .join('');

  const body = `
  <h1>Solana Pay 결제 링크 만들기</h1>
  <p><a href="/market-invoice">시세를 반영한 인보이스 만들기 · CoinGecko</a></p>
  <p class="lead">금액을 정하면 <strong>Solana Pay 전송 요청 링크</strong>와 QR이 만들어집니다. 손님은 지갑으로 QR을 스캔해 그대로 결제하고, 입금은 서버가 온체인에서 확인한 뒤에만 영수증이 발급됩니다.</p>

  <div class="grid two">
    <section class="card">
      <h2>샘플 주문 만들기</h2>
      <form id="create-form" class="stack">
        <div class="row">
          <div class="grow">
            <label class="field" for="amount">금액 (${esc(config.tokenSymbol)})</label>
            <input id="amount" name="amount" type="text" inputmode="decimal" value="0.10" autocomplete="off" />
          </div>
          <div class="grow">
            <label class="field" for="note">상품/메모 (선택)</label>
            <input id="note" name="note" type="text" placeholder="부산 공연 스태프 정산" autocomplete="off" />
          </div>
        </div>
        <div class="row">
          <button type="submit">샘플 주문 만들기 →</button>
          <span class="notice">데모 한도 ${esc(config.maxOrderAmount)} ${esc(config.tokenSymbol)} · devnet 테스트 토큰</span>
        </div>
      </form>
      <div class="divider"></div>
      <dl class="kv">
        <dt>수취 지갑</dt><dd>${esc(config.merchantWallet)}</dd>
        <dt>토큰 민트</dt><dd>${esc(config.tokenMint)}</dd>
        <dt>RPC</dt><dd>${esc(config.rpcUrl)}</dd>
      </dl>
    </section>

    <section class="card">
      <h2>결제 흐름</h2>
      <ol class="steps">
        <li>판매자가 금액을 정해 링크·QR을 만든다 (reference 키가 주문마다 새로 생깁니다).</li>
        <li>구매자가 자기 지갑에서 QR을 스캔해 토큰을 전송한다. wallet이 reference를 트랜잭션에 넣습니다.</li>
        <li>서버가 <span class="mono">getSignaturesForAddress(reference)</span>로 입금을 찾고, <strong>수취인·토큰·금액·reference</strong> 4가지를 온체인에서 검증한다.</li>
        <li>검증을 통과한 거래로만 주문이 <strong>PAID</strong>가 되고, 서명·슬롯이 담긴 영수증이 발급된다.</li>
      </ol>
      <div class="divider"></div>
      <p class="notice">금액·토큰·수취인·reference 중 하나라도 다르면 절대 완료 처리되지 않고 <strong>거절 기록</strong>만 남습니다. 같은 서명을 여러 번 확인해도 영수증은 1개입니다.</p>
    </section>
  </div>

  <section class="card" style="margin-top:22px">
    <h2>주문 목록</h2>
    ${
      views.length
        ? `<table class="list"><thead><tr><th>주문번호</th><th>금액</th><th>상태</th><th>생성</th><th>reference</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p class="notice">아직 주문이 없습니다. 왼쪽에서 샘플 주문을 만들어 보세요.</p>'
    }
  </section>`;

  const script = `
  document.getElementById('create-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.target.querySelector('button');
    button.disabled = true; button.textContent = '만드는 중…';
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          amount: document.getElementById('amount').value,
          note: document.getElementById('note').value,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '주문 생성 실패');
      location.href = '/pay/' + data.order.id;
    } catch (err) {
      alert(err.message);
      button.disabled = false; button.textContent = '샘플 주문 만들기 →';
    }
  });`;

  return layout({ title: '결제 링크 만들기', body, config, script, wide: true });
}

export function payPage(view: OrderView, config: AppConfig): string {
  const { order, payUrl, receipt } = view;
  const attempts = order.rejectedAttempts
    .slice()
    .reverse()
    .map(
      (attempt) => `<div class="attempt">
        <div><span class="why">거절: ${esc(reasonLabel(attempt.reason))}</span> · <span class="muted mono">${esc(
          shortAddress(attempt.signature, 8, 8),
        )}</span></div>
        <div class="muted" style="margin-top:4px">${esc(attempt.detail)}</div>
      </div>`,
    )
    .join('');

  const body = `
  <div class="grid two">
    <section class="card">
      <div class="eyebrow">주문번호</div>
      <div class="mono" style="font-size:15px;margin-bottom:10px">${esc(order.orderNo)}</div>
      <div class="amount">${esc(order.amountDisplay)}<span>${esc(order.tokenSymbol)}</span></div>
      <div style="margin:10px 0 18px">${statusChip(order.status)} <span class="muted" style="font-size:12.5px;margin-left:8px">${esc(
        order.status === 'PAID' ? '온체인 검증 완료' : '온체인 입금을 기다리는 중',
      )}</span></div>
      <div class="qr-wrap">
        <img src="/qr/${esc(order.id)}.png" alt="Solana Pay QR" />
        <div class="qr-caption">Solana Pay QR · 지갑으로 스캔하면<br />금액과 수취인이 자동으로 채워집니다</div>
      </div>
      <div style="margin-top:18px">
        <div class="eyebrow" style="margin-bottom:8px">결제 링크</div>
        <code class="link" id="pay-url">${esc(payUrl)}</code>
        <div class="row" style="margin-top:10px">
          <button class="secondary" type="button" id="copy">링크 복사</button>
          <a class="btn secondary" href="${esc(
            `https://explorer.solana.com/address/${order.reference}?cluster=devnet`,
          )}" target="_blank" rel="noreferrer">reference 보기</a>
        </div>
      </div>
    </section>

    <div class="stack">
      <section class="card">
        <h2>결제 확인</h2>
        ${
          order.status === 'PAID' && receipt
            ? `<div class="chip chip-paid">결제 완료</div>
               <p class="notice" style="margin-top:12px">온체인 검증을 통과해 영수증이 발급되었습니다.</p>
               <a class="btn" href="/r/${esc(order.id)}">영수증 보기 →</a>`
            : `<div class="live"><span class="pulse"></span><span id="live-state">${
                order.rejectedAttempts.length ? '서버 검증 실패 기록 있음 — 다시 확인 중' : '입금 확인 중…'
              }</span></div>
               <p class="notice" style="margin-top:12px">3초마다 서버가 <span class="mono">reference</span>로 온체인 입금을 다시 확인합니다. 마지막 확인: <span id="last-checked" class="mono">${esc(
                 timeLabel(order.lastCheckedAt),
               )}</span></p>`
        }
        <div class="divider"></div>
        <dl class="kv">
          <dt>수취 지갑</dt><dd>${esc(order.merchantWallet)}</dd>
          <dt>토큰 민트</dt><dd>${esc(order.tokenMint)}</dd>
          <dt>reference</dt><dd>${esc(order.reference)}</dd>
          <dt>memo</dt><dd>${esc(order.memo)}</dd>
        </dl>
      </section>

      <section class="card">
        <h2>구매자 안내</h2>
        <ol class="steps">
          <li>지갑 앱에서 Solana <strong>devnet</strong>을 선택합니다 (Phantom: 설정 → 개발자 설정 → 테스트넷 모델 변경).</li>
          <li>QR을 스캔하거나 결제 링크를 엽니다. 금액 <strong>${esc(order.amountDisplay)} ${esc(
            order.tokenSymbol,
          )}</strong>와 수취인이 자동 입력됩니다.</li>
          <li>한 번 서명하면 끝. 서버가 온체인에서 검증하고 영수증을 발급합니다.</li>
        </ol>
        <p class="notice" style="margin-top:14px">이 화면은 <strong>${DEVNET_BANNER}</strong> 데모입니다. 실제 자금이 오가지 않습니다.</p>
      </section>

      ${
        attempts
          ? `<section class="card"><h2>거절된 입금 시도</h2><p class="notice" style="margin-bottom:12px">아래 거래는 주문 조건과 맞지 않아 <strong>완료 처리하지 않았습니다</strong>.</p>${attempts}</section>`
          : ''
      }
    </div>
  </div>`;

  const script =
    order.status === 'PAID'
      ? ''
      : `
  const orderId = ${JSON.stringify(order.id)};
  const initialAttempts = ${order.rejectedAttempts.length};
  let stopped = false;
  async function poll() {
    if (stopped) return;
    try {
      const res = await fetch('/api/orders/' + orderId + '/check', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        if (data.result.state === 'paid') { stopped = true; location.href = '/r/' + orderId; return; }
        document.getElementById('last-checked').textContent = new Date().toLocaleString('ko-KR', { hour12: false });
        if (data.result.rejectedAttempts.length !== initialAttempts) { stopped = true; location.reload(); return; }
      }
    } catch (err) { /* keep polling */ }
    setTimeout(poll, 3000);
  }
  document.getElementById('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(document.getElementById('pay-url').textContent); document.getElementById('copy').textContent = '복사됨'; }
    catch (e) { document.getElementById('copy').textContent = '복사 실패'; }
  });
  setTimeout(poll, 1500);`;

  return layout({ title: `${order.orderNo} 결제`, body, config, script, wide: true });
}

export function reasonLabel(reason: string): string {
  switch (reason) {
    case 'amount_mismatch':
      return '금액 불일치';
    case 'reference_mismatch':
      return 'reference 불일치';
    case 'recipient_mismatch':
      return '수취인 불일치';
    case 'mint_mismatch':
      return '토큰 불일치';
    case 'transaction_failed':
      return '실패한 트랜잭션';
    case 'transaction_not_found':
      return '트랜잭션 조회 실패';
    case 'signature_already_used':
      return '이미 사용된 서명';
    case 'no_transfer_found':
      return '토큰 전송 없음';
    default:
      return reason;
  }
}

export function receiptPage(receipt: Receipt, order: Order, config: AppConfig): string {
  const body = `
  <section class="card">
    <div class="receipt-head">
      <div>
        <div class="eyebrow">결제 영수증</div>
        <h1 style="margin:6px 0 4px">${esc(receipt.amountDisplay)} ${esc(receipt.tokenSymbol)} 결제 완료</h1>
        <div class="muted" style="font-size:13px">주문번호 <span class="mono" style="color:var(--ink)">${esc(
          receipt.orderNo,
        )}</span> · 발급 ${esc(timeLabel(receipt.issuedAt))}</div>
      </div>
      <div style="text-align:right">
        <span class="chip chip-paid">PAID</span>
        <div class="badge-inline" style="display:inline-block;margin-top:10px">${DEVNET_BANNER}</div>
      </div>
    </div>

    <div class="divider"></div>

    <dl class="kv">
      <dt>영수증 번호</dt><dd>${esc(receipt.receiptNo)}</dd>
      <dt>주문번호</dt><dd>${esc(receipt.orderNo)}</dd>
      <dt>금액</dt><dd>${esc(receipt.amountDisplay)} ${esc(receipt.tokenSymbol)} <span class="muted">(${esc(
        receipt.amountBaseUnits,
      )} base units)</span></dd>
      <dt>수취 지갑</dt><dd>${esc(receipt.recipient)}</dd>
      <dt>보낸 지갑</dt><dd>${esc(receipt.payer ?? '—')}</dd>
      <dt>토큰 민트</dt><dd>${esc(receipt.tokenMint)}</dd>
      <dt>reference</dt><dd>${esc(receipt.reference)}</dd>
      <dt>memo</dt><dd>${esc(receipt.memo ?? '—')}</dd>
      <dt>트랜잭션 서명</dt><dd>${esc(receipt.signature)}</dd>
      <dt>슬롯</dt><dd>${esc(receipt.slot)}</dd>
      <dt>블록 시각</dt><dd>${esc(
        receipt.blockTime ? new Date(receipt.blockTime * 1000).toISOString() : '—',
      )}</dd>
      <dt>cluster</dt><dd>${esc(receipt.cluster)}</dd>
    </dl>

    <div class="divider"></div>

    <div class="row">
      <a class="btn" href="${esc(receipt.explorerUrl)}" target="_blank" rel="noreferrer">Solana Explorer에서 거래 보기 ↗</a>
      <a class="btn secondary" href="/pay/${esc(order.id)}">결제 화면으로</a>
      <a class="btn secondary" href="/">새 주문 만들기</a>
    </div>

    <p class="notice" style="margin-top:18px">서명 <span class="mono">${esc(
      receipt.signature,
    )}</span> 는 Solana <strong>devnet</strong>에서 실제로 확정된 트랜잭션입니다. explorer 링크에 <span class="mono">?cluster=devnet</span> 이 붙어 있습니다.</p>
    <p class="hash">receipt_hash (sha256, canonical JSON): ${esc(receipt.receiptHash)}</p>
  </section>`;

  return layout({ title: `영수증 ${receipt.orderNo}`, body, config, wide: false });
}

export function errorPage(status: number, message: string, config: AppConfig): string {
  const body = `<section class="card">
    <h1>${status}</h1>
    <p class="lead">${esc(message)}</p>
    <a class="btn" href="/">결제 링크 만들기로 돌아가기</a>
  </section>`;
  return layout({ title: `${status}`, body, config });
}
