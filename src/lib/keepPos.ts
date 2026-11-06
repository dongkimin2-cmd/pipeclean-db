/** 48차: 버튼을 눌러 무언가 펼치거나 접을 때 화면이 튀지 않게 — 누른 버튼이 화면에서 같은 자리에 있도록 스크롤을 보정.
 *  왜 튀는가: 눌러서 다른 곳(특히 위쪽)에 펼쳐져 있던 카드가 접히면 그만큼 아래 내용이 위로 올라오고, 브라우저는 그걸 따라가지 않아
 *  누른 버튼이 다른 위치로 가 버림.
 *  방식(48차 3차분에서 변경): 처음엔 문서 전체 click 을 가로채 프레임마다 보정했는데 사용자 환경에서 오히려 위로 튀는 문제가 생겨,
 *  **해당 화면 컴포넌트가 직접** 누른 버튼을 `anchorPos(el)` 로 기억하고, 렌더 직후(`useKeepPos` 의 useLayoutEffect, 그리기 전) 한 번만 차이만큼
 *  scrollBy 하는 방식으로 바꿈. 150ms 안에 렌더가 없으면 그냥 버림(화면 전환·비동기 재로딩에는 손대지 않음). 버튼이 사라졌으면 아무것도 안 함 */
import { useLayoutEffect } from 'react';

let pending: { el: Element; top: number; at: number } | null = null;

/** 클릭 핸들러 맨 앞에서: 이 요소(보통 누른 버튼)를 화면 같은 자리에 두고 싶다 */
export function anchorPos(el: Element | null | undefined) {
  pending = el ? { el, top: el.getBoundingClientRect().top, at: performance.now() } : null;
}

/** 렌더 직후 보정 — 펼치기/접기 상태를 가진 컴포넌트에서 한 번 호출 */
export function useKeepPos() {
  useLayoutEffect(() => {
    if (!pending) return;
    const p = pending; pending = null;
    if (performance.now() - p.at > 150 || !p.el.isConnected) return;
    const d = p.el.getBoundingClientRect().top - p.top;
    if (Math.abs(d) > 1) window.scrollBy(0, d);
  });
}
