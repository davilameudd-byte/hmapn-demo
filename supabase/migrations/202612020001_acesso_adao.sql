create schema if not exists adao;

create table adao.acessos (
  email text primary key check (email = lower(trim(email)) and email <> ''),
  perfil text not null check (perfil in ('gestor', 'colaborador'))
);

alter table adao.acessos enable row level security;
revoke all on schema adao from public, anon, authenticated;
revoke all on adao.acessos from public, anon, authenticated;
grant usage on schema adao to service_role;
grant select on adao.acessos to service_role;

create function public.adao_perfil(email_verificado text)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select perfil from adao.acessos where email = lower(trim(email_verificado));
$$;

revoke execute on function public.adao_perfil(text) from public, anon, authenticated;
grant execute on function public.adao_perfil(text) to service_role;
