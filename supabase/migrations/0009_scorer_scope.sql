-- 0009: 기록원(scorer) 권한 축소 + 스키마 버전 함수
-- 배경: 기록원 계정(lfc3)은 비밀번호 없이 "기록원" 버튼 한 번으로 들어가게 바꾼다.
--       링크를 아는 누구나 기록원이 될 수 있으므로, 기록원은 "경기 기록"만 하고
--       모임 자체(등록·날짜/장소 수정·유형 전환·취소·삭제)는 대표(admin)만 할 수 있게 좁힌다.
-- 기록원이 matches 에서 할 수 있는 유일한 변경: status 를 'done'(경기 종료) 으로 바꾸기.
-- games / game_players / events / attendance 는 기존대로 기록원도 전부 가능.

-- 1) matches 정책: admin 전체, scorer 는 update 만 (내용은 아래 트리거가 검사)
drop policy if exists "matches_scorer_write" on public.matches;
drop policy if exists "matches_admin_write"  on public.matches;
drop policy if exists "matches_scorer_finish" on public.matches;

create policy "matches_admin_write"   on public.matches for all    to authenticated using (public.is_admin())  with check (public.is_admin());
create policy "matches_scorer_finish" on public.matches for update to authenticated using (public.is_scorer()) with check (public.is_scorer());

-- 2) 트리거: admin 이 아닌 앱 사용자(authenticated)는 status → 'done' 외의 변경을 할 수 없다.
--    security definer 함수(fn_auto_complete_matches 등)나 SQL Editor 는 current_user 가 authenticated 가 아니므로 통과.
create or replace function public.fn_matches_scorer_guard()
returns trigger
language plpgsql
as $$
begin
  if current_user <> 'authenticated' or public.is_admin() then
    return new;
  end if;
  if (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception '기록원은 모임 정보(날짜·장소·상대팀 등)를 바꿀 수 없습니다. 대표 계정으로 로그인하세요.' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and new.status <> 'done' then
    raise exception '기록원은 경기 종료(완료 처리)만 할 수 있습니다. 모임 취소는 대표만 가능합니다.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_matches_scorer_guard on public.matches;
create trigger trg_matches_scorer_guard
  before update on public.matches
  for each row execute function public.fn_matches_scorer_guard();

-- 3) 스키마 버전: 앱이 "적용 안 된 SQL" 을 점검할 때 사용. 마이그레이션을 추가하면 숫자를 올린다.
create or replace function public.fn_schema_version()
returns integer
language sql
stable
as $$ select 9 $$;

grant execute on function public.fn_schema_version() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
