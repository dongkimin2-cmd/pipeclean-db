import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PHOTO_SLOTS, type Api, type Profile, type Record, type Request } from '../lib/types';

const BUCKET = 'photos';

export function createSupabaseApi(): Api {
  const sb: SupabaseClient = createClient(
    import.meta.env.VITE_SUPABASE_URL as string,
    import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    { auth: { persistSession: true, autoRefreshToken: true } },
  );

  async function loadProfile(): Promise<Profile | null> {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw error;
    // 트리거가 아직 프로필을 만들기 전이면 잠시 후 재시도
    if (!data) { await new Promise(r => setTimeout(r, 600)); return loadProfile(); }
    return data as Profile;
  }
  const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

  return {
    /* ---------- auth ---------- */
    async getSession() {
      const { data: { session } } = await sb.auth.getSession();
      return session ? loadProfile() : null;
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_ev, session) => {
        // 콜백 안에서 직접 await 하면 교착이 생길 수 있어 다음 틱으로
        setTimeout(() => { session ? loadProfile().then(cb).catch(() => cb(null)) : cb(null); }, 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password }); fail(error);
    },
    async signUp(email, password, name, phone) {
      const { error } = await sb.auth.signUp({ email, password, options: { data: { name, phone } } }); fail(error);
    },
    async signOut() { await sb.auth.signOut(); },
    refreshProfile: loadProfile,
    async updateMyProfile(patch) {
      const { data: { user } } = await sb.auth.getUser();
      if (!user) throw new Error('로그인이 필요합니다');
      const { error } = await sb.from('profiles').update(patch).eq('id', user.id); fail(error);
    },

    /* ---------- requests ---------- */
    async listRequests() {
      const { data, error } = await sb.from('requests').select('*').is('deleted_at', null).order('submitted_at', { ascending: false });
      fail(error); return (data ?? []) as Request[];
    },
    subscribeRequests(cb) {
      const ch = sb.channel('requests-live').on('postgres_changes', { event: '*', schema: 'public', table: 'requests' }, () => cb()).subscribe();
      return () => { sb.removeChannel(ch); };
    },
    async setRequestStatus(id, status, assignee) {
      const patch: Partial<Request> = { status };
      if (status === '출동중' && assignee) { patch.assignee_id = assignee.id; patch.assignee_name = assignee.name; }
      if (status === '신규') { patch.assignee_id = null; patch.assignee_name = null; }
      const { error } = await sb.from('requests').update(patch).eq('id', id); fail(error);
    },
    async createRequest(input) {
      const { data: { user } } = await sb.auth.getUser();
      const { data, error } = await sb.from('requests').insert({ ...input, source: 'manual', created_by: user?.id }).select().single();
      fail(error); return data as Request;
    },
    async updateRequest(id, input) {
      const { error } = await sb.from('requests').update(input).eq('id', id); fail(error);
    },
    async deleteRequest(id) {
      const { error } = await sb.from('requests').update({ deleted_at: new Date().toISOString() }).eq('id', id); fail(error);
    },

    /* ---------- records ---------- */
    async listRecords() {
      const { data, error } = await sb.from('records').select('*').order('work_date', { ascending: false }).order('created_at', { ascending: false });
      fail(error); return (data ?? []) as Record[];
    },
    async getRecord(id) {
      const { data, error } = await sb.from('records').select('*').eq('id', id).maybeSingle(); fail(error); return data as Record | null;
    },
    async saveRecord(input, photos, editingId) {
      const { data: { user } } = await sb.auth.getUser();
      if (!user) throw new Error('로그인이 필요합니다');
      let rec: Record;
      if (editingId) {
        const { data, error } = await sb.from('records').update(input).eq('id', editingId).select().single(); fail(error); rec = data as Record;
      } else {
        const { data, error } = await sb.from('records').insert({ ...input, worker_id: user.id, created_by: user.id }).select().single(); fail(error); rec = data as Record;
      }
      // 사진 업로드 (경로는 기록 id 기준 — 수정 시 덮어씀)
      const patch: Partial<Record> = {};
      for (const slot of PHOTO_SLOTS) {
        const blob = photos[slot];
        if (!blob) continue;
        const path = `${rec.id}/${slot}.jpg`;
        const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: true });
        if (error) throw new Error('사진 업로드 실패: ' + error.message);
        patch[('photo_' + slot) as 'photo_s_dirty'] = path;
      }
      if (Object.keys(patch).length) {
        const { data, error } = await sb.from('records').update(patch).eq('id', rec.id).select().single(); fail(error); rec = data as Record;
      }
      return rec;
    },
    async deleteRecord(id) {
      await sb.storage.from(BUCKET).remove(PHOTO_SLOTS.map(slot => `${id}/${slot}.jpg`));
      const { error } = await sb.from('records').delete().eq('id', id); fail(error);
    },
    async photoUrl(path) {
      if (!path) return null;
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
      if (error) return null; return data.signedUrl;
    },
    async photoBlob(path) {
      const { data, error } = await sb.storage.from(BUCKET).download(path);
      if (error || !data) throw new Error('사진을 내려받지 못했습니다: ' + path); return data;
    },

    /* ---------- admin ---------- */
    async listProfiles() {
      const { data, error } = await sb.from('profiles').select('*').order('created_at', { ascending: false }); fail(error); return (data ?? []) as Profile[];
    },
    async setProfile(id, patch) {
      const { error } = await sb.from('profiles').update(patch).eq('id', id); fail(error);
    },
  };
}
