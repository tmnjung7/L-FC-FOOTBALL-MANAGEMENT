import type { PositionType, TeamSide } from "@/types/database";

export type LineupRow = { player_id: string; team: TeamSide; position: PositionType | null };

/**
 * 다음 쿼터 편성 초안: 직전 쿼터에서 쉰 선수를 먼저 넣고, 그다음 출전 쿼터가 적은 순.
 * - 상대팀 경기: 우리 N명(A). 자체전: 2N명을 A/B 로 나눔(남는 선수는 원래 팀 유지, 새로 들어온 선수는 인원 적은 팀부터)
 * - 참석자가 N(또는 2N) 이하면 전원 출전이므로 직전 편성을 그대로 복사
 * - 남는 선수는 포지션을 유지하고, 새로 들어온 선수는 포지션 없음(편성 화면에서 지정)
 */
export function rotateLineup(
  attendees: string[],
  prev: LineupRow[],
  quarters: Map<string, number>,
  perTeam: number,
  external: boolean,
): LineupRow[] {
  const need = external ? perTeam : perTeam * 2;
  if (attendees.length <= need) return prev.length > 0 ? prev : attendees.map((id) => ({ player_id: id, team: "A" as TeamSide, position: null }));
  const prevById = new Map(prev.map((r) => [r.player_id, r]));
  const ranked = [...attendees].sort((a, b) => {
    const restedA = prevById.has(a) ? 1 : 0; // 쉬었던 사람(0)이 앞으로
    const restedB = prevById.has(b) ? 1 : 0;
    if (restedA !== restedB) return restedA - restedB;
    return (quarters.get(a) ?? 0) - (quarters.get(b) ?? 0);
  });
  const chosen = ranked.slice(0, need);
  if (external) return chosen.map((id) => ({ player_id: id, team: "A" as TeamSide, position: prevById.get(id)?.position ?? null }));
  const rows: LineupRow[] = [];
  const count: Record<TeamSide, number> = { A: 0, B: 0 };
  for (const id of chosen) {
    const kept = prevById.get(id);
    if (kept && count[kept.team] < perTeam) { rows.push(kept); count[kept.team] += 1; }
  }
  for (const id of chosen) {
    if (rows.some((r) => r.player_id === id)) continue;
    const team: TeamSide = count.A <= count.B ? "A" : "B";
    rows.push({ player_id: id, team, position: null });
    count[team] += 1;
  }
  return rows;
}
