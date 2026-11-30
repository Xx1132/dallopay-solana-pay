# 데모 증거 기록 (devnet)

> **Solana devnet · Test funds only** — 아래 트랜잭션은 Solana **devnet**에서 실행된 테스트 자금 거래입니다. 실제 결제 효력이 없습니다.

이 문서는 "실제로 devnet에서 결제가 일어나고, 서버가 온체인에서 검증해 영수증을 발급했다"는 증거를 기록합니다.
커밋되는 값은 **공개 정보(주소·서명·슬롯·explorer 링크)** 뿐이며, 개인키는 포함하지 않습니다.

## 1. 환경

| 항목 | 값 |
| --- | --- |
| cluster | devnet (`https://api.devnet.solana.com`) |
| 토큰 | USDC (devnet) · mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` · 6 decimals |
| 판매자(수취) 지갑 | `7JKGkKEMw2F5Sf967Ddnd91CGrxFJ2HDEeDXeXud8VW4` |
| 구매자(결제) 지갑 | `bC7zHbwgxNJBy4KMktWD3wQMcHj6syprAw169ZoHJRG` |
| 테스트 자금 출처 | SOL: faucet.solana.com / USDC: faucet.circle.com (Solana Devnet) |

## 2. 실제 결제 트랜잭션

_(결제 실행 후 이 표를 채웁니다 — 아래 값은 실행 시 자동으로 갱신됩니다.)_

| 항목 | 값 |
| --- | --- |
| 주문번호 | |
| 결제 금액 | |
| 트랜잭션 서명 | |
| 슬롯 | |
| 블록 시각 | |
| explorer | `https://explorer.solana.com/tx/<signature>?cluster=devnet` |
| 영수증 번호 | |
| receipt_hash | |

## 3. 거절 검증 (금액 불일치)

_(0.05 USDC로 보낸 뒤 서버가 거절한 기록을 여기에 남깁니다.)_

| 항목 | 값 |
| --- | --- |
| 주문번호 | |
| 트랜잭션 서명 | |
| 서버 판정 | `rejected` / `amount_mismatch` |
| 주문 상태 | `PENDING` 유지 (영수증 없음) |

## 4. 화면 캡처

| 화면 | 파일 |
| --- | --- |
| 결제 전 (QR + Solana Pay 링크 + devnet 배너) | `docs/screenshots/01-checkout-devnet.png` |
| 서버 검증 완료 후 영수증 (주문번호 + explorer 링크 + devnet 배너) | `docs/screenshots/02-receipt-devnet.png` |

## 5. 자동 테스트

```
$ npm test
# tests 28
# pass 28
# fail 0
```
