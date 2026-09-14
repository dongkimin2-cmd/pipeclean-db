import { go } from '../lib/router';

/** 첫 화면 (#/) — 고객은 "신청하기", 기사·관리자는 "기사 로그인" 으로 이동 */
export default function Home() {
  return (
    <div className="card home">
      <div className="home-head">
        <div className="kicker">수도·난방배관 세정</div>
        <h2>배관세정 앱</h2>
        <p className="note">노후 배관의 녹물·이물질을 세정해 물 흐름과 난방 효율을 되살립니다.</p>
      </div>
      <button className="btn home-btn" type="button" onClick={() => go('/apply')}>
        <b>신청하기</b><span>세정 접수 · 로그인 없이 바로</span>
      </button>
      <button className="btn ghost home-btn" type="button" onClick={() => go('/login')}>
        <b>기사 로그인</b><span>시공 기사 · 관리자</span>
      </button>
    </div>
  );
}
