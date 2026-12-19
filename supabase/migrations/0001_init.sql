-- R1 Diário — esquema inicial (Supabase / PostgreSQL)
-- Catálogo (instituições, bancas, provas, questões) é público para leitura e só administradores escrevem.
-- Dados de estudo são privados: cada usuário só enxerga as próprias linhas (RLS).

create extension if not exists pgcrypto;

-- ============================================================================
-- Perfis e papel de administrador
-- ============================================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'user' check (role in ('user', 'admin')),
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Usuários não podem se promover a administrador
create or replace function public.protect_role() returns trigger
language plpgsql as $$
begin
  -- Vale para requisições de usuários finais (papéis anon/authenticated); o SQL editor e o
  -- service role (current_user = postgres/service_role) podem promover administradores.
  if new.role is distinct from old.role and current_user in ('anon', 'authenticated') and not public.is_admin() then
    raise exception 'Somente administradores alteram papéis';
  end if;
  return new;
end;
$$;
create trigger profiles_protect_role before update on public.profiles
  for each row execute function public.protect_role();

-- ============================================================================
-- Catálogo
-- ============================================================================
create table public.institutions (
  id text primary key,
  name text not null,
  short_name text not null,
  kind text not null check (kind in ('instituicao', 'processo_unificado', 'exame_nacional')),
  uf text,
  region text not null default 'Não informada',
  note text,
  updated_at timestamptz not null default now()
);

create table public.boards (
  id text primary key,
  name text not null,
  full_name text,
  updated_at timestamptz not null default now()
);

create table public.exams (
  id uuid primary key default gen_random_uuid(),
  institution_id text not null references public.institutions (id),
  board_id text references public.boards (id),
  process_name text not null,
  year int not null check (year between 1950 and 2100),
  exam_type text,
  source_type text not null check (source_type in ('oficial_publica', 'arquivo_usuario', 'material_autorizado')),
  source_url text,
  source_note text,
  answer_key_status text not null default 'ausente' check (answer_key_status in ('definitivo', 'preliminar', 'ausente')),
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index exams_institution_year on public.exams (institution_id, year);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams (id) on delete restrict,
  institution_id text not null references public.institutions (id),
  year int not null,
  number int,
  stem text not null,
  options jsonb not null check (jsonb_typeof(options) = 'array'),
  correct text check (correct in ('A', 'B', 'C', 'D', 'E')),
  annulled boolean not null default false,
  area text check (area in ('clinica', 'cirurgia', 'go', 'pediatria', 'preventiva')),
  topic text,
  subtopic text,
  difficulty text check (difficulty in ('facil', 'media', 'dificil')),
  origin text not null check (origin in ('oficial', 'adaptada', 'nao_confirmada')),
  reference text not null,
  image_ids text[] not null default '{}',
  commentary jsonb,
  content_hash text not null,
  status text not null default 'rascunho' check (status in ('rascunho', 'publicada')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Identificação única do conteúdo: impede cadastrar a mesma questão duas vezes
  constraint questions_content_hash_key unique (content_hash),
  -- Questão publicada precisa de gabarito (ou estar anulada) e de grande área
  constraint questions_publish_requirements check (
    status = 'rascunho' or ((correct is not null or annulled) and area is not null)
  )
);
create index questions_filter on public.questions (status, institution_id, year, area);
create index questions_updated on public.questions (updated_at);

-- "Oficial" só para provas de fonte pública ou material autorizado
create or replace function public.check_official_origin() returns trigger
language plpgsql as $$
declare st text;
begin
  if new.origin = 'oficial' then
    select source_type into st from public.exams where id = new.exam_id;
    if st not in ('oficial_publica', 'material_autorizado') then
      raise exception 'Questão marcada como oficial exige prova de fonte oficial pública ou material autorizado';
    end if;
  end if;
  -- Mantém instituição/ano coerentes com a prova
  select institution_id, year into new.institution_id, new.year from public.exams where id = new.exam_id;
  return new;
end;
$$;
create trigger questions_check_origin before insert or update on public.questions
  for each row execute function public.check_official_origin();

create table public.question_images (
  id text primary key,
  question_id uuid references public.questions (id) on delete cascade,
  storage_path text,
  url text,
  mime text not null default 'image/png',
  caption text,
  width int,
  height int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index question_images_question on public.question_images (question_id);

-- ============================================================================
-- Dados de estudo (por usuário)
-- ============================================================================
create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.simulados (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,
  status text not null,
  date_key date not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index simulados_user_updated on public.simulados (user_id, updated_at);

create table public.attempts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  simulado_id uuid not null,
  question_id text not null,
  chosen text,
  correct boolean,
  time_ms int not null default 0,
  answered_at timestamptz not null,
  date_key date not null,
  area text,
  topic text,
  institution_id text,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index attempts_user_updated on public.attempts (user_id, updated_at);

create table public.review_states (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question_id text not null,
  status text not null,
  due_date date not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, question_id)
);

create table public.question_marks (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question_id text not null,
  favorite boolean not null default false,
  to_review boolean not null default false,
  flag jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, question_id)
);

-- Sinalizações de problema chegam aos administradores
create table public.question_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  reason text not null,
  note text,
  status text not null default 'aberto' check (status in ('aberto', 'resolvido', 'descartado')),
  created_at timestamptz not null default now()
);

