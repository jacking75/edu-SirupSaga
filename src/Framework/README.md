# 고정 기반 프레임워크

MmoLogicThreads2의 `2d86a4d1d32a555fd52ab44abf23aaa2dbc57000` 버전에서 Mmo.Core, Mmo.Data, Mmo.Analyzers를 가져왔다. 원본 MIT LICENSE와 파일별 SHA-256을 `source-manifest.json`에 보존한다. 코어 구현은 수정하지 않는다.

원본 게임 전용 migration SQL과 게임 도메인은 가져오지 않는다. `reference-patterns`는 원본 FrameDriver와 AsyncBridge/CompletionRegistry를 참고용 텍스트로 보존하며 빌드에 포함하지 않는다. SirupSaga의 프레임 조립은 단일 GameNode에서 `0 → A → B → C → D` 완료 배리어와 상태 소유권을 유지한다.

Mmo.Data는 작업별 연결과 SqlKata QueryFactory를 유지한다. 서버의 영속 모델과 migration은 SirupSaga 전용 코드에서 구현한다. analyzer는 실제 서버 프로젝트가 명시적으로 참조한다.
