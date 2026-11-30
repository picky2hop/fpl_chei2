create table public.prediction_visibility (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  gameweek_id uuid not null references public.gameweeks (id) on delete cascade,
  hidden_fixture_id uuid not null references public.fixtures (id) on delete restrict,
  selected_kickoff_at timestamptz not null,
  selected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (season_id, gameweek_id)
);

create index prediction_visibility_gameweek_idx
  on public.prediction_visibility (gameweek_id);

create index prediction_visibility_fixture_idx
  on public.prediction_visibility (hidden_fixture_id);

alter table public.prediction_visibility enable row level security;
revoke all on table public.prediction_visibility from public, anon, authenticated;
grant select, insert, update on table public.prediction_visibility to service_role;

create or replace function public.ensure_prediction_visibility(p_season_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_current_gameweek_id uuid;
  v_current_gameweek_number smallint;
  v_current_gameweek_status text;
  v_target_gameweek_id uuid;
  v_target_gameweek_number smallint;
  v_candidate_fixture_id uuid;
  v_existing record;
  v_visibility record;
begin
  perform pg_advisory_xact_lock(hashtextextended('prediction-visibility:' || p_season_id::text, 0));

  select id, number, status
    into v_current_gameweek_id, v_current_gameweek_number, v_current_gameweek_status
    from public.gameweeks
   where season_id = p_season_id
     and is_current
   order by number
   limit 1;

  if v_current_gameweek_id is null then
    select id, number
      into v_target_gameweek_id, v_target_gameweek_number
      from public.gameweeks
     where season_id = p_season_id
       and status in ('open', 'upcoming', 'reopened')
     order by number
     limit 1;
  elsif v_current_gameweek_status = 'closed'
    and not exists (
      select 1
        from public.fixtures
       where gameweek_id = v_current_gameweek_id
         and status in ('scheduled', 'live')
    ) then
    select id, number
      into v_target_gameweek_id, v_target_gameweek_number
      from public.gameweeks
     where season_id = p_season_id
       and number > v_current_gameweek_number
       and status in ('open', 'upcoming', 'reopened')
     order by number
     limit 1;
  else
    v_target_gameweek_id := v_current_gameweek_id;
    v_target_gameweek_number := v_current_gameweek_number;
  end if;

  if v_target_gameweek_id is null then
    return jsonb_build_object('state', 'unavailable', 'reason', 'no_prediction_gameweek');
  end if;

  select pv.id, pv.gameweek_id, pv.hidden_fixture_id, pv.selected_kickoff_at, pv.selected_at, pv.updated_at,
         f.gameweek_id as selected_fixture_gameweek_id,
         f.status as selected_fixture_status,
         f.kickoff_at as selected_fixture_kickoff_at
    into v_existing
    from public.prediction_visibility pv
    left join public.fixtures f on f.id = pv.hidden_fixture_id
   where pv.season_id = p_season_id
     and pv.gameweek_id = v_target_gameweek_id
   for update of pv;

  select f.id
    into v_candidate_fixture_id
    from public.fixtures f
   where f.gameweek_id = v_target_gameweek_id
     and f.status <> 'postponed'
     and f.kickoff_at is not null
   order by f.kickoff_at desc, random()
   limit 1;

  if v_candidate_fixture_id is null then
    return jsonb_build_object(
      'state', 'unavailable',
      'reason', 'no_eligible_fixture',
      'gameweekId', v_target_gameweek_id,
      'gameweekNumber', v_target_gameweek_number
    );
  end if;

  if v_existing.id is null then
    insert into public.prediction_visibility (season_id, gameweek_id, hidden_fixture_id, selected_kickoff_at)
    select p_season_id, v_target_gameweek_id, f.id, f.kickoff_at
      from public.fixtures f
     where f.id = v_candidate_fixture_id
    returning id, gameweek_id, hidden_fixture_id, selected_kickoff_at, selected_at, updated_at into v_visibility;
  elsif v_existing.selected_fixture_gameweek_id is distinct from v_target_gameweek_id
    or (v_existing.selected_fixture_status = 'postponed'
      and coalesce(v_existing.selected_kickoff_at > now(), true))
    or (v_existing.selected_fixture_status <> 'finished'
      and v_existing.selected_kickoff_at is distinct from v_existing.selected_fixture_kickoff_at
      and coalesce(v_existing.selected_kickoff_at > now(), false)) then
    update public.prediction_visibility
       set hidden_fixture_id = v_candidate_fixture_id,
           selected_kickoff_at = (select f.kickoff_at from public.fixtures f where f.id = v_candidate_fixture_id),
           updated_at = now()
     where id = v_existing.id
    returning id, gameweek_id, hidden_fixture_id, selected_kickoff_at, selected_at, updated_at into v_visibility;
  else
    v_visibility := v_existing;
  end if;

  return jsonb_build_object(
    'state', 'selected',
    'id', v_visibility.id,
    'gameweekId', v_visibility.gameweek_id,
    'hiddenFixtureId', v_visibility.hidden_fixture_id,
    'selectedKickoffAt', v_visibility.selected_kickoff_at,
    'selectedAt', v_visibility.selected_at,
    'updatedAt', v_visibility.updated_at
  );
end;
$$;

create or replace function public.apply_fpl_sync_with_prediction_visibility(
  p_job_run_id uuid,
  p_synced_at timestamptz,
  p_teams jsonb,
  p_gameweeks jsonb,
  p_fixtures jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_season_id uuid;
  v_visibility jsonb;
begin
  v_result := public.apply_fpl_sync(
    p_job_run_id,
    p_synced_at,
    p_teams,
    p_gameweeks,
    p_fixtures
  );

  select id
    into v_season_id
    from public.seasons
   where status = 'active'
   order by id
   limit 1;

  if v_season_id is null then
    raise exception using errcode = 'P0002', message = 'active season is unavailable';
  end if;

  v_visibility := public.ensure_prediction_visibility(v_season_id);
  return v_result || jsonb_build_object('predictionVisibility', v_visibility);
end;
$$;

revoke all on function public.ensure_prediction_visibility(uuid) from public, anon, authenticated, service_role;
revoke all on function public.apply_fpl_sync_with_prediction_visibility(uuid, timestamptz, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ensure_prediction_visibility(uuid) to service_role;
grant execute on function public.apply_fpl_sync_with_prediction_visibility(uuid, timestamptz, jsonb, jsonb, jsonb) to service_role;
