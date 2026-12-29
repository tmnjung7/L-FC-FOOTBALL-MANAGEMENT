"use server";

import { createClient } from "@/lib/supabase/server";

/** 기록원 계정 아이디. 이메일은 `${SCORER_LOGIN_ID}@${도메인}` */
const SCORER_ID = process.env.SCORER_LOGIN_ID ?? "lfc3";
const DOMAIN = process.env.NEXT_PUBLIC_LOGIN_EMAIL_DOMAIN ?? "lfc.team";

type Result = { ok: true } | { error: string };

/**
 * 기록원(lfc3) 비밀번호 없이 로그인.
 * 실제 비밀번호는 서버 환경변수 SCORER_PASSWORD 에만 있고, 서버가 대신 로그인해 세션 쿠키를 심는다.
 * 기록원 권한은 0009 마이그레이션으로 "경기 기록" 범위로 좁혀져 있어, 링크를 아는 누구나 눌러도 모임을 지우거나 고칠 수 없다.
 */
export async function signInAsScorer(): Promise<Result> {
  const password = process.env.SCORER_PASSWORD;
  if (!password) {
    return { error: "기록원 바로 로그인이 아직 설정되지 않았습니다. 대표가 Vercel 환경변수 SCORER_PASSWORD 를 넣어야 합니다." };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: `${SCORER_ID}@${DOMAIN}`, password });
  if (error) {
    return {
      error: error.message.includes("Invalid login credentials")
        ? "기록원 계정 비밀번호가 서버 설정과 다릅니다. 대표가 Supabase 비밀번호와 Vercel 의 SCORER_PASSWORD 를 같게 맞춰야 합니다."
        : `기록원 로그인에 실패했습니다. (${error.message})`,
    };
  }
  return { ok: true };
}
