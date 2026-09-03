import type { Api } from '../lib/types';
import { createMockApi } from './mock';
import { createSupabaseApi } from './supabase';

const useMock = import.meta.env.VITE_MOCK === '1' || !import.meta.env.VITE_SUPABASE_URL;
if (useMock && import.meta.env.VITE_MOCK !== '1') {
  console.warn('VITE_SUPABASE_URL 이 없어 목업 모드로 동작합니다 (.env 파일을 확인하세요)');
}

export const api: Api = useMock ? createMockApi() : createSupabaseApi();
export const isMock = useMock;
