-- Secure profile role escalation and introduce an explicit administrator review workflow.
alter table public.musicians
  add column if not exists review_status text not null default 'pending',
  add column if not exists review_note text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null;

alter table public.musicians drop constraint if exists musicians_review_status_check;
alter table public.musicians add constraint musicians_review_status_check
  check (review_status in ('pending','approved','needs_changes','rejected'));

-- Preserve existing valid approvals. Invalid legacy rows are left untouched so
-- legacy NOT VALID video constraints do not prevent this migration.
update public.musicians
set review_status='approved', reviewed_at=coalesce(reviewed_at,created_at)
where approved is true and video_url is not null and btrim(video_url)<>''
  and review_status='pending';

create or replace function mimur_private.protect_profile_role_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := (select auth.uid());
begin
  if new.role is distinct from old.role and new.role='admin'::public.app_role
     and v_actor is not null
     and not exists (select 1 from public.profiles p where p.id=v_actor and p.role='admin'::public.app_role) then
    raise exception 'Solo un administrador de MiMuR puede asignar el rol de administrador.';
  end if;
  return new;
end; $$;
revoke all on function mimur_private.protect_profile_role_changes() from public,anon,authenticated;
drop trigger if exists protect_profile_role_changes on public.profiles;
create trigger protect_profile_role_changes before update of role on public.profiles
for each row execute function mimur_private.protect_profile_role_changes();

create or replace function mimur_private.guard_musician_review_state()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := (select auth.uid()); v_profile_changed boolean := false;
begin
  if tg_op='INSERT' then
    new.approved:=false; new.review_status:='pending'; new.review_note:=null; new.reviewed_at:=null; new.reviewed_by:=null;
    return new;
  end if;
  if v_actor is not null and v_actor=old.user_id then
    v_profile_changed :=
      row(new.artist_name,new.genres,new.zone,new.service_radius_km,new.video_url,new.video_urls,
          new.bio,new.experience,new.instruments,new.repertoire,new.members,new.equipment,new.services,
          new.photo_urls,new.event_price_mxn,new.hourly_price_mxn,new.pricing_notes,new.latitude,new.longitude,
          new.offers_substitutions,new.substitute_fee_mxn,new.substitute_travel_fee_mxn)
      is distinct from
      row(old.artist_name,old.genres,old.zone,old.service_radius_km,old.video_url,old.video_urls,
          old.bio,old.experience,old.instruments,old.repertoire,old.members,old.equipment,old.services,
          old.photo_urls,old.event_price_mxn,old.hourly_price_mxn,old.pricing_notes,old.latitude,old.longitude,
          old.offers_substitutions,old.substitute_fee_mxn,old.substitute_travel_fee_mxn);
    new.approved:=old.approved; new.review_status:=old.review_status; new.review_note:=old.review_note;
    new.reviewed_at:=old.reviewed_at; new.reviewed_by:=old.reviewed_by;
    if v_profile_changed then
      new.approved:=false; new.review_status:='pending'; new.review_note:=null; new.reviewed_at:=null; new.reviewed_by:=null;
    end if;
  end if;
  return new;
end; $$;
revoke all on function mimur_private.guard_musician_review_state() from public,anon,authenticated;
drop trigger if exists guard_musician_review_state on public.musicians;
create trigger guard_musician_review_state before insert or update on public.musicians
for each row execute function mimur_private.guard_musician_review_state();

create or replace function public.mimur_admin_list_musician_reviews()
returns table(
  id uuid,artist_name text,genres text[],instruments text[],zone text,service_radius_km integer,
  video_url text,video_urls text[],photo_urls text[],bio text,experience text,repertoire text[],members text[],
  equipment text,services text[],event_price_mxn integer,hourly_price_mxn integer,offers_substitutions boolean,
  substitute_fee_mxn integer,substitute_travel_fee_mxn integer,approved boolean,review_status text,review_note text,created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'::public.app_role) then
    raise exception 'Acceso exclusivo para administradores de MiMuR.';
  end if;
  return query
  select m.id,m.artist_name,m.genres,m.instruments,m.zone,m.service_radius_km,m.video_url,m.video_urls,
    m.photo_urls,m.bio,m.experience,m.repertoire,m.members,m.equipment,m.services,m.event_price_mxn,m.hourly_price_mxn,
    m.offers_substitutions,m.substitute_fee_mxn,m.substitute_travel_fee_mxn,m.approved,m.review_status,m.review_note,m.created_at
  from public.musicians m
  order by case m.review_status when 'pending' then 0 when 'needs_changes' then 1 when 'rejected' then 2 else 3 end,m.created_at asc;
end; $$;

create or replace function public.mimur_admin_review_musician(p_musician_id uuid,p_decision text,p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_m public.musicians%rowtype;
begin
  if not exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'::public.app_role) then
    raise exception 'Acceso exclusivo para administradores de MiMuR.';
  end if;
  if p_musician_id is null or p_decision not in ('approved','needs_changes','rejected') then
    raise exception 'La decisión de revisión no es válida.';
  end if;
  if p_decision in ('needs_changes','rejected') and nullif(btrim(coalesce(p_note,'')),'') is null then
    raise exception 'Escribe el motivo para solicitar cambios o rechazar el perfil.';
  end if;
  select * into v_m from public.musicians where id=p_musician_id for update;
  if not found then raise exception 'No se encontró el perfil musical.'; end if;
  if p_decision='approved' then
    if nullif(btrim(v_m.artist_name),'') is null or coalesce(cardinality(v_m.genres),0)=0
      or nullif(btrim(v_m.zone),'') is null or v_m.latitude is null or v_m.longitude is null
      or nullif(btrim(v_m.video_url),'') is null then
      raise exception 'El perfil no cumple los requisitos mínimos: nombre artístico, género, zona, ubicación base y video principal.';
    end if;
    update public.musicians set approved=true,review_status='approved',review_note=null,
      reviewed_at=clock_timestamp(),reviewed_by=(select auth.uid()) where id=p_musician_id;
  elsif p_decision='needs_changes' then
    update public.musicians set approved=false,review_status='needs_changes',review_note=btrim(p_note),
      reviewed_at=clock_timestamp(),reviewed_by=(select auth.uid()) where id=p_musician_id;
  else
    update public.musicians set approved=false,review_status='rejected',review_note=btrim(p_note),
      reviewed_at=clock_timestamp(),reviewed_by=(select auth.uid()) where id=p_musician_id;
  end if;
end; $$;

revoke all on function public.mimur_admin_list_musician_reviews() from public,anon;
revoke all on function public.mimur_admin_review_musician(uuid,text,text) from public,anon;
grant execute on function public.mimur_admin_list_musician_reviews() to authenticated;
grant execute on function public.mimur_admin_review_musician(uuid,text,text) to authenticated;
