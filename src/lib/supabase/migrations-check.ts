import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export type MigrationStatus = { file: string; label: string; applied: boolean; detail?: string };

/**
 * Supabase 에 어떤 마이그레이션(SQL)이 아직 적용되지 않았는지 점검.
 * 각 파일이 만드는 대표 객체(컬럼·함수)가 있는지로 판단한다. 새 마이그레이션을 추가하면 여기에도 한 줄 추가.
 */
export const getMissingMigrations = cache(async (): Promise<MigrationStatus[]> => {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  // test 는 적용됐으면 null, 아니면 원인 문구를 돌려준다
  const checks: { file: string; label: string; test: () => Promise<string | null> }[] = [
    {
      file: "0001_init.sql",
      label: "기본 테이블",
      test: async () => { const { error } = await supabase.from("team_settings").select("id").limit(1); return error ? error.message : null; },
    },
    {
      file: "0002_open_access.sql",
      label: "오픈형 접근 · 역할",
      test: async () => {
        const { error } = await supabase.rpc("is_scorer");
        return error && /could not find|does not exist|404/i.test(error.message) ? error.message : null;
      },
    },
    {
      file: "0003_auto_roles.sql",
      label: "대표 계정 자동 역할",
      test: async () => {
        const { error } = await supabase.rpc("default_role_for_email", { p_email: "x@x" });
        return error && /could not find|does not exist|404/i.test(error.message) ? error.message : null;
      },
    },
    {
      file: "0004_rsvp.sql",
      label: "사전 투표 · 노쇼",
      test: async () => {
        const { error } = await supabase.from("attendance").select("rsvp").limit(1);
        return error && /rsvp/i.test(error.message) ? error.message : null;
      },
    },
    {
      file: "0005_opponent.sql",
      label: "상대팀 경기 모드",
      test: async () => {
        const { error } = await supabase.from("matches").select("opponent").limit(1);
        return error && /opponent/i.test(error.message) ? error.message : null;
      },
    },
    {
      file: "0006_game_timer.sql",
      label: "공유 타이머",
      test: async () => {
        const { error } = await supabase.from("games").select("timer_running").limit(1);
        return error && /timer_running/i.test(error.message) ? error.message : null;
      },
    },
    {
      file: "0007_guest_players.sql",
      label: "용병 선수",
      test: async () => {
        const { error } = await supabase.from("players").select("is_guest").limit(1);
        return error && /is_guest/i.test(error.message) ? error.message : null;
      },
    },
    {
      file: "0008_auto_complete.sql",
      label: "지난 모임 자동 완료",
      test: async () => {
        const { error } = await supabase.rpc("fn_auto_complete_matches");
        return error && /could not find|does not exist|404/i.test(error.message) ? error.message : null;
      },
    },
    {
      file: "0009_scorer_scope.sql",
      label: "기록원 권한 축소(모임 등록·수정·삭제는 대표만)",
      test: async () => {
        const { data, error } = await supabase.rpc("fn_schema_version");
        if (error && /could not find|does not exist|404/i.test(error.message)) return error.message;
        return error ? null : typeof data === "number" && data < 9 ? `schema version ${data}` : null;
      },
    },
  ];
  const results = await Promise.all(
    checks.map(async (c) => {
      const detail = await c.test().catch((e) => (e instanceof Error ? e.message : String(e)));
      return { file: c.file, label: c.label, applied: detail === null, detail: detail ?? undefined };
    }),
  );
  return results.filter((r) => !r.applied);
});
