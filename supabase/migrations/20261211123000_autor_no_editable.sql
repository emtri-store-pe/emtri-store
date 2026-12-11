-- "Registrado por" no se puede cambiar después (aviso de la revisión).
create or replace function private.mantener_autor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.creado_por := old.creado_por;
    return new;
end;
$$;
revoke all on function private.mantener_autor() from public, anon, authenticated;

create trigger productos_autor_fijo before update of creado_por on public.productos for each row execute function private.mantener_autor();
create trigger compras_autor_fijo   before update of creado_por on public.compras   for each row execute function private.mantener_autor();
create trigger encargos_autor_fijo  before update of creado_por on public.encargos  for each row execute function private.mantener_autor();
create trigger ventas_autor_fijo    before update of creado_por on public.ventas    for each row execute function private.mantener_autor();
