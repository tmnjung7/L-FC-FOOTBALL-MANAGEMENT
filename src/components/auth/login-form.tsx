"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import { signInAsScorer } from "@/app/actions/auth";
import { cn } from "@/lib/utils";

/** Supabase 계정은 이메일이 필요하므로, 아이디(lfc1)만 입력하면 고정 도메인을 붙인다 */
const LOGIN_DOMAIN = process.env.NEXT_PUBLIC_LOGIN_EMAIL_DOMAIN ?? "lfc.team";
function toEmail(id: string) {
  const v = id.trim().toLowerCase();
  return v.includes("@") ? v : `${v}@${LOGIN_DOMAIN}`;
}

/** 아이디를 타이핑하지 않고 버튼으로 고른다. 마지막 선택은 이 폰에 기억 */
const ACCOUNTS = [
  { id: "lfc1", label: "대표 1", desc: "전체 관리" },
  { id: "lfc2", label: "대표 2", desc: "전체 관리" },
  { id: "lfc3", label: "기록원", desc: "비밀번호 없음" },
] as const;
const LAST_KEY = "fm:last-login-id";

/**
 * 대표 계정 로그인 (계정 버튼 + 비밀번호). 로그인 상태는 브라우저에 유지된다.
 * 일반 팀원은 로그인 없이 조회·참석 응답·평점 입력이 가능하다.
 */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [loginId, setLoginId] = useState<string>("lfc1");
  const [custom, setCustom] = useState(false);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const last = localStorage.getItem(LAST_KEY);
    if (last) {
      setLoginId(last);
      if (!ACCOUNTS.some((a) => a.id === last)) setCustom(true);
    }
  }, []);

  const isScorer = !custom && loginId === "lfc3";

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    if (isScorer) {
      const r = await signInAsScorer();
      if ("error" in r) { setLoading(false); setMessage(r.error); return; }
      localStorage.setItem(LAST_KEY, "lfc3");
      router.replace(next);
      router.refresh();
      return;
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: toEmail(loginId),
      password,
    });

    if (error) {
      setLoading(false);
      const m = error.message;
      setMessage(
        m.includes("Invalid login credentials")
          ? "비밀번호가 맞지 않습니다."
          : m.includes("Email not confirmed")
            ? "계정이 아직 확인되지 않았습니다. Supabase 에서 사용자를 만들 때 'Auto Confirm User' 를 체크하거나, Users 목록에서 confirm 해 주세요."
            : /Load failed|Failed to fetch|NetworkError|fetch/i.test(m)
              ? "Supabase 서버에 연결하지 못했습니다. 아래 '연결 진단'을 확인해 주세요."
              : `로그인에 실패했습니다. (${m})`,
      );
      return;
    }
    localStorage.setItem(LAST_KEY, loginId.trim().toLowerCase());
    router.replace(next);
    router.refresh();
  }

  const selected = ACCOUNTS.find((a) => a.id === loginId);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label>누구로 들어갈까요?</Label>
        {custom ? (
          <Input
            id="loginId"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            required
            placeholder="아이디"
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            disabled={loading}
          />
        ) : (
          <div role="radiogroup" className="grid grid-cols-3 gap-2">
            {ACCOUNTS.map((a) => {
              const active = loginId === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={loading}
                  onClick={() => setLoginId(a.id)}
                  className={cn(
                    "flex h-14 flex-col items-center justify-center rounded-md border text-sm transition-colors duration-150",
                    active ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-accent",
                  )}
                >
                  <span className="font-bold">{a.label}</span>
                  <span className={cn("text-xs", active ? "text-background/70" : "text-muted-foreground")}>{a.desc}</span>
                </button>
              );
            })}
          </div>
        )}
        <button
          type="button"
          className="text-muted-foreground self-end text-xs underline-offset-4 hover:underline"
          onClick={() => { setCustom((v) => !v); if (custom) setLoginId("lfc1"); }}
        >
          {custom ? "버튼으로 고르기" : "다른 아이디로 로그인"}
        </button>
      </div>

      {isScorer ? (
        <p className="text-muted-foreground bg-muted rounded-md px-3 py-2 text-sm">
          기록원은 비밀번호 없이 들어갑니다. 점수판·득점·출석·편성·쿼터만 기록할 수 있고, 모임 등록·수정·삭제는 대표만 합니다.
        </p>
      ) : (
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">{selected ? `${selected.label} 비밀번호` : "비밀번호"}</Label>
        <div className="relative">
          <Input
            id="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            required
            placeholder="비밀번호"
            className="pr-12"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            aria-invalid={!!message}
          />
          <button
            type="button"
            aria-label={show ? "비밀번호 숨기기" : "비밀번호 보기"}
            aria-pressed={show}
            onClick={() => setShow((v) => !v)}
            className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-0 flex w-11 items-center justify-center"
          >
            {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
          </button>
        </div>
      </div>
      )}

      {message && <p className="text-destructive text-sm">{message}</p>}
      <Button type="submit" size="lg" disabled={loading || !loginId.trim() || (!isScorer && !password)}>
        <LogIn />
        {loading ? "로그인 중…" : isScorer ? "기록원으로 들어가기" : selected ? `${selected.label} 로그인` : "로그인"}
      </Button>
      <p className="text-muted-foreground text-center text-xs">
        한 번 로그인하면 이 폰에서는 계속 유지됩니다. 대표가 아니면 뒤로 가서 그대로 쓰시면 됩니다.
      </p>
    </form>
  );
}
