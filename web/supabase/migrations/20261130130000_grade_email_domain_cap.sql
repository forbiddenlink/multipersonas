-- SEC-101: the per-recipient cap keys on a canonical mailbox, and "+tag" aliases are folded
-- only on providers known to treat them as aliases. On any other domain victim+a@corp.com and
-- victim+b@corp.com are separate buckets, so one inbox could receive unbounded grade emails.
-- Adds an optional extra cap key (the app passes the "+tag"-stripped mailbox), consumed in the same transaction as the other two. The new
-- parameters default to null (cap skipped), so the currently deployed app keeps working until
-- it starts passing them. Body is otherwise identical to 20261016090000.
drop function if exists public.request_grade_email(uuid, text, text, int, text, int, int);

create or replace function public.request_grade_email(
  p_token uuid,
  p_email text,
  p_ip_key text,
  p_ip_max int,
  p_to_key text,
  p_to_max int,
  p_window_seconds int,
  p_domain_key text default null,
  p_domain_max int default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_created timestamptz;
  v_rows int;
begin
  if p_email is null or char_length(p_email) > 254 or position('@' in p_email) < 2 then
    raise exception 'invalid email';
  end if;

  perform public.prune_grade_email_requests();

  select created_at into v_created from public.grader_scans where token = p_token;
  if not found then
    return 'not_found';
  end if;
  if v_created < now() - interval '1 day' then
    return 'expired';
  end if;
  if exists (select 1 from public.grade_email_requests where token = p_token) then
    return 'exists';
  end if;

  if not public.consume_rate_limit(p_ip_key, p_ip_max, p_window_seconds) then
    return 'rate_limited';
  end if;
  if not public.consume_rate_limit(p_to_key, p_to_max, p_window_seconds) then
    return 'rate_limited';
  end if;
  if p_domain_key is not null and p_domain_max is not null
     and not public.consume_rate_limit(p_domain_key, p_domain_max, p_window_seconds) then
    return 'rate_limited';
  end if;

  insert into public.grade_email_requests (token, email)
    values (p_token, p_email)
    on conflict (token) do nothing;
  get diagnostics v_rows = row_count;
  return case when v_rows = 1 then 'saved' else 'exists' end;
end;
$$;

-- The status the result page shows: the job's status when there is one, else the scan's.
-- (web/src/lib/grade.ts gradeStatusFromJob.) The worker writes grader_scans before audit_jobs,

revoke all on function public.request_grade_email(uuid, text, text, int, text, int, int, text, int) from public, anon, authenticated;
grant execute on function public.request_grade_email(uuid, text, text, int, text, int, int, text, int) to service_role;
