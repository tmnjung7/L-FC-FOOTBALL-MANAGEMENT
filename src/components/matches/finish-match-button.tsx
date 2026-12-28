"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Flag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDrawer } from "@/components/ui/confirm-drawer";
import { setMatchStatus } from "@/app/actions/matches";

type Props = { matchId: string; gameCount: number; className?: string; variant?: "default" | "outline" | "secondary" | "ghost" };

/**
 * "경기 종료" — 모임을 완료(done) 처리하고 보고서 탭으로 이동.
 * 바텀시트로 한 번 더 확인한다(경기 중 실수 방지). 되돌리기는 ⋯ 메뉴의 "예정으로 되돌리기".
 */
export function FinishMatchButton({ matchId, gameCount, className, variant = "outline" }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function finish() {
    startTransition(async () => {
      const r = await setMatchStatus(matchId, "done");
      if ("error" in r) toast.error(r.error);
      else {
        toast.success("경기를 종료했습니다. 보고서 탭에서 피드백을 입력해 보세요.");
        router.push(`/matches/${matchId}?tab=report`);
        router.refresh();
      }
    });
  }

  return (
    <ConfirmDrawer
      trigger={
        <Button size="lg" variant={variant} className={className ?? "h-14 text-base"} disabled={pending}>
          <Flag /> 경기 종료 (완료 처리)
        </Button>
      }
      title="오늘 경기를 모두 마쳤나요?"
      description={`${gameCount}쿼터 기록으로 모임을 '완료' 처리하고 통계·보고서에 반영합니다.\n아직 쿼터가 남았다면 돌아가기를 누르세요. (실수했다면 ⋯ 메뉴 → 예정으로 되돌리기)`}
      confirmLabel="경기 종료"
      pending={pending}
      onConfirm={finish}
    />
  );
}
