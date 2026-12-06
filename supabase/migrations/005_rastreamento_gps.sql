-- ============ Migração 005 — localização em tempo real do entregador ============
-- Chico Aí — GPS/mapa durante a entrega (o cliente acompanha no mapa).
-- O motoboy envia a posição (geolocation do aparelho dele) periodicamente
-- durante a entrega; o cliente vê no mapa (OpenStreetMap + Leaflet,
-- gratuitos, sem chave de API) via Supabase Realtime, com um ícone de moto
-- que se move enquanto ele anda.
--
-- PRIVACIDADE (LGPD) — a posição é ao vivo SÓ durante a entrega ativa:
--  1. Só dá para registrar posição quando a entrega está 'aceita',
--     'retirado' ou 'a_caminho' (trigger trava fora disso).
--  2. Quando a entrega termina ('entregue' ou 'cancelado'), a posição é
--     APAGADA na hora (trigger) — não fica rastro depois da entrega.
--  3. Uma só linha por entrega (a posição ATUAL — não é histórico de
--     trajeto; não guardamos por onde o motoboy andou).
--  4. RLS: só quem está na entrega (cliente, comerciante, motoboy, admin)
--     vê a posição. Um motoboy não vê a de outro; um cliente não vê a de
--     uma entrega que não é dele.
-- O mapa em si (Leaflet + OpenStreetMap) é front-end — o back-end aqui é a
-- posição ao vivo (tabela + RLS + Realtime). A tela do mapa entra no
-- redesenho do app (após as diretrizes visuais do Manoel).
-- Rodar DEPOIS da 004. Idempotente. RLS em tudo. Custo zero (Free).

begin;

-- ============ 1. Posição ao vivo do entregador ============
create table if not exists public.courier_locations (
  id bigserial primary key,
  delivery_id text not null unique references public.deliveries (id) on delete cascade,
  courier_id text not null references public.couriers (id) on delete cascade,
  latitude numeric(10, 7) not null check (latitude >= -90 and latitude <= 90),
  longitude numeric(10, 7) not null check (longitude >= -180 and longitude <= 180),
  precisao_m numeric check (precisao_m is null or precisao_m >= 0),
  velocidade_kmh numeric check (velocidade_kmh is null or velocidade_kmh >= 0),
  atualizado_em timestamptz not null default now()
);

create index if not exists courier_locations_courier_idx on public.courier_locations (courier_id);

alter table public.courier_locations enable row level security;

-- GRANTs: só autenticado (a posição NUNCA é pública — anon não tem acesso).
grant select, insert, update, delete on public.courier_locations to authenticated;

-- Ler: o motoboy da entrega, o cliente do pedido, o comerciante, admin.
drop policy if exists "courier_locations_select_parties" on public.courier_locations;
create policy "courier_locations_select_parties"
  on public.courier_locations for select
  using (
    exists (select 1 from public.couriers c where c.id = courier_locations.courier_id and c.user_id = auth.uid())
    or exists (select 1 from public.deliveries d join public.orders o on o.id = d.order_id where d.id = courier_locations.delivery_id and o.customer_id = auth.uid())
    or exists (select 1 from public.deliveries d where d.id = courier_locations.delivery_id and public.is_business_owner(d.business_id))
    or public.is_admin()
  );

-- Escrever (criar/atualizar a posição): só o motoboy daquela entrega.
-- O trigger abaixo trava: só durante a entrega ativa e só o entregador
-- designado (não dá para registrar posição de entrega de outro).
drop policy if exists "courier_locations_write_own" on public.courier_locations;
create policy "courier_locations_write_own"
  on public.courier_locations for insert
  with check (
    exists (select 1 from public.couriers c where c.id = courier_locations.courier_id and c.user_id = auth.uid())
  );
drop policy if exists "courier_locations_update_own" on public.courier_locations;
create policy "courier_locations_update_own"
  on public.courier_locations for update
  using (
    exists (select 1 from public.couriers c where c.id = courier_locations.courier_id and c.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.couriers c where c.id = courier_locations.courier_id and c.user_id = auth.uid())
  );

-- Deletar: só admin (a limpeza ao fim da entrega é feita pelo trigger).
drop policy if exists "courier_locations_delete_admin" on public.courier_locations;
create policy "courier_locations_delete_admin"
  on public.courier_locations for delete
  using (public.is_admin());

-- Trigger: só registra posição durante a entrega ATIVA e só o entregador
-- designado (privacidade: nada de rastrear fora do horário da entrega).
create or replace function public.validate_courier_location()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_courier text;
begin
  select status, courier_id into v_status, v_courier
  from public.deliveries where id = new.delivery_id;
  if v_status is null then
    raise exception 'Entrega não encontrada.';
  end if;
  if v_status not in ('aceita', 'retirado', 'a_caminho') then
    raise exception 'A posição só pode ser enviada durante a entrega ativa.';
  end if;
  if v_courier is distinct from new.courier_id then
    raise exception 'Só o entregador designado pode enviar a posição desta entrega.';
  end if;
  new.atualizado_em := now();
  return new;
end;
$$;

drop trigger if exists courier_locations_validate on public.courier_locations;
create trigger courier_locations_validate
  before insert or update on public.courier_locations
  for each row execute function public.validate_courier_location();

-- Trigger: quando a entrega termina, a posição é APAGADA (não fica rastro).
create or replace function public.cleanup_courier_location()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('entregue', 'cancelado') then
    delete from public.courier_locations where delivery_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists deliveries_cleanup_location on public.deliveries;
create trigger deliveries_cleanup_location
  after update of status on public.deliveries
  for each row execute function public.cleanup_courier_location();

-- ============ 2. Realtime (a posição chega ao cliente ao vivo) ============
-- O app assina courier_locations (filtrado pela entrega) e move o ícone da
-- moto no mapa a cada atualização. REPLICA IDENTITY FULL para o RLS.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'courier_locations'
  ) then
    alter publication supabase_realtime add table public.courier_locations;
  end if;
  alter table public.courier_locations replica identity full;
end $$;

commit;

-- ============ ROLLBACK (documentado) ============
-- Transacional: falha no meio desfaz o arquivo inteiro.
-- Depois de aplicada, o rollback é restaurar o banco do backup do Supabase
-- ou DROP TABLE public.courier_locations CASCADE + DROP FUNCTION
-- validate_courier_location / cleanup_courier_location.
