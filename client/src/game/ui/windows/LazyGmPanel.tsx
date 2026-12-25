// GM 도구 창의 지연 로딩 껍데기(CL25 3번). 창을 처음 열 때만 GmPanel 모듈을 받아 일반 계정 번들에 운영 화면 코드를 넣지 않는다.
import type { App } from "../../app/App";
import { lazyComponent } from "../core/lazyComponent";

export const LazyGmPanel = lazyComponent<{ app: App }>(() => import("./GmPanel").then(module => module.GmPanelWindow), "운영 도구를 불러오는 중입니다.");
