-- Align staff checks, direct Data API/Storage boundaries, and new applicant sessions with the ten-hour session window.
create or replace function public.check_staff_session_activity(p_user_id uuid, p_session_id uuid, p_action text default 'check')
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v public.staff_session_activity; v_now timestamptz := clock_timestamp();
begin
  if p_action not in ('check','start','touch') then return false; end if;
  if p_action = 'start' then
    insert into public.staff_session_activity (session_id,user_id) values (p_session_id,p_user_id) on conflict (session_id) do nothing;
  end if;
  select * into v from public.staff_session_activity where session_id=p_session_id and user_id=p_user_id for update;
  if not found or v.revoked_at is not null then return false; end if;
  if v.last_activity_at <= v_now - interval '10 hours' or v.started_at <= v_now - interval '10 hours' then
    update public.staff_session_activity set revoked_at=v_now where session_id=p_session_id and user_id=p_user_id;
    return false;
  end if;
  if p_action = 'touch' then
    update public.staff_session_activity set last_activity_at=v_now where session_id=p_session_id and user_id=p_user_id;
  end if;
  return true;
end;
$$;
revoke all on function public.check_staff_session_activity(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.check_staff_session_activity(uuid,uuid,text) to service_role;


alter table public.initial_application_sessions alter column expires_at set default (now() + interval '10 hours');

create or replace function brass_private.initial_application_access_allowed(p_tenant_id uuid default null, p_job_id uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select (not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) and (
    not exists (select 1 from public.users u where u.id=(select auth.uid()) and (u.role not in ('candidate','worker') or u.god_admin))
    or exists (select 1 from public.staff_session_activity a where a.user_id=(select auth.uid())
      and a.session_id=((select auth.jwt())->>'session_id')::uuid and a.revoked_at is null
      and a.last_activity_at>now()-interval '10 hours' and a.started_at>now()-interval '10 hours')
  )) or (coalesce((auth.jwt()->>'is_anonymous')::boolean,false) and exists (
    select 1 from public.initial_application_sessions s
    join auth.sessions a on a.id=s.session_id and a.user_id=s.user_id
    where s.user_id=(select auth.uid()) and s.session_id=((select auth.jwt())->>'session_id')::uuid
      and s.expires_at>now()
      and (p_tenant_id is null or s.tenant_id=p_tenant_id)
      and (p_job_id is null or exists (select 1 from public.job_requisitions j where j.id=p_job_id and j.tenant_id=s.tenant_id and j.public_job_token::text=s.job_token))
      and not exists (select 1 from public.worker w join public.worker_onboarding_progress p on p.worker_id=w.id and p.tenant_id=w.tenant_id
        where w.user_id=s.user_id and w.tenant_id=s.tenant_id and (p.submitted_at is not null or p.completed_at is not null))
      and not exists (select 1 from public.job_applications j where j.applicant_auth_user_id=s.user_id and j.tenant_id=s.tenant_id and j.submitted_at is not null)
  ));
$$;
revoke all on function brass_private.initial_application_access_allowed(uuid,uuid) from public,anon;
grant execute on function brass_private.initial_application_access_allowed(uuid,uuid) to authenticated;
