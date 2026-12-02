# DalloPay · Solana Pay 결제 링크 (devnet 데모)

> **Solana devnet · Test funds only** — 이 저장소는 테스트 자금만 쓰는 데모입니다. 실제 결제 효력이 없고, 메인넷에서는 동작하지 않습니다(코드가 시작 단계에서 거부합니다).

부산 블록체인 해커톤 2026 · **TRACK 02 Solana Venture** 출품 빌드.

달로페이(DalloPay)의 결제 링크를 솔라나 네이티브로 옮긴 1차 구현입니다.
판매자가 금액을 정하면 **Solana Pay 전송 요청 링크 + QR**이 만들어지고, 구매자가 자기 지갑으로 결제하면
서버가 **온체인에서 직접 조회해 검증한 거래로만** 주문을 `PAID`로 바꾸고,
**주문번호와 devnet explorer 링크가 담긴 영수증**을 발급합니다.

| | |
| --- | --- |
| **데모 영상 (2분 18초)** | **[Google Drive에서 보기](https://drive.google.com/file/d/1fr17rcfFVXi-C-D5bE_BXqlcl6UOAQH3/view?usp=sharing)** — 링크 생성 → devnet USDC 결제 → reference 자동 확인 → 영수증 → Explorer → 금액 불일치 거절 |
| 결제 전 화면 | `docs/screenshots/01-checkout-devnet.png` |
| 영수증 화면 | `docs/screenshots/02-receipt-devnet.png` |
| 금액 불일치 거절 화면 | `docs/screenshots/03-rejected-devnet.png` |
| **실제 devnet 거래 증거** | **[`docs/DEMO_EVIDENCE.md`](./docs/DEMO_EVIDENCE.md)** — 서명·슬롯·explorer 링크·영수증 해시 |

> 데모 영상은 devnet 테스트 자금만 쓰는 화면 녹화입니다(한국어 자막, 내레이션 없음). 1080p · H.264 MP4 · 10.3MB.

## 데모 영상 (Demo video)

[▶ Google Drive에서 보기 — 2분 18초 · 1080p · 한국어 자막](https://drive.google.com/file/d/1fr17rcfFVXi-C-D5bE_BXqlcl6UOAQH3/view?usp=sharing)

화면 순서: 결제 링크 생성(0.10 USDC) → 결제 → `reference` 자동 확인 → 서명·슬롯이 담긴 영수증 → Solana Explorer Success/Finalized → 금액 불일치(0.05 USDC) 거절 → 주문 목록(결제 완료/결제 대기).

---

## 1. 무엇을 증명하는가

기존 제품(Base USDC 결제 링크)에서 검증한 "링크 → 결제 → 영수증" 흐름을 솔라나로 옮기면서,
이번 빌드가 새로 증명하는 것은 **"말로 보냈다"가 아니라 "온체인에서 확인했다"** 입니다.

1. `solana:` 전송 요청 URL에 **수취인 · `spl-token`(USDC 민트) · `amount` · `reference` · `memo`** 를 넣어 링크·QR로 배포
2. `reference` 키로 `getSignaturesForAddress` 조회 → 온체인 트랜잭션 파싱
3. **수취인 · 토큰(mint) · 정확한 금액(base units) · reference** 4가지를 모두 통과한 거래만 확정
4. 통과한 거래로만 주문 `PAID` 전환 + **서명·슬롯·주문번호·explorer devnet 링크** 영수증 발급

## 2. 방어 규칙 (테스트로 고정)

| 규칙 | 동작 | 테스트 |
| --- | --- | --- |
| 서버가 온체인으로 확인한 거래로만 완료 | 클라이언트는 `POST /api/orders/:id/check`로 "다시 확인해 달라"만 요청할 수 있고, **서명·금액·상태를 보낼 수 없습니다.** 본문은 서버가 무시합니다 | `test/api.test.ts` |
| 금액이 틀린 거래 | `amount_mismatch`로 거절, 주문은 `PENDING` 유지, 영수증 없음 | `test/verify.test.ts`, `test/service.test.ts` |
| reference가 틀린 거래 | `reference_mismatch`로 거절 | `test/verify.test.ts` |
| 수취인·토큰이 틀린 거래 | `recipient_mismatch` / `mint_mismatch`로 거절 | `test/verify.test.ts` |
| 같은 서명 재확인 | **영수증 1개 유지**(같은 영수증 반환). 동시 요청 3건도 1개 | `test/service.test.ts` |
| 서명 재사용 | 한 서명은 한 주문만 정산(`signature_already_used`) | `test/service.test.ts` |
| 실패한 트랜잭션 | 건너뛰고 다음 후보를 계속 검사 | `test/verify.test.ts` |

거절된 시도는 지우지 않고 주문에 **`rejectedAttempts`** 로 남겨 화면에 표시합니다.

## 3. 빠른 실행

Node 20+ 필요.

```bash
npm install

# 1) 설정 파일
cp .env.example .env

# 2) devnet 테스트 지갑 2개 생성 (개인키는 .env 에만 저장, git-ignored)
npm run wallet:new -- merchant   # MERCHANT_SECRET_KEY + MERCHANT_WALLET
npm run wallet:new -- payer      # PAYER_SECRET_KEY (구매자/데모 결제자)

# 3) 구매자 지갑에 devnet 테스트 자금 받기 (주소는 위 명령이 출력)
#    SOL  → https://faucet.solana.com        (테스트 지갑 주소 입력, 기본 1 SOL)
#    USDC → https://faucet.circle.com        (Solana Devnet 선택, 20 USDC)
#    ※ 공개 devnet RPC의 requestAirdrop 은 폐쇄(HTTP 410)되어 웹 faucet만 됩니다.
#    ※ 계정/캡차 없이 SOL을 받으려면: npm run faucet:pow  (proof-of-work faucet, 자금 고갈 시 실패)

# 4) 서버
npm run build && npm start          # 또는 개발 모드: npm run dev
#  → http://localhost:3000

# 5) 판매자 화면에서 주문 생성 → 결제 화면(/pay/:id)의 QR을 지갑으로 스캔해 결제
#    또는 터미널에서 구매자 지갑으로 대신 결제:
npm run pay:devnet -- --order <orderId>

# 6) 테스트
npm test

# 7) 스크린샷 다시 만들기 (선택)
npx playwright install chromium
npm run screenshots
```

### 데모 시나리오 (금액 불일치 거절 시연)

```bash
npm run pay:devnet -- --order <orderId> --amount 0.05
# → 온체인 전송은 성공하지만 서버는 amount_mismatch 로 거절하고 주문은 PENDING 유지
```

## 4. API

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `POST` | `/api/orders` | `{ "amount": "0.10", "note": "..." }` → 주문 + `payUrl` 생성 |
| `GET` | `/api/orders` | 주문 목록 |
| `GET` | `/api/orders/:id` | 주문 + `payUrl` + 영수증(있으면) |
| `POST` | `/api/orders/:id/check` | **온체인 재확인**(본문 무시). `result.state`: `pending` / `rejected` / `paid` |
| `GET` | `/api/receipts/:id` | 영수증 JSON (PAID 전에는 404) |
| `GET` | `/pay/:id` | 결제 화면 (QR·링크·상태 폴링) |
| `GET` | `/r/:id` | 영수증 화면 (PAID 전에는 `/pay/:id`로 303) |
| `GET` | `/qr/:id.png` | Solana Pay URL의 QR PNG |

## 5. 구조

```
src/
  config.ts     devnet 전용 설정·검증 (mainnet이면 기동 거부)
  amount.ts     소수 문자열 ↔ base units 정확 변환 (float 미사용)
  link.ts       Solana Pay 전송 요청 URL 생성 + 공식 parseURL 로 self-check
  chain.ts      ChainClient 포트 + JSON-RPC 구현 (주입 가능)
  verify.ts     온체인 트랜잭션 파싱·4종 검증 (순수 함수 analyzeTransaction)
  receipt.ts    영수증 생성 + canonical JSON sha256 receipt_hash
  store.ts      JSON 파일 저장 (원자적 쓰기)
  service.ts    주문 생성 / 확인 / 영수증 1회 발급 (주문별 직렬화 lock)
  ui.ts         서버 렌더 HTML (결제·영수증 화면)
  server.ts     Express 라우트
scripts/
  new-wallet.ts devnet 테스트 지갑 생성
  pay-devnet.ts 구매자 지갑으로 Solana Pay 결제 실행 (테스트 자금)
  faucet-pow.ts 계정·캡차 없이 devnet SOL 받기 (proof-of-work faucet)
  screenshots.ts 실제 서버를 띄워 스크린샷 생성
test/           29개 자동 테스트 (fake chain 주입, 네트워크 불필요)
```

## 6. 보안 경계

- **devnet 전용**: `SOLANA_CLUSTER`가 devnet/testnet이 아니거나 RPC URL에 `mainnet`이 들어가면 프로세스가 시작하지 않습니다.
- **키**: 개인키는 `.env`(git-ignored)에만 있고 코드·저장소·화면에 나오지 않습니다. 서버는 판매자 지갑의 **공개키만** 씁니다(수취 확인용).
- **수탁 없음**: 서버는 결제 트랜잭션을 만들지도 서명하지도 않습니다. 구매자 지갑에서 직접 서명합니다.
- **에스크로·메인넷 자금 없음**: 이번 범위에 포함하지 않았습니다(아래 7 참고).
- **운영 코드·실사용자 데이터 미포함**: dallopay.com 코드는 가져오지 않았고, 이 저장소는 독립 실행됩니다.

## 7. 아직 안 되는 것 (한계)

- **Anchor 에스크로 미구현**: 데모데이(M2) 계획 항목입니다. 이 빌드에는 예치·정산·기한 도과 로직이 없습니다.
- **USDC 외 토큰/네이티브 SOL 결제 미지원**: SPL 토큰 전송만 검증합니다(`transfer`/`transferChecked`).
- **금액 합산 미지원**: 여러 transfer instruction의 합으로 금액을 맞추지 않습니다. 한 instruction이 정확히 일치해야 합니다.
- **영수증은 로컬 JSON 파일**: 서버 1대로 동작. 운영에는 DB + `receipts.signature` 유니크 인덱스가 필요합니다.
- **결제 대시보드·Base/솔라나 통합 목록**: 발표용 로드맵 항목으로 남아 있습니다.
- **웹훅 없음**: 구매자 화면 폴링 + 서버 재확인 방식입니다.
- **워커/재시도**: RPC 일시 오류는 다음 폴링에서 복구되지만, 백그라운드 재확인 잡은 없습니다.

## 8. 구현 노트

- **금액**: `0.10`을 float로 다루지 않습니다. `parseAmountToBaseUnits("0.1", 6) → 100000n`, URL에는 `formatAmountExact`로 `0.1`을 넣고, 검증은 `tokenAmount.amount`(정수 문자열)와 **정확히** 비교합니다.
- **reference**: 주문마다 새 ed25519 공개키를 만들어 URL에 넣고, 개인키는 폐기합니다. 지갑은 트랜잭션 계정에 이 키를 넣기만 하면 됩니다(`@solana/pay`의 `createTransfer`가 transferChecked 계정에 read-only로 추가).
- **수취인 판정**: 토큰 계정(ATA) 주소를 비교하는 대신, 트랜잭션의 `pre/postTokenBalances`에서 **토큰 계정의 owner가 판매자 지갑인지** 확인합니다(token-2022 포함).
- **memo**: URL의 `memo`는 지갑이 온체인 memo instruction으로 넣습니다. 검증 시 참고 정보로 영수증에 기록하며, 4종 필수 검증에는 포함하지 않습니다.
- **스택**: Node 20 + TypeScript + Express, `@solana/kit`(RPC·서명), `@solana/pay` 1.x(URL 규격 파서·`createTransfer`), `qrcode`.
- **검증 방식**: 공식 `validateTransfer` 대신 동일 규칙을 직접 파싱해 구현했습니다. 거절 사유(금액/수취인/토큰/reference)를 구분해 화면에 보여주기 위해서입니다.

## 9. 라이선스

MIT — `LICENSE` 참고.

---

문의: 정현욱 · DalloPay (dallopay.com) · 사업자등록번호 705-13-03233

## Prediction-market escrow

The optional [matched-market settlement module](docs/PREDICTION_ESCROW.md) turns two verified Solana Pay deposits into a two-signature SPL Token payout instruction. Its local Solana VM demo runs without funded wallets.
