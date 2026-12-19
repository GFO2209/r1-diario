-- Testes de RLS e restrições. Rode após stubs.sql + migrations/0001_init.sql.
\set ON_ERROR_STOP on
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema auth to authenticated;

insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'admin@x'), ('00000000-0000-0000-0000-00000000000b', 'user@x');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;

create or replace function pg_temp.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'OK (bloqueado): % → %', label, sqlerrm; return; end;
  raise exception 'FALHOU: % deveria ter sido bloqueado', label;
end $$;

-- 1) Admin cria prova de arquivo do usuário e tenta publicar questão como "oficial"
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.exams (id, institution_id, process_name, year, source_type) values ('11111111-1111-1111-1111-111111111111', 'enare', 'ENARE 2024', 2024, 'arquivo_usuario');
select pg_temp.expect_error($q$insert into public.questions (exam_id, institution_id, year, stem, options, correct, area, origin, reference, content_hash, status)
  values ('11111111-1111-1111-1111-111111111111','enare',2024,'x','[]','A','clinica','oficial','r','h0','publicada')$q$, 'oficial com fonte não oficial');
insert into public.questions (id, exam_id, institution_id, year, stem, options, correct, area, origin, reference, content_hash, status)
  values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','enare',1999,'x','[]','A','clinica','nao_confirmada','r','h1','publicada');
select pg_temp.expect_error($q$insert into public.questions (exam_id, institution_id, year, stem, options, correct, area, origin, reference, content_hash, status)
  values ('11111111-1111-1111-1111-111111111111','enare',2024,'y','[]','B','clinica','nao_confirmada','r','h1','publicada')$q$, 'duplicata (content_hash)');
select pg_temp.expect_error($q$insert into public.questions (exam_id, institution_id, year, stem, options, area, origin, reference, content_hash, status)
  values ('11111111-1111-1111-1111-111111111111','enare',2024,'z','[]','clinica','nao_confirmada','r','h2','publicada')$q$, 'publicar sem gabarito');
insert into public.questions (exam_id, institution_id, year, stem, options, origin, reference, content_hash, status)
  values ('11111111-1111-1111-1111-111111111111','enare',2024,'rascunho','[]','nao_confirmada','r','h3','rascunho');
-- O gatilho alinha instituição/ano com a prova
do $$ begin if (select year from public.questions where id = '22222222-2222-2222-2222-222222222222') <> 2024 then raise exception 'FALHOU: ano não alinhado'; end if; end $$;
reset role;

-- 2) Usuário comum
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($q$insert into public.institutions (id, name, short_name, kind) values ('x','x','x','instituicao')$q$, 'usuário escrevendo catálogo');
select pg_temp.expect_error($q$update public.profiles set role = 'admin' where id = auth.uid()$q$, 'auto-promoção a admin');
do $$ begin if (select count(*) from public.questions) <> 1 then raise exception 'FALHOU: usuário deveria ver só a questão publicada'; end if; end $$;
insert into public.simulados (id, kind, status, date_key, data) values ('33333333-3333-3333-3333-333333333333', 'diario', 'finalizado', '2026-12-19', '{}');
insert into public.attempts (id, simulado_id, question_id, chosen, correct, answered_at, date_key) values ('s:demo-x', '33333333-3333-3333-3333-333333333333', 'demo-x', 'A', true, now(), '2026-12-19');
select pg_temp.expect_error($q$insert into public.simulados (id, user_id, kind, status, date_key, data) values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'diario', 'x', '2026-12-19', '{}')$q$, 'gravar simulado em nome de outro usuário');
select pg_temp.expect_error($q$insert into public.question_explanations (question_id, content_hash, prompt_version, model, payload) values ('22222222-2222-2222-2222-222222222222','h1','v','m','{}')$q$, 'cliente gravando cache de IA');
reset role;

-- 3) Admin não enxerga dados de estudo de outro usuário
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin if (select count(*) from public.simulados) <> 0 or (select count(*) from public.attempts) <> 0 then raise exception 'FALHOU: dados de outro usuário visíveis'; end if; end $$;
reset role;

-- 4) Chave anônima (sem login) não lê provas, questões nem imagens; lê instituições
grant select on all tables in schema public to anon;
select set_config('request.jwt.claim.sub', '', false); -- sem usuário logado
set role anon;
do $$ begin
  if (select count(*) from public.questions) <> 0 or (select count(*) from public.exams) <> 0 or (select count(*) from public.question_images) <> 0
    then raise exception 'FALHOU: anônimo lendo questões'; end if;
  if (select count(*) from public.institutions) = 0 then raise exception 'FALHOU: anônimo deveria ler instituições'; end if;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin if (select count(*) from public.questions) = 0 then raise exception 'FALHOU: usuário logado deveria ler questões publicadas'; end if; end $$;
reset role;

-- 5) updated_at definido pelo servidor
do $$ begin if (select updated_at from public.simulados limit 1) < now() - interval '1 minute' then raise exception 'FALHOU: updated_at'; end if; end $$;
select 'TODOS OS TESTES DE RLS PASSARAM' as resultado;
