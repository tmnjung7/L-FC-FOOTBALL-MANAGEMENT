/**
 * 스키마 검증 스크립트 (pnpm db:check)
 *
 * Supabase 에 올리기 전에, 내 컴퓨터 안에서 PostgreSQL(PGlite, 설치 불필요)을 띄워
 *   1) supabase/migrations/*.sql 을 순서대로 실행
 *   2) supabase/seed.sql 실행
 *   3) 집계 뷰 결과·정합성 규칙·RLS 권한을 확인
 * 한다. 실패하면 종료 코드 1.
 * Supabase 의 auth 스키마(auth.users, auth.uid(), auth.jwt())와 역할은 최소한으로 흉내낸다.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const migDir = join(root, "supabase", "migrations");
const migration = readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()
  .map((f) => readFileSync(join(migDir, f), "utf8")).join("\n");
const seed = readFileSync(join(root, "supabase", "seed.sql"), "utf8");
const db = new PGlite();
let failed = false;

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create role authenticated; create role service_role; create role anon; grant usage on schema auth to authenticated, anon, service_role; grant execute on all functions in schema auth to authenticated, anon, service_role;
`);

console.log("== migration");
await db.exec(migration);
console.log("migration OK");

console.log("== seed");
const res = await db.exec(seed);
console.log(res.at(-1).rows[0]);

const q = async (sql) => (await db.query(sql)).rows;

console.log("== v_player_season_stats");
console.table(await q(`select name, matches_played, quarters_played, rest_quarters, goals, assists, own_goals, avg_rating, attendance_rate, late_count, absent_count, wins, draws, losses from v_player_season_stats order by goals desc, assists desc`));

console.log("== 포지션별 출전");
console.table(await q(`select name, main_position, positions_played::text from v_player_season_stats order by name`));
console.log("== v_match_summary");
console.table(await q(`select match_date, format, status, attendee_count, late_count, game_count, total_goals, team_a_wins, draws, team_b_wins from v_match_summary order by match_date`));

console.log("== 기간 필터 (10월만)");
console.table(await q(`select name, matches_played, goals, assists from fn_player_season_stats('2026-10-01','2026-10-31') order by goals desc limit 5`));

console.log("== 정합성 검증");
const checks = await q(`
  select 'goals=events(scorer, not own)' as rule, count(*) filter (where ok) as ok, count(*) filter (where not ok) as bad from (
    select s.player_id, s.goals = (select count(*) from events e join games g on g.id=e.game_id join matches m on m.id=g.match_id where e.scorer_id=s.player_id and not e.is_own_goal and m.status='done') as ok
    from v_player_season_stats s) x
  union all
  select 'score = events per team', count(*) filter (where ok), count(*) filter (where not ok) from (
    select g.id, g.team_a_score = (select count(*) from events e where e.game_id=g.id and e.team='A') and g.team_b_score = (select count(*) from events e where e.game_id=g.id and e.team='B') as ok from games g) x
  union all
  select 'quarters_played sum = game_players rows', (case when (select sum(quarters_played) from v_player_season_stats) = (select count(*) from game_players) then 1 else 0 end)::bigint, (case when (select sum(quarters_played) from v_player_season_stats) = (select count(*) from game_players) then 0 else 1 end)::bigint
  union all
  select 'rest+played = attended quarters', count(*) filter (where ok), count(*) filter (where not ok) from (
    select s.player_id, s.rest_quarters + s.quarters_played = (select coalesce(sum((select count(*) from games g where g.match_id=a.match_id)),0) from attendance a join matches m on m.id=a.match_id where a.player_id=s.player_id and a.status in ('present','late') and m.status='done') as ok
    from v_player_season_stats s) x
`);
console.table(checks);
if (checks.some((c) => Number(c.bad) > 0)) { console.error("정합성 불일치 있음"); failed = true; }

console.log("== 0007 용병 컬럼:", (await q(`select count(*)::int as n from information_schema.columns where table_name='players' and column_name='is_guest'`))[0]);
// 0008: 지난 예정 모임 자동 완료 (쿼터 있음 → done + 출전자 출석 채움 / 기록 없음 → 그대로)
await db.exec(`insert into matches (match_date, status, opponent) values ('2020-01-05', 'scheduled', 'FC 과거'), ('2020-01-12', 'scheduled', 'FC 빈모임')`);
const pastId = (await q(`select id from matches where opponent='FC 과거'`))[0].id;
await db.exec(`insert into games (match_id, game_number) values ('${pastId}', 1)`);
const pastGame = (await q(`select id from games where match_id='${pastId}'`))[0].id;
const p1 = (await q(`select id from players where name='김민준'`))[0].id;
await db.exec(`insert into game_players (game_id, player_id, team) values ('${pastGame}', '${p1}', 'A')`);
await db.exec(`set role anon; select set_config('request.jwt.claims', '', false);`);
const autoN = (await q(`select public.fn_auto_complete_matches() as n`))[0].n;
await db.exec(`reset role;`);
const autoRows = await q(`select opponent, status from matches where opponent in ('FC 과거','FC 빈모임') order by opponent`);
const autoAtt = (await q(`select status from attendance where match_id='${pastId}' and player_id='${p1}'`))[0]?.status;
const autoOk = Number(autoN) === 1 && autoRows.find((r) => r.opponent === 'FC 과거').status === 'done' && autoRows.find((r) => r.opponent === 'FC 빈모임').status === 'scheduled' && autoAtt === 'present';
console.log("0008 auto complete:", autoN, autoRows, "attendance:", autoAtt, autoOk ? "✔" : "✘");
if (!autoOk) failed = true;
await db.exec(`delete from matches where opponent in ('FC 과거','FC 빈모임')`);
console.log("== RLS 동작 확인 (anon = 로그인 없는 팀원, authenticated+admin = 대표)");
await db.exec(`set role anon;`);
console.log("anon read players:", (await q(`select count(*)::int as n from players`))[0]);
console.log("anon read stats view:", (await q(`select count(*)::int as n from v_player_season_stats`))[0]);
try { await db.exec(`insert into players (name) values ('침입자')`); console.log("BAD: anon player insert allowed"); failed = true; }
catch (e) { console.log("anon player insert blocked ✔", e.message.split("\n")[0]); }
try { await db.exec(`insert into matches (match_date) values ('2026-12-25')`); console.log("BAD: anon match insert allowed"); failed = true; }
catch (e) { console.log("anon match insert blocked ✔", e.message.split("\n")[0]); }
await db.exec(`reset role; set role authenticated;`);
await db.exec(`select set_config('request.jwt.claims', '{"app_metadata":{"role":"admin"}}', false);`);
console.log("is_admin():", (await q(`select is_admin()`))[0]);
await db.exec(`insert into players (name) values ('테스트선수')`);
console.log("admin insert OK ✔");
// 0003: 계정 생성만으로 역할 자동 부여
await db.exec(`reset role;`);
await db.exec(`insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'lfc1@lfc.team');`);
const autoRole = (await q(`select raw_app_meta_data ->> 'role' as r from auth.users where email='lfc1@lfc.team'`))[0].r;
console.log("auto role for lfc1:", autoRole, autoRole === "admin" ? "✔" : "✘");
if (autoRole !== "admin") failed = true;
// scorer: 경기 기록은 가능, 선수 등록은 불가
await db.exec(`insert into auth.users (id, email) values ('33333333-3333-3333-3333-333333333333', 'lfc3@lfc.team');`);
console.log("set_user_role:", (await q(`select public.set_user_role('lfc3@lfc.team', 'scorer') as r`))[0].r);
console.log("app_metadata:", (await q(`select raw_app_meta_data::text as m from auth.users where email='lfc3@lfc.team'`))[0].m);
// 0009: 모임 자체는 admin 만 만든다
await db.exec(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","app_metadata":{"role":"admin"}}', false);`);
await db.exec(`insert into matches (match_date, status) values ('2026-12-25', 'scheduled')`);
await db.exec(`insert into matches (match_date, status, opponent) values ('2026-12-26', 'done', 'FC 테스트')`);
const ext = (await q(`select id from matches where opponent='FC 테스트'`))[0].id;
const sched = (await q(`select id from matches where match_date='2026-12-25'`))[0].id;
await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","app_metadata":{"role":"scorer"}}', false);`);
console.log("is_scorer():", (await q(`select is_scorer()`))[0], "is_admin():", (await q(`select is_admin()`))[0]);
// 0009: 기록원은 모임 등록·수정·취소·삭제 불가, 경기 종료(done) 만 가능
try { await db.exec(`insert into matches (match_date) values ('2026-12-27')`); console.log("BAD: scorer match insert allowed"); failed = true; }
catch (e) { console.log("scorer match insert blocked ✔", e.message.split("\n")[0]); }
try { await db.exec(`update matches set venue='몰래 바꾼 장소' where id='${sched}'`); console.log("BAD: scorer venue update allowed"); failed = true; }
catch (e) { console.log("scorer venue update blocked ✔", e.message.split("\n")[0]); }
try { await db.exec(`update matches set status='cancelled' where id='${sched}'`); console.log("BAD: scorer cancel allowed"); failed = true; }
catch (e) { console.log("scorer cancel blocked ✔", e.message.split("\n")[0]); }
await db.exec(`update matches set status='done' where id='${sched}'`);
const finished = (await q(`select status from matches where id='${sched}'`))[0].status;
console.log("scorer finish (done):", finished, finished === "done" ? "✔" : "✘"); if (finished !== "done") failed = true;
const beforeDel = (await q(`select count(*)::int as n from matches`))[0].n;
await db.exec(`delete from matches where id='${sched}'`);
const afterDel = (await q(`select count(*)::int as n from matches`))[0].n;
console.log("scorer delete ignored by RLS:", beforeDel === afterDel ? "✔" : "✘"); if (beforeDel !== afterDel) failed = true;
// 0005: 상대팀 경기 — 실점(득점자 없음) 허용, 자체전에서는 불가 (기록원이 games/events 는 기록 가능)
await db.exec(`insert into games (match_id, game_number) values ('${ext}', 1)`);
const extGame = (await q(`select id from games where match_id='${ext}'`))[0].id;
await db.exec(`insert into events (game_id, team, scorer_id) values ('${extGame}', 'B', null)`);
console.log("conceded goal without scorer OK ✔");
const internalGame = (await q(`select g.id from games g join matches m on m.id=g.match_id where m.opponent is null limit 1`))[0].id;
try { await db.exec(`insert into events (game_id, team, scorer_id) values ('${internalGame}', 'A', null)`); console.log("BAD: internal goal without scorer allowed"); failed = true; }
catch (e) { console.log("internal goal without scorer blocked ✔", e.message.split("\n")[0]); }
console.log("summary opponent:", (await q(`select opponent, team_a_goals, team_b_goals from v_match_summary where match_id='${ext}'`))[0]);
try { await db.exec(`insert into players (name) values ('기록원이만든선수')`); console.log("BAD: scorer player insert allowed"); failed = true; }
catch (e) { console.log("scorer player insert blocked ✔", e.message.split("\n")[0]); }
try { await q(`select public.set_user_role('lfc3@lfc.team', 'admin')`); console.log("BAD: set_user_role callable by app user"); failed = true; }
catch (e) { console.log("set_user_role blocked for app users ✔", e.message.split("\n")[0]); }
// 로그인 없는 팀원(anon)의 평점/참석응답 권한
await db.exec(`reset role;`);
const [me, other, target, match, sched2] = await Promise.all([
  q(`select id from players where name='김민준'`), q(`select id from players where name='이서준'`),
  q(`select id from players where name='박도윤'`), q(`select id from matches where status='done' order by match_date desc limit 1`),
  q(`select id from matches where status='scheduled' limit 1`)]);
await db.exec(`set role anon; select set_config('request.jwt.claims', '', false);`);
await db.exec(`delete from ratings where match_id='${match[0].id}' and rater_id='${me[0].id}' and player_id='${target[0].id}'`);
await db.exec(`insert into ratings (match_id, player_id, rater_id, score) values ('${match[0].id}','${target[0].id}','${me[0].id}', 8.5)`);
console.log("anon rating insert OK ✔");
try { await db.exec(`insert into ratings (match_id, player_id, rater_id, score) values ('${match[0].id}','${me[0].id}','${me[0].id}', 9)`); console.log("BAD: self-rating allowed"); failed = true; }
catch (e) { console.log("self-rating blocked ✔", e.message.split("\n")[0]); }
try { await db.exec(`insert into ratings (match_id, player_id, rater_id, score) values ('${match[0].id}','${other[0].id}','${me[0].id}', 7.3)`); console.log("BAD: 0.3 step allowed"); failed = true; }
catch (e) { console.log("non-0.5 step blocked ✔", e.message.split("\n")[0]); }
await db.exec(`insert into attendance (match_id, player_id, rsvp) values ('${sched2[0].id}','${me[0].id}','yes') on conflict (match_id, player_id) do update set rsvp = excluded.rsvp`);
console.log("anon RSVP(yes) on scheduled match OK ✔");
try { await db.exec(`insert into attendance (match_id, player_id, rsvp, status) values ('${sched2[0].id}','${other[0].id}','yes','present')`); console.log("BAD: anon set day status"); failed = true; }
catch (e) { console.log("anon day-status blocked ✔", e.message.split("\n")[0]); }
console.log("rsvp counts:", (await q(`select rsvp_yes_count, rsvp_no_count from v_match_summary where match_id='${sched2[0].id}'`))[0]);
console.log("no_show column:", (await q(`select sum(no_show_count)::int as n from v_player_season_stats`))[0]);
try { await db.exec(`insert into attendance (match_id, player_id, status) values ('${match[0].id}','${other[0].id}','present') on conflict (match_id, player_id) do update set status = excluded.status`); console.log("BAD: anon wrote attendance on done match"); failed = true; }
catch (e) { console.log("anon attendance on done match blocked ✔", e.message.split("\n")[0]); }

await db.exec(`reset role;`);
await db.close();
console.log(failed ? "\n❌ 검증 실패" : "\n✅ 스키마·시드·집계·RLS 검증 통과");
process.exit(failed ? 1 : 0);
