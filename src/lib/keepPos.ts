/** 48차: 버튼을 눌러 무언가 펼치거나 접을 때 화면이 튀지 않게 — 누른 버튼이 화면에서 같은 자리에 있도록 스크롤을 보정.
 *  왜 튀는가: 눌러서 다른 곳(특히 위쪽)에 펼쳐져 있던 카드가 접히면 그만큼 아래 내용이 위로 올라오고, 브라우저는 그걸 따라가지 않아
 *  누른 버튼이 다른 위치로 가 버림. 여기서는 클릭 직전 버튼의 화면 위치를 기억했다가 렌더 뒤 차이만큼 scrollBy 로 되돌림.
 *  제외: submit 버튼(신청 페이지 단계 이동은 맨 위로 가는 게 맞음) · .pager(페이지 넘김은 맨 위로) · data-noanchor · 화면 고정 요소(nav.tabbar, .modal) 안 버튼.
 *  버튼이 사라졌으면(화면 전환·폼으로 바뀜) 아무것도 안 함 */
export function installKeepPos() {
  const onClick = (e: MouseEvent) => {
    const t = e.target as Element | null;
    const b = t?.closest?.('button') as HTMLButtonElement | null;
    if (!b || b.type === 'submit' || b.hasAttribute('data-noanchor') || b.closest('.pager, nav.tabbar, .modal, header')) return;
    const top = b.getBoundingClientRect().top;
    let n = 0;
    const check = () => {
      if (!b.isConnected) return;
      const d = b.getBoundingClientRect().top - top;
      if (Math.abs(d) > 1) window.scrollBy(0, d);
      if (++n < 3) requestAnimationFrame(check);   // 렌더가 한 프레임 늦게 끝나는 경우까지 2~3프레임 봄
    };
    requestAnimationFrame(check);
  };
  document.addEventListener('click', onClick, true);
  return () => document.removeEventListener('click', onClick, true);
}
