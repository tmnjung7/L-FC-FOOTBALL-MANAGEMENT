"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDrawer } from "@/components/ui/confirm-drawer";
import { createGame } from "@/app/actions/games";

type Props = {
  matchId: string;
  hasPrevious: boolean;
  size?: "sm" | "lg";
  label?: string;
  /** 다음 쿼터 번호 (확인 창 문구용) */
  nextNumber?: number;
  variant?: "default" | "outline" | "secondary";
};

/**
 * "+ 쿼터". 직전 쿼터가 있으면 바로 만들지 않고 한 번 더 묻는다(경기 중 실수 방지).
 * 만들 때는 직전 쿼터에서 쉬었던 선수를 먼저 넣어 편성 초안을 잡는다(서버 createGame).
 */
export function NewGameButton({ matchId, hasPrevious, size = "sm", label, nextNumber, variant = "default" }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function create() {
    startTransition(async () => {
      const r = await createGame(matchId, { copyPrevious: hasPrevious });
      if ("error" in r) toast.error(r.error);
      else {
        toast.success(hasPrevious ? "쉬었던 선수를 먼저 넣어 편성 초안을 만들었습니다. 편성에서 바꿀 수 있습니다." : "첫 쿼터를 만들었습니다");
        router.push(`/matches/${matchId}/games/${r.id}`);
      }
    });
  }

  const button = (
    <Button size={size} variant={variant} className={size === "lg" ? "h-14 text-base" : undefined} disabled={pending} onClick={hasPrevious ? undefined : create}>
      <Plus /> {pending ? "만드는 중…" : (label ?? (hasPrevious ? "다음 쿼터" : "쿼터 추가"))}
    </Button>
  );
  if (!hasPrevious) return button;

  const q = nextNumber ? `Q${nextNumber}` : "다음 쿼터";
  return (
    <ConfirmDrawer
      trigger={button}
      title={`${q}를 시작할까요?`}
      description={"지금 쿼터가 끝났을 때만 누르세요. 아직 진행 중이면 돌아가기를 누르면 됩니다.\n직전 쿼터에서 쉰 선수를 먼저 넣어 편성 초안을 만듭니다."}
      confirmLabel={`${q} 시작`}
      pending={pending}
      onConfirm={create}
    />
  );
}
