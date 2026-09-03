import JSZip from 'jszip';
import type { Api, Record } from './types';
import { today } from './format';

export function csvText(records: Record[]): string {
  const H = ['시공날짜', '주소', '시공기사', '신청자', '연락처', '시공전NTU', '시공후NTU', '감소율%', '유량전L/min', '유량후L/min', '통수능회복%', '사진전', '사진후', '비고', '저장시각'];
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const L = records.map(r => [
    r.work_date, r.addr, r.worker_name, r.client_name, r.client_phone, r.before_ntu, r.after_ntu,
    r.pct === null ? '' : Number(r.pct).toFixed(1), r.q_before, r.q_after, r.flow_rec === null ? '' : Number(r.flow_rec).toFixed(0),
    r.photo_before ? 'Y' : 'N', r.photo_after ? 'Y' : 'N', r.memo, r.created_at,
  ].map(q).join(','));
  return '\uFEFF' + [H.join(','), ...L].join('\n');
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function exportCSV(records: Record[]) {
  download(new Blob([csvText(records)], { type: 'text/csv;charset=utf-8' }), `배관세정_기록_${today()}.csv`);
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 60);

/** 기록.csv + 사진/시공일_주소_전|후.jpg — 사진은 서버에서 내려받음 */
export async function exportZIP(records: Record[], api: Api, onProgress?: (done: number, total: number) => void): Promise<number> {
  const zip = new JSZip();
  zip.file('기록.csv', csvText(records));
  const seen: { [k: string]: number } = {};
  const jobs: { path: string; name: string }[] = [];
  for (const r of records) {
    let base = `사진/${r.work_date}_${safe(r.addr)}`;
    seen[base] = (seen[base] ?? 0) + 1; if (seen[base] > 1) base += `(${seen[base]})`;
    if (r.photo_before) jobs.push({ path: r.photo_before, name: `${base}_전.jpg` });
    if (r.photo_after) jobs.push({ path: r.photo_after, name: `${base}_후.jpg` });
  }
  let done = 0;
  // 4개씩 병렬 다운로드
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(jobs.slice(i, i + 4).map(async j => {
      try { zip.file(j.name, await api.photoBlob(j.path)); } catch { /* 누락 사진은 건너뜀 */ }
      done++; onProgress?.(done, jobs.length);
    }));
  }
  download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `배관세정_기록_${today()}.zip`);
  return jobs.length;
}
