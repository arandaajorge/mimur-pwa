-- Reject NULL review decisions explicitly; otherwise SQL three-valued logic could fall through to the rejection branch.
create or replace function public.mimur_admin_review_musician(p_musician_id uuid,p_decision text,p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_m public.musicians%rowtype;
begin
  if not exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'::public.app_role) then
    raise exception 'Acceso exclusivo para administradores de MiMuR.';
  end if;
  if p_musician_id is null or p_decision is null or p_decision not in ('approved','needs_changes','rejected') then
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
revoke all on function public.mimur_admin_review_musician(uuid,text,text) from public,anon;
grant execute on function public.mimur_admin_review_musician(uuid,text,text) to authenticated;
