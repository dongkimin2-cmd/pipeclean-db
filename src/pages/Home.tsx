import { useApartments } from '../components/RequestFields';
import { Logo, APP_NAME } from '../components/Logo';
import { go } from '../lib/router';
import type { ApartmentPublic } from '../lib/types';

/**
 * 첫 화면 (#/) — 히어로 + "지금 접수 중인 단지" 목록.
 * 단지 카드를 누르면 그 단지가 고정된 신청 페이지(#/apply?apt=단지명)로 바로 이동. 기사·관리자는 우상단 "기사 로그인"
 */
export default function Home() {
  const apts = useApartments();   // 사용 중인 단지 + 평형·가격 (로그인 없이)
  const open = (a: ApartmentPublic) => { if (a.sizes.length) go('/apply?apt=' + encodeURIComponent(a.name)); };
  return (
    <div className="home">
      <div className="home-bar">
        <div className="logo"><Logo height={40} /><span className="sr">{APP_NAME}</span></div>
        <button type="button" className="home-login" onClick={() => go('/login')}>기사 로그인</button>
      </div>
      <div className="hero">
        <div className="kicker">수도·난방배관 세정</div>
        <h2>막힌 배관,<br />녹물 없이 새것처럼</h2>
        <p>노후 배관의 녹물·이물질을 세정해<br />물 흐름과 난방 효율을 되살립니다.</p>
        <div className="badges"><span>국가에너지효율복원사업 선정</span><span>용인시장 표창</span><span>특허기술 보유</span><span>배상책임보험 1억</span></div>
      </div>
      <div className="home-sec"><h3>지금 접수 중인 단지</h3><span className="sub">평일 9~11 · 12~14 · 15~17시 · 시간대당 출동 팀 수만큼</span></div>
      {!apts && <div className="loading">단지 목록 불러오는 중…</div>}
      {apts?.map(a => <AptCard key={a.name} a={a} onOpen={() => open(a)} />)}
      <p className="home-note">단지를 누르면 바로 신청으로 이동합니다 · 로그인 없이 1분</p>
    </div>
  );
}

/** 단지 카드 — 평형·가격이 등록된 단지만 누를 수 있음 */
function AptCard({ a, onOpen }: { a: ApartmentPublic; onOpen: () => void }) {
  const ready = a.sizes.length > 0;
  const sizes = a.sizes.map(s => s.size.replace(/평형$/, '')).join('·');
  const min = ready ? Math.min(...a.sizes.map(s => Math.min(Number(s.price) || 0, Number(s.price_heat) > 0 ? Number(s.price_heat) : Infinity))) : 0;   // 난방만 가격이 있으면 그쪽이 더 낮음
  return (
    <button type="button" className={'apt-card' + (ready ? '' : ' off')} onClick={onOpen} disabled={!ready} aria-label={a.name + (ready ? ' 신청' : ' 접수 준비 중')}>
      <div>
        <div className="an">{a.name}</div>
        <div className="as">{ready ? `${sizes}평형 · ${min.toLocaleString('ko-KR')}원~` : '평형·가격 등록 전'}</div>
      </div>
      <div className="ar">
        {ready ? <span className="pill live">접수 중</span> : <span className="pill gray">접수 준비 중</span>}
        {ready && <span className="chev">›</span>}
      </div>
    </button>
  );
}
