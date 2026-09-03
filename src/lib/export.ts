import JSZip from 'jszip';
import type { Api, Record } from './types';
import { today } from './format';

export function csvText(records: Record[]): string {
  const H = ['시공날짜', '주소', '준공연도', '배관재질', '시공기사', '신청자', '연락처',
    '수도_녹물NTU', '수도_세척후NTU', '수도_기준달성(0.5)', '난방_녹물NTU', '난방_세척후NTU', '난방_기준충족(10)',
    '사진수', '비고', '저장시각'];
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const photoCount = (r: Record) => [r.photo_s_dirty, r.photo_s_clean, r.photo_h_dirty, r.photo_h_clean].filter(Boolean).length;
  const L = records.map(r => [
    r.work_date, r.addr, r.completion_year ?? '', r.pipe_material, r.worker_name, r.client_name, r.client_phone,
    r.s_dirty ?? '', r.s_clean ?? '', r.s_clean === null ? '' : (Number(r.s_clean) <= 0.5 ? 'Y' : 'N'),
    r.h_dirty ?? '', r.h_clean ?? '', r.h_clean === null ? '' : (Number(r.h_clean) <= 10 ? 'Y' : 'N'),
    photoCount(r), r.memo, r.created_at,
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
  const SLOT_NAME = { photo_s_dirty: '수도_녹물', photo_s_clean: '수도_세척후', photo_h_dirty: '난방_녹물', photo_h_clean: '난방_세척후' } as const;
  for (const r of records) {
    let base = `사진/${r.work_date}_${safe(r.addr)}`;
    seen[base] = (seen[base] ?? 0) + 1; if (seen[base] > 1) base += `(${seen[base]})`;
    for (const col of Object.keys(SLOT_NAME) as (keyof typeof SLOT_NAME)[]) {
      const path = r[col];
      if (path) jobs.push({ path, name: `${base}_${SLOT_NAME[col]}.jpg` });
    }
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