-- ============================================================================
-- IA: cache de explicações e controle de uso
-- ============================================================================
create table public.question_explanations (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  content_hash text not null,
  prompt_version text not null,
  model text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (question_id, content_hash, prompt_version)
);

create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  question_id uuid,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cached boolean not null default false,
  created_at timestamptz not null default now()
);
create index ai_usage_user_day on public.ai_usage (user_id, created_at);
create index ai_usage_day on public.ai_usage (created_at);

-- ============================================================================
-- updated_at automático
-- ============================================================================
-- Sempre o relógio do servidor: é o cursor da sincronização incremental (pull por updated_at)
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['institutions','boards','exams','questions','question_images','user_settings','simulados','attempts','review_states','question_marks'] loop
    execute format('create trigger %I_touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

-- ============================================================================
-- Row Level Security
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.institutions enable row level security;
alter table public.boards enable row level security;
alter table public.exams enable row level security;
alter table public.questions enable row level security;
alter table public.question_images enable row level security;
alter table public.user_settings enable row level security;
alter table public.simulados enable row level security;
alter table public.attempts enable row level security;
alter table public.review_states enable row level security;
alter table public.question_marks enable row level security;
alter table public.question_reports enable row level security;
alter table public.question_explanations enable row level security;
alter table public.ai_usage enable row level security;

-- Perfis
create policy "perfil próprio: ler" on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "perfil próprio: atualizar" on public.profiles for update using (id = auth.uid() or public.is_admin());

-- Catálogo: instituições e bancas têm leitura pública; provas, questões e imagens só para usuários
-- autenticados (o material pode ter direitos autorais e não deve ficar aberto à chave anônima).
-- Escrita só de administradores.
create policy "catálogo: ler instituições" on public.institutions for select using (true);
create policy "catálogo: admin escreve instituições" on public.institutions for all using (public.is_admin()) with check (public.is_admin());
create policy "catálogo: ler bancas" on public.boards for select using (true);
create policy "catálogo: admin escreve bancas" on public.boards for all using (public.is_admin()) with check (public.is_admin());
create policy "catálogo: ler provas" on public.exams for select to authenticated using (true);
create policy "catálogo: admin escreve provas" on public.exams for all using (public.is_admin()) with check (public.is_admin());
create policy "catálogo: ler questões publicadas" on public.questions for select to authenticated using (status = 'publicada' or public.is_admin());
create policy "catálogo: admin escreve questões" on public.questions for all using (public.is_admin()) with check (public.is_admin());
create policy "catálogo: ler imagens de questões publicadas" on public.question_images for select to authenticated using (
  public.is_admin() or exists (select 1 from public.questions q where q.id = question_id and q.status = 'publicada')
);
create policy "catálogo: admin escreve imagens" on public.question_images for all using (public.is_admin()) with check (public.is_admin());

-- Dados de estudo: somente o dono
create policy "dono: configurações" on public.user_settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dono: simulados" on public.simulados for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dono: tentativas" on public.attempts for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dono: revisões" on public.review_states for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dono: marcações" on public.question_marks for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "relatos: criar o próprio" on public.question_reports for insert with check (user_id = auth.uid());
create policy "relatos: ler o próprio ou admin" on public.question_reports for select using (user_id = auth.uid() or public.is_admin());
create policy "relatos: admin atualiza" on public.question_reports for update using (public.is_admin());

-- IA: leitura do cache por usuários autenticados; escrita só pelo servidor (service role ignora RLS)
create policy "explicações: ler" on public.question_explanations for select to authenticated using (
  exists (select 1 from public.questions q where q.id = question_id and q.status = 'publicada')
);
create policy "uso de IA: ler o próprio" on public.ai_usage for select using (user_id = auth.uid() or public.is_admin());

-- ============================================================================
-- Storage: imagens das questões (bucket privado; leitura autenticada, escrita de admin)
-- ============================================================================
insert into storage.buckets (id, name, public) values ('question-images', 'question-images', false)
  on conflict (id) do nothing;
create policy "imagens: ler autenticado" on storage.objects for select to authenticated using (bucket_id = 'question-images');
create policy "imagens: admin envia" on storage.objects for insert to authenticated with check (bucket_id = 'question-images' and public.is_admin());
create policy "imagens: admin altera" on storage.objects for update to authenticated using (bucket_id = 'question-images' and public.is_admin());
create policy "imagens: admin remove" on storage.objects for delete to authenticated using (bucket_id = 'question-images' and public.is_admin());

-- Catálogo inicial: instituições e bancas (sem vínculo fixo entre elas)
insert into public.institutions (id, name, short_name, kind, uf, region, note) values
  ('enare', 'ENARE — Exame Nacional de Residência (EBSERH)', 'ENARE', 'processo_unificado', null, 'Nacional', null),
  ('enamed', 'ENAMED — Exame Nacional de Avaliação da Formação Médica (INEP)', 'ENAMED', 'exame_nacional', null, 'Nacional', null),
  ('usp-sp', 'USP — Faculdade de Medicina / HC-FMUSP (São Paulo)', 'USP-SP', 'instituicao', 'SP', 'Sudeste', null),
  ('unifesp', 'UNIFESP — Universidade Federal de São Paulo', 'UNIFESP', 'instituicao', 'SP', 'Sudeste', null),
  ('iamspe', 'IAMSPE — Hospital do Servidor Público Estadual', 'IAMSPE', 'instituicao', 'SP', 'Sudeste', null),
  ('santa-casa-sp', 'Santa Casa de São Paulo', 'Santa Casa SP', 'instituicao', 'SP', 'Sudeste', null),
  ('einstein', 'Hospital Israelita Albert Einstein', 'Einstein', 'instituicao', 'SP', 'Sudeste', null),
  ('sirio', 'Hospital Sírio-Libanês', 'Sírio-Libanês', 'instituicao', 'SP', 'Sudeste', null),
  ('sus-sp', 'SUS-SP — Processo seletivo unificado do estado de São Paulo', 'SUS-SP', 'processo_unificado', 'SP', 'Sudeste', null),
  ('unicamp', 'UNICAMP — Universidade Estadual de Campinas', 'UNICAMP', 'instituicao', 'SP', 'Sudeste', null),
  ('unesp', 'UNESP — Universidade Estadual Paulista', 'UNESP', 'instituicao', 'SP', 'Sudeste', null),
  ('psu-mg', 'PSU-MG — Processo seletivo unificado de Minas Gerais', 'PSU-MG', 'processo_unificado', 'MG', 'Sudeste', null),
  ('ufmg', 'UFMG — Universidade Federal de Minas Gerais', 'UFMG', 'instituicao', 'MG', 'Sudeste', null),
  ('ufrj', 'UFRJ — Universidade Federal do Rio de Janeiro', 'UFRJ', 'instituicao', 'RJ', 'Sudeste', null),
  ('uerj', 'UERJ — Universidade do Estado do Rio de Janeiro', 'UERJ', 'instituicao', 'RJ', 'Sudeste', null),
  ('ufc', 'UFC — Universidade Federal do Ceará', 'UFC', 'instituicao', 'CE', 'Nordeste', null),
  ('icc', 'ICC', 'ICC', 'instituicao', null, 'Não informada', 'Sigla mantida como informada; complete nome e UF.'),
  ('safe', 'SAFE', 'SAFE', 'instituicao', null, 'Não informada', 'Sigla mantida como informada; complete nome e UF.')
on conflict (id) do nothing;

insert into public.boards (id, name, full_name) values
  ('fuvest', 'FUVEST', null), ('vunesp', 'VUNESP', 'Fundação para o Vestibular da UNESP'), ('fgv', 'FGV', 'Fundação Getulio Vargas'),
  ('cebraspe', 'Cebraspe', null), ('ibfc', 'IBFC', null), ('aocp', 'Instituto AOCP', null), ('inep', 'INEP', null),
  ('fcc', 'FCC', 'Fundação Carlos Chagas'), ('avancasp', 'Instituto Avança SP', null), ('cepuerj', 'CEPUERJ', null),
  ('iades', 'IADES', null), ('consulplan', 'Consulplan', null), ('propria', 'Comissão própria da instituição', null)
on conflict (id) do nothing;
