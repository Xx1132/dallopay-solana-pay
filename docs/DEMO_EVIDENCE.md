# 데모 증거 기록 (Solana devnet)

> **Solana devnet · Test funds only** — 아래 트랜잭션은 Solana **devnet**에서 실행된 테스트 자금 거래입니다. 실제 결제 효력이 없습니다.

이 문서는 "실제 devnet 결제가 일어났고, 서버가 온체인에서 검증해 영수증을 발급했다"는 증거를 기록합니다.
기록된 값은 모두 **공개 정보(지갑 주소·서명·슬롯·explorer 링크)** 이며 개인키는 어디에도 없습니다.

- 실행일: 2026-11-30 (KST)
- cluster: `devnet` (`https://api.devnet.solana.com`)
- 토큰: devnet USDC · mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` · decimals 6
- 판매자(수취) 지갑: `7JKGkKEMw2F5Sf967Ddnd91CGrxFJ2HDEeDXeXud8VW4`
- 구매자(결제) 지갑: `bC7zHbwgxNJBy4KMktWD3wQMcHj6syprAw169ZoHJRG`
- 테스트 자금: USDC는 Circle faucet(Solana Devnet), SOL은 솔라나 재단 faucet — 둘 다 테스트 자금만 사용

---

## 1. 정상 결제 1건 (수락 경로)

| 항목 | 값 |
| --- | --- |
| 주문번호 | `DP-20261130-2625` |
| 결제 금액 | 0.10 USDC (`100000` base units) |
| 트랜잭션 서명 | `Jij1o6YKqcPyc7Q2SvAw5ZT8GiybQed3joFLwzaGLJzTJwcqUAnXsFr5HckxJevGTwgzEeeoxC9EukGR4C9FAVZ` |
| 슬롯 | `527936894` |
| 블록 시각 | `2026-11-30T11:51:34Z` (KST 20:51:34) |
| explorer | https://explorer.solana.com/tx/Jij1o6YKqcPyc7Q2SvAw5ZT8GiybQed3joFLwzaGLJzTJwcqUAnXsFr5HckxJevGTwgzEeeoxC9EukGR4C9FAVZ?cluster=devnet |
| reference | `ErXnxivWjHNcQBSqUkXaKg6BrqCNvKToNJvNLjVZshin` |
| memo (온체인) | `DalloPay:DP-20261130-2625` |
| 영수증 번호 | `DR-20261130-65C8` |
| receipt_hash (sha256) | `2acae575fc8b8202afce50894064966ef9ccd368f0b9c47251c428d2a0ea9471` |

**트랜잭션에서 실제로 확인된 값** (RPC `getTransaction`, jsonParsed):

```
slot 527936894 · err: null
memo            : DalloPay:DP-20261130-2625
transferChecked : mint 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU
                  amount 100000 (0.1 USDC)
                  destination 토큰계정 owner = 7JKGkKEMw2F5Sf967Ddnd91CGrxFJ2HDEeDXeXud8VW4 (판매자)
reference       : ErXnxivWjHNcQBSqUkXaKg6BrqCNvKToNJvNLjVZshin ∈ accountKeys
```

영수증 JSON 원문: [`docs/demo-receipt.json`](./demo-receipt.json)

## 2. 금액 불일치 거절 1건 (거절 경로)

같은 판매자·같은 reference로 **0.05 USDC만** 보낸 실제 온체인 트랜잭션입니다.
전송 자체는 성공했지만 서버가 금액 불일치로 **완료 처리하지 않았고**, 주문은 `PENDING`, 영수증은 발급되지 않았습니다.

| 항목 | 값 |
| --- | --- |
| 주문번호 | `DP-20261130-13CE` |
| 주문 금액 | 0.10 USDC |
| 실제 전송 금액 | 0.05 USDC (`50000` base units) |
| 트랜잭션 서명 | `pwgzG8ExiA9veowbERUMfGEvd8h5LoCFfnpUac9xGo9ybXejvJBSxR7dXjraQZuB9ADM8DHmjatBR6r1ehVd9Ks` |
| explorer | https://explorer.solana.com/tx/pwgzG8ExiA9veowbERUMfGEvd8h5LoCFfnpUac9xGo9ybXejvJBSxR7dXjraQZuB9ADM8DHmjatBR6r1ehVd9Ks?cluster=devnet |
| 서버 판정 | `rejected` · `amount_mismatch` |
| 상세 | `금액이 다릅니다. 기대: 100000 base units, 실제: 50000` |
| 주문 상태 | `PENDING` (영수증 없음) |

화면: `docs/screenshots/03-rejected-devnet.png`

## 3. 준비 트랜잭션 (참고)

첫 결제 때 판매자 지갑의 USDC 토큰 계정(ATA)이 없어서 구매자 스크립트가 idempotent create ATA를 먼저 보냈습니다.

| 항목 | 값 |
| --- | --- |
| ATA 생성 서명 | `5S4CQdU8GcDFvkviNcfweWCC5SvYrEwFAEwGynNnNCii4uooWEYWXsajknKZcqXcrcG3wZ7Sza5YNgrNRJLTrjy8` |

개발 중 실행한 첫 검증 결제(같은 코드, 이전 주문 `DP-20261130-0DFD`):
`379cT6SJ4AVg1VhjQ4U97xp9cserGxWhizCqApsZRqSvqfdUGFg2kN29vXc8ocwKiaV4pkuaqpyrBiXtcKYTwjfK`
— 이 트랜잭션에서 RPC가 `authority` 대신 `multisigAuthority` + `signers`를 돌려주는 것을 발견해 파서를 보완했고(테스트 추가), 위 1번 결제는 보완된 코드로 다시 실행한 것입니다.

## 4. 화면 캡처 (실제 서버 렌더 결과)

| 화면 | 파일 |
| --- | --- |
| 결제 전: 주문번호 · 0.10 USDC · QR · Solana Pay 링크 · `Solana devnet · Test funds only` | `docs/screenshots/01-checkout-devnet.png` |
| 서버 검증 완료 후 영수증: 주문번호 `DP-20261130-2625` · 금액 · 수취/보낸 지갑 · 서명 · 슬롯 · explorer 링크 · `Solana devnet · Test funds only` | `docs/screenshots/02-receipt-devnet.png` |
| 거절 화면: 실제 0.05 USDC 전송이 `amount_mismatch`로 거절되고 주문은 대기 유지 | `docs/screenshots/03-rejected-devnet.png` |

캡처 방법: `npm run screenshots` (앱을 in-process로 띄우고 headless Chromium으로 실제 페이지를 촬영).

## 5. 자동 테스트

```
$ npm test
# tests 29
# pass 29
# fail 0
```

- 정상 결제 수락, 금액/reference/수취인/토큰 불일치 거절, 실패 트랜잭션 건너뛰기
- 같은 서명 재확인 → 영수증 1개, 동시 확인 3건 → 영수증 1개
- 한 서명이 두 주문을 정산하지 못함(재사용 차단)
- 클라이언트가 서명을 보내도 PAID가 되지 않음
- 실제 devnet 트랜잭션의 `multisigAuthority` 형태 파싱(회귀 테스트)
