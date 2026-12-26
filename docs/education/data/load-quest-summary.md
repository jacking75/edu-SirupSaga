# 파티 의뢰 반복 부하의 실행별 요약 (2026-12-26, 조합마다 1회)

## quest-graph-spread: spread, 봇 48

seed 1, 준비 5s, 측정 20s, 표본 401틱, 세션 54, 맵 3, B 동시 워커 최대 7, 송신 24000묶음.
이동 입력 수락: 마지막 수락 번호 합 24000 / 보낸 입력 합 24000.
틱 진행: 초당 20.0회.
의뢰: 파티 24개, 처치 26회(준비 구간 포함), 반납 성공 306건, 실패 0건.
프로세스 할당 평균 972 KiB/틱.
GC gen0 25, gen1 25, gen2 1. 50ms 초과 0틱. 송신 2212 KiB/s.
틱당 평균: actor 변화분 205개, CombatFull 3개, 메시지 120개.
section별 전투 목록 재구성: 평균 0.091 ms, 41.3 KiB/틱.

| 값 (ms) | p50 | p95 | p99 | 최대 |
|---|---:|---:|---:|---:|
| frame | 1.624 | 3.598 | 6.222 | 7.785 |
| admin(0) | 0.487 | 0.692 | 0.85 | 5.162 |
| nonSpatial(A) | 0.002 | 0.003 | 0.006 | 0.02 |
| spatial(B) | 0.363 | 0.659 | 3.381 | 4.823 |
| migrate(C) | 0.18 | 0.326 | 0.416 | 2.697 |
| deliver(D) | 0.546 | 1.133 | 3.228 | 6.558 |
| B 작업 합 | 0.702 | 1.068 | 9.795 | 17.031 |
| B 임계 경로 | 0.209 | 0.341 | 3.117 | 4.737 |

종료 시 health: `{"tick":2473,"sessions":54,"mode":"Graph","frames":2473,"overruns":1,"lastFrameMs":1.6688,"fatalError":null,"sourceHeartbeatDeferrals":0,"mapInstances":3,"spatialSections":108}`

## quest-graph-hotspot: hotspot, 봇 48

seed 1, 준비 5s, 측정 20s, 표본 401틱, 세션 54, 맵 1, B 동시 워커 최대 5, 송신 24000묶음.
이동 입력 수락: 마지막 수락 번호 합 24000 / 보낸 입력 합 24000.
틱 진행: 초당 20.0회.
의뢰: 파티 24개, 처치 5회(준비 구간 포함), 반납 성공 306건, 실패 0건.
프로세스 할당 평균 2576 KiB/틱.
GC gen0 25, gen1 25, gen2 0. 50ms 초과 0틱. 송신 2017 KiB/s.
틱당 평균: actor 변화분 112개, CombatFull 3개, 메시지 104개.
section별 전투 목록 재구성: 평균 0.046 ms, 16.2 KiB/틱.

| 값 (ms) | p50 | p95 | p99 | 최대 |
|---|---:|---:|---:|---:|
| frame | 1.77 | 4.239 | 7.497 | 8.158 |
| admin(0) | 0.41 | 0.58 | 0.89 | 5.889 |
| nonSpatial(A) | 0.002 | 0.003 | 0.003 | 0.008 |
| spatial(B) | 0.659 | 1.106 | 5.129 | 6.954 |
| migrate(C) | 0.143 | 0.263 | 0.411 | 5.349 |
| deliver(D) | 0.562 | 1.125 | 3.23 | 5.214 |
| B 작업 합 | 0.493 | 0.88 | 5.018 | 6.816 |
| B 임계 경로 | 0.487 | 0.87 | 5.013 | 6.811 |

종료 시 health: `{"tick":2463,"sessions":54,"mode":"Graph","frames":2463,"overruns":1,"lastFrameMs":1.9458,"fatalError":null,"sourceHeartbeatDeferrals":0,"mapInstances":1,"spatialSections":50}`

## quest-single-spread: spread, 봇 48

seed 1, 준비 5s, 측정 20s, 표본 401틱, 세션 54, 맵 3, B 동시 워커 최대 1, 송신 24000묶음.
이동 입력 수락: 마지막 수락 번호 합 24000 / 보낸 입력 합 24000.
틱 진행: 초당 20.0회.
의뢰: 파티 24개, 처치 28회(준비 구간 포함), 반납 성공 306건, 실패 0건.
프로세스 할당 평균 2572 KiB/틱.
GC gen0 26, gen1 26, gen2 0. 50ms 초과 0틱. 송신 2224 KiB/s.
틱당 평균: actor 변화분 204개, CombatFull 4개, 메시지 120개.
section별 전투 목록 재구성: 평균 0.098 ms, 41.1 KiB/틱.

| 값 (ms) | p50 | p95 | p99 | 최대 |
|---|---:|---:|---:|---:|
| frame | 1.745 | 3.858 | 7.142 | 16.001 |
| admin(0) | 0.477 | 0.689 | 0.836 | 5.585 |
| nonSpatial(A) | 0.002 | 0.002 | 0.005 | 0.014 |
| spatial(B) | 0.508 | 0.848 | 3.37 | 6.128 |
| migrate(C) | 0.152 | 0.292 | 0.471 | 4.631 |
| deliver(D) | 0.557 | 1.034 | 3.706 | 14.636 |
| B 작업 합 | 0.501 | 0.834 | 3.361 | 6.117 |
| B 임계 경로 | 0.156 | 0.261 | 2.982 | 5.597 |

종료 시 health: `{"tick":2634,"sessions":54,"mode":"Single","frames":2634,"overruns":1,"lastFrameMs":1.5477,"fatalError":null,"sourceHeartbeatDeferrals":0,"mapInstances":3,"spatialSections":108}`

## quest-single-hotspot: hotspot, 봇 48

seed 1, 준비 5s, 측정 20s, 표본 401틱, 세션 54, 맵 1, B 동시 워커 최대 1, 송신 24000묶음.
이동 입력 수락: 마지막 수락 번호 합 24000 / 보낸 입력 합 24000.
틱 진행: 초당 20.0회.
의뢰: 파티 24개, 처치 5회(준비 구간 포함), 반납 성공 306건, 실패 0건.
프로세스 할당 평균 2542 KiB/틱.
GC gen0 29, gen1 29, gen2 1. 50ms 초과 0틱. 송신 2011 KiB/s.
틱당 평균: actor 변화분 111개, CombatFull 3개, 메시지 104개.
section별 전투 목록 재구성: 평균 0.064 ms, 16.3 KiB/틱.

| 값 (ms) | p50 | p95 | p99 | 최대 |
|---|---:|---:|---:|---:|
| frame | 1.689 | 3.935 | 6.301 | 7.535 |
| admin(0) | 0.433 | 0.644 | 1.272 | 6.443 |
| nonSpatial(A) | 0.002 | 0.003 | 0.009 | 0.035 |
| spatial(B) | 0.49 | 0.851 | 3.187 | 5.995 |
| migrate(C) | 0.144 | 0.265 | 0.41 | 4.139 |
| deliver(D) | 0.583 | 1.104 | 2.969 | 4.26 |
| B 작업 합 | 0.483 | 0.844 | 3.182 | 5.99 |
| B 임계 경로 | 0.48 | 0.836 | 3.179 | 5.987 |

종료 시 health: `{"tick":2559,"sessions":54,"mode":"Single","frames":2559,"overruns":1,"lastFrameMs":3.982,"fatalError":null,"sourceHeartbeatDeferrals":0,"mapInstances":1,"spatialSections":50}`
