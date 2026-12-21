# R1 Diário: questões e simulados para residência médica (PWA)

**App publicado:** https://gfo2209.github.io/r1-diario/

Treinador diário pessoal: monta simulados personalizados com questões de provas anteriores das instituições escolhidas, corrige, explica os erros e acompanha a evolução. Interface em português, tema claro/escuro, instalável no iPhone, Android e desktop, e funciona offline.

> **Sobre o banco de questões.** O app **não vem com questões oficiais**. Ele traz ferramentas para importar provas a partir de PDFs e arquivos que você tem o direito de usar (provas públicas das bancas, material autorizado). O pacote de **22 questões de demonstração** é autoral, marcado como "Demonstração (não oficial)" em todas as telas, e só entra nos simulados se você ativar a opção.

## Como rodar

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # gera dist/ (com service worker)
npm run preview      # serve dist/ em http://localhost:4173
```

Sem configurar nada, o app funciona 100% no aparelho (IndexedDB): configuração, simulados, correção, desempenho, revisão e importação. Conta, sincronização entre aparelhos e explicações por IA dependem do Supabase (abaixo).

### Testes

| Comando | O que cobre |
|---|---|
| `npm test` | 52 testes (Vitest): seleção do simulado (cotas por área, prioridade de instituições, inéditas, erradas, dificuldade, quase-duplicatas, nunca vazio), estatísticas, revisão espaçada, parser de PDF e gabarito, deduplicação, regras da IA (gabarito oficial, referências), motor de sincronização |
| `npm run e2e` | 18 testes Playwright (iPhone 14 + desktop): onboarding → simulado → correção → desempenho; autosave após recarregar; banco vazio; tema; importação de PDF real com imagem; JSON da linha de comando + duplicatas; prova preparada por IA (instruções, JSON colado, explicação exibida, gabarito preservado, reimportação que completa explicações); uso offline com service worker. Com `E2E_BASE=/r1-diario/ npm run e2e` o mesmo conjunto roda com o app num subcaminho, como no GitHub Pages |
| `supabase/tests/rls_test.sql` | Políticas de segurança no Postgres (ver "Banco de dados") |

## Estrutura

```
src/
  domain/      regras puras: tipos, catálogo (instituições ≠ bancas), seleção do simulado, cotas, estatísticas, revisão espaçada
  data/        IndexedDB (Dexie), repositório, pacote de demonstração
  importer/    extração de PDF (pdf.js), parser de questões e gabarito, CSV/JSON, duplicatas, rascunhos
  sync/        Supabase: autenticação, fila de sincronização (outbox), mapeamento de tabelas
  ai/          chamada à Edge Function de explicação (nunca à API da IA direto)
  pages/       telas (Início, Simulados, Questões, Desempenho, Perfil, painel admin)
  ui/          componentes, gráficos acessíveis (com "Ver tabela"), widgets de configuração
  pwa/         registro do service worker, aviso de atualização, lembretes
supabase/
  migrations/0001_init.sql            tabelas, RLS, gatilhos, bucket de imagens
  functions/explain-question/         Edge Function de explicação por IA (Deno)
  functions/_shared/                  núcleo da explicação (prompt, validação, cache) — testado no Vitest
scripts/import-pdf.ts                 conversor PDF → JSON pela linha de comando
e2e/                                  testes Playwright
docs/telas/                           capturas de tela (iPhone e desktop)
```

## Funcionalidades

- **Configuração inicial e Perfil**
  - Instituições e processos seletivos agrupados por região. Instituição, banca organizadora e processo seletivo são entidades separadas.
  - Questões por dia: 10/15/20/30/40/50 ou valor personalizado.
  - Áreas, com distribuição automática equilibrada ou em percentuais que somam 100%.
  - Período das provas e dificuldade.
  - Repetição de erradas, revisão espaçada (pode ser desligada), cronômetro, lembrete diário e tema.
- **Simulado do dia**, gerado automaticamente:
  - prioriza as instituições escolhidas e respeita as cotas por área;
  - prioriza questões inéditas e evita as resolvidas recentemente;
  - inclui erradas e revisões vencidas (com teto configurável) e distribui a dificuldade;
  - descarta quase-duplicatas e nunca repete uma questão no mesmo simulado.
  - Se faltar questão, diz exatamente o que falta (instituição, área, período). Nunca gera simulado vazio.
- **Resolução:**
  - numeração "04/20", imagens e tabelas, alternativas A–E;
  - favoritar, revisar depois, sinalizar problema;
  - grade de navegação para voltar e trocar respostas; cronômetro opcional;
  - certo/errado não é revelado durante o simulado;
  - autosave a cada resposta, a cada 10 s e ao sair do app;
  - finalizar pede confirmação.
- **Resultado:** acertos, erros, em branco, %, tempo, desempenho por área e por instituição, revisão questão a questão, "Revisar meus erros" e "Refazer erradas".
- **Desempenho:**
  - totais, % geral, médias de 7 e 30 dias, tempo médio;
  - gráfico de 30 dias, volume, áreas e instituições;
  - assuntos com mais erros e "Meus pontos fracos" (Wilson, com mínimo de respostas).
- **Revisão:**
  - cadernos de erradas, favoritas, revisar depois, sinalizadas e dominadas, com filtros por área, assunto, instituição e data;
  - simulado só de erradas.
  - Uma questão só sai do caderno de erros depois de **3 acertos seguidos** nas revisões espaçadas.
- **Banco de questões (Perfil → Banco de questões):**
  - importação de PDF (prova + gabarito);
  - JSON/CSV;
  - cadastro e edição manual;
  - catálogo de provas, instituições e bancas;
  - detecção de duplicatas (exatas e parecidas);
  - revisão manual obrigatória antes de publicar;
  - **apagar questões** (Questões → Banco de questões → **Selecionar**): as marcadas, todas as da lista filtrada (ex.: uma prova inteira) ou o banco inteiro (pede para digitar APAGAR). As respostas já dadas continuam no Desempenho; favoritas, sinalizações e caderno de erros dessas questões saem junto. Para administradores, a exclusão vale também no servidor e chega aos outros aparelhos na sincronização seguinte.

### Origem das questões

Cada questão mostra instituição, processo, banca, ano, área, assunto, dificuldade e a referência original. Regras aplicadas no app **e** no banco de dados:

- "Questão oficial" exige prova com fonte **oficial pública** ou **material autorizado** e confirmação do administrador. O Postgres recusa o contrário (gatilho `check_official_origin`).
- Sem essa confirmação, a questão é publicada como **"Origem não confirmada"**.
- "Questão adaptada" é sinalizada como tal.
- Questões de demonstração nunca aparecem como oficiais.

## Importar provas

### Pelo app (recomendado)

Perfil → Banco de questões → **Importar prova em PDF**:

1. Escolha instituição, banca, processo, ano, tipo de fonte (e link), e se o gabarito é definitivo ou preliminar.
2. Envie o caderno em PDF e o gabarito, em PDF ou colado como texto ("01 - A", "1) B", "01 A 02 C 03 ANULADA" ou tabela).
3. O app extrai enunciado, alternativas e figuras (recorte automático das imagens embutidas; recorte manual a partir da página, se precisar), cruza o gabarito e sugere área e assunto.
4. Revise cada questão. As que têm pendência (sem gabarito, sem área, menos de 2 alternativas) ficam como rascunho e não entram em simulados.

Funciona com PDFs que têm texto selecionável. **PDF escaneado precisa de OCR antes** (por exemplo, `ocrmypdf entrada.pdf saida.pdf`).

### Pela linha de comando (lotes)

```bash
npm run import:pdf -- prova.pdf --gabarito gabarito.pdf \
  --instituicao enare --banca fgv --processo "ENARE 2024 — Acesso direto" --ano 2024 \
  --fonte oficial_publica --url https://... --saida enare-2024.json
```

Usa o mesmo extrator do app e gera um JSON para **Importar arquivo**, onde a revisão manual continua obrigatória. Imagens não são recortadas pela linha de comando; o script lista as questões com figura para você recortar no painel. `npm run import:pdf -- --help` mostra todas as opções.

### Formatos JSON e CSV

Os modelos podem ser baixados em **Importar arquivo**. JSON:

```json
{
  "formato": "residencia-questoes", "versao": 1,
  "prova": { "instituicao": "enare", "banca": "fgv", "processo": "ENARE 2024", "ano": 2024,
             "fonte": { "tipo": "oficial_publica", "url": "https://..." }, "gabarito": "definitivo" },
  "questoes": [{ "numero": 1, "enunciado": "...", "alternativas": { "A": "...", "B": "..." },
                 "gabarito": "A", "area": "clinica", "assunto": "Cardiologia", "dificuldade": "media",
                 "origem": "oficial", "imagens": ["data:image/png;base64,..."], "comentario": "..." }]
}
```

- `gabarito` aceita `"A"`…`"E"`, `"ANULADA"` ou `null`.
- Áreas válidas: `clinica`, `cirurgia`, `go`, `pediatria`, `preventiva`.
- CSV, separado por `;` ou `,`: `numero;enunciado;a;b;c;d;e;gabarito;area;assunto;dificuldade`. Os dados da prova vão no formulário.

### Provas preparadas por IA, já com explicações

Para não depender da IA do servidor (que cobra por explicação), dá para pedir a uma IA de chat (Claude, ChatGPT…) que transforme o PDF da prova num arquivo pronto, com gabarito e explicação de cada questão:

1. Em **Perfil → Importar e gerenciar provas → Importar JSON ou CSV**, toque em **Copiar instruções para a IA**. As instruções trazem as regras, o modelo do arquivo e os identificadores de instituições e bancas cadastrados no app.
2. Cole no chat e anexe o PDF da prova e o do **gabarito oficial**.
3. Cole a resposta no campo **"…ou cole aqui o JSON devolvido pela IA"**, ou envie o arquivo `.json`. Texto antes e depois do JSON e cercas de código são ignorados. Prova longa vem em partes de até 10 questões; cada parte entra na mesma prova.
4. Revise e publique como em qualquer importação.

Cada questão pode trazer `"tem_figura": true` e um bloco `explicacao`:

```json
"explicacao": {
  "resposta_considerada": "C",
  "tema": "...", "raciocinio_clinico": "...", "por_que_correta": "...",
  "alternativas": { "A": "por que está errada e o erro conceitual", "B": "...", "C": "Correta: ...", "D": "...", "E": "..." },
  "pontos_chave": ["..."], "divergencia_gabarito": null, "ambiguidade": null,
  "referencias": ["Nome da diretriz (entidade, ano)"], "confianca": "alta"
}
```

No topo do arquivo, `autor_explicacoes` diz quem escreveu as explicações, e `parte` (ex.: `"1 de 6"`) identifica a parte. O app confere o que a IA devolveu:

- **O gabarito oficial manda.** Explicação cuja `resposta_considerada` difere do gabarito é descartada, com aviso na revisão. O mesmo vale para questão sem gabarito, ou anulada com explicação que elege uma alternativa. Trocar o gabarito na revisão invalida a explicação, e uma explicação que não bate com o gabarito atual nunca é exibida.
- **Origem:** o arquivo não marca questão como oficial sozinho; isso só acontece quando você confirma a fonte na revisão.
- **Figuras:** questão com `tem_figura` fica como rascunho até você anexar a imagem (por exemplo, um print do PDF).
- **Exibição:** a explicação aparece marcada como **"IA externa · não verificada"**, com o autor e as referências como "não verificadas". Questões com explicação importada não chamam a IA do servidor automaticamente; o botão para gerar outra continua disponível se a chave estiver configurada.
- **Questões que já existem:** reimportar a mesma prova com explicações adiciona a explicação às questões idênticas que ainda não tinham nenhuma, sem duplicá-las.

### Direitos autorais

O app não faz *scraping* de sites. Importe apenas provas que você tem direito de usar: muitas bancas publicam cadernos e gabaritos, mas cada material tem suas próprias condições. No Supabase, provas, questões e imagens só são lidas por usuários autenticados, nunca pela chave anônima.

## Supabase: conta, sincronização e IA

### 1. Projeto e banco

```bash
supabase link --project-ref SEU_PROJETO
supabase db push                       # aplica supabase/migrations/0001_init.sql
```

A migração cria:

- tabelas de catálogo e de dados do usuário;
- RLS em todas as tabelas: cada usuário vê só os próprios dados, e só administradores escrevem no catálogo;
- os gatilhos de origem oficial, de `updated_at` pelo servidor e o que impede autopromoção a admin;
- o bucket privado `question-images`.

Para tornar um usuário administrador, rode no SQL Editor do Supabase (como `postgres`):

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'seu-email@exemplo.com');
```

Para testar as políticas num Postgres local:

```bash
createdb r1rls
psql -d r1rls -f supabase/tests/stubs.sql -f supabase/migrations/0001_init.sql -f supabase/tests/rls_test.sql
```

### 2. Frontend

Copie `.env.example` para `.env.local` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (a chave *publishable* `sb_publishable_…` ou a antiga *anon*; as duas são públicas por natureza e protegidas pelas políticas RLS). **Nunca** use a chave `service_role`/*secret* no frontend. Depois disso aparecem login (e-mail/senha com no mínimo 8 caracteres, ou link mágico) e sincronização:

- local-first, com fila de envio;
- sincroniza ao entrar, ao voltar a conexão, ao reabrir o app e a cada 5 min;
- em conflito, vale a alteração mais recente.

Só administradores enviam questões ao servidor. Sinalizações de problema viram registros em `question_reports`.

Num aparelho novo, toque em **"Já tenho conta: entrar"** na tela de boas-vindas: as preferências, o histórico e o banco de questões vêm da conta, sem repetir a configuração.

No Supabase → Authentication → URL Configuration, cadastre o endereço do app em *Site URL* e em *Redirect URLs* (por exemplo `https://SEU_USUARIO.github.io/r1-diario/**`), senão os links de confirmação e de login por e-mail apontam para o lugar errado.

**E-mails de login no plano gratuito:** o serviço de e-mail embutido do Supabase só envia para endereços dos membros da organização do projeto, com limite baixo por hora e textos em inglês. Para outras pessoas usarem o app, configure um SMTP próprio em Authentication → Emails (aí também dá para traduzir os modelos).

### 3. Explicações por IA (Edge Function)

A chave da IA **fica só no servidor**. O app chama a função `explain-question` com o token do usuário logado. A função:

- lê a questão e o gabarito do banco (o cliente não envia o conteúdo, então não dá para forjar o gabarito);
- chama a API da Anthropic e valida a resposta num esquema estruturado;
- guarda o resultado em cache por questão, versão do conteúdo e versão do prompt;
- aplica limite diário por usuário e global.

```bash
supabase secrets set ANTHROPIC_API_KEY=...            # obrigatório
supabase secrets set AI_MODEL=claude-opus-5-5         # opcional (padrão)
supabase secrets set AI_EFFORT=high                   # opcional: low | medium | high | xhigh | max
supabase secrets set AI_WEB_SEARCH=true               # opcional: busca na web para conferir diretrizes atuais
supabase secrets set AI_MAX_SEARCHES=4                # opcional
supabase secrets set AI_DAILY_LIMIT_PER_USER=30 AI_GLOBAL_DAILY_LIMIT=500
supabase secrets set ALLOWED_ORIGIN=https://seu-dominio.app
supabase functions deploy explain-question
```

Regras da explicação, no prompt e validadas no código (`supabase/functions/_shared/explain-core.ts`):

- **O gabarito oficial nunca é trocado** por uma resposta presumida.
- Se a recomendação atual diverge do gabarito, ou se a questão é ambígua, isso aparece como aviso, com o motivo.
- Explica o raciocínio clínico, por que a correta é correta, por que **cada** alternativa errada está errada e o erro conceitual por trás da resposta do usuário.
- **Referências:** a IA é instruída a não inventar. Com busca na web, só as URLs efetivamente consultadas aparecem como "verificadas"; as demais são marcadas "não verificada".
- Questão sem gabarito cadastrado não recebe explicação. Em questão anulada, a IA explica o tema e discute os possíveis motivos da anulação, sem eleger uma alternativa correta.

**Fallback em recusas:** a função envia `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`). Se o modelo principal recusar a pergunta por um classificador de segurança, a API refaz a pergunta automaticamente em outro modelo, conforme a categoria da recusa. Para desligar, remova `betas`/`fallbacks` em `supabase/functions/_shared/claude.ts`.

Se a sua versão local do Deno recusar pacotes muito recentes ao rodar `deno check`, use `deno check --minimum-dependency-age=0 supabase/functions/explain-question/index.ts`.

## Publicação (GitHub Pages)

O workflow `.github/workflows/pages.yml` roda os testes, gera o build e publica a cada push na `main`:

1. Em *Settings → Pages*, escolha **GitHub Actions** como fonte.
2. O workflow já traz o endereço e a chave publishable do projeto Supabase deste app. Para usar outro projeto, crie em *Settings → Secrets and variables → Actions → Variables* as variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`, que têm prioridade. São variáveis, não segredos, porque vão para o JavaScript público de qualquer forma.
   - Repositório privado só publica no Pages com GitHub Pro, Team ou Enterprise; no plano gratuito, o repositório precisa ser público. O site publicado é sempre público.
3. O build usa `VITE_BASE=/<nome-do-repositório>/`, copia `index.html` para `404.html` (para os links diretos funcionarem) e o app fica em `https://<usuário>.github.io/<repositório>/`.
4. No Supabase, ajuste *Site URL*/*Redirect URLs* para esse endereço e o segredo `ALLOWED_ORIGIN` da função para `https://<usuário>.github.io`.

Para outro host estático (Netlify, Vercel, Cloudflare Pages), basta `npm run build` com `VITE_BASE` apontando para o caminho onde o app ficará (padrão `/`) e redirecionar rotas desconhecidas para `index.html`.

## PWA

- **Instalação:**
  - iPhone: Safari → Compartilhar → "Adicionar à Tela de Início";
  - Android/desktop: "Instalar app" no navegador.
- **Offline:**
  - o app e as questões já baixadas funcionam sem internet; respostas ficam no aparelho e sincronizam depois;
  - imagens servidas pelo Storage entram em cache.
- **Atualização:** quando sai versão nova, aparece um aviso para atualizar. O app nunca recarrega sozinho no meio de um simulado.
- **Lembrete diário:**
  - notificação local enquanto o app está aberto ou em segundo plano no navegador;
  - no iPhone, notificações só funcionam com o app **instalado** na Tela de Início (iOS 16.4+);
  - como alternativa confiável, o Perfil gera um evento recorrente (`.ics`) para o calendário do aparelho.

## Limitações conhecidas

- **Sem questões oficiais incluídas.** Os sites das bancas consultados bloquearam acesso automatizado, e redistribuir provas depende dos termos de cada banca. O caminho é importar os PDFs pelo painel.
- **Sincronização testada contra um Supabase real**, com dois navegadores na mesma conta: importação como admin, imagem no Storage, simulado, sinalização e login num segundo aparelho, que recebeu histórico, banco e imagem. Conflitos usam "a alteração mais recente vence", sem mesclar campos.
- **Explicações por IA não testadas de ponta a ponta.** O núcleo (prompt, validação, cache, regras de gabarito) tem testes automatizados e a função publicada responde (exige login; sem `ANTHROPIC_API_KEY` devolve "não configurada"). A chamada real ao modelo depende da sua chave.
- **Push com o app fechado não está implementado.** Exige um servidor de envio (Web Push/VAPID); a arquitetura permite adicionar depois. Hoje há o lembrete local e o `.ics`.
- **Siglas ICC e SAFE** estão no catálogo só como sigla, sem nome completo nem UF, para não inventar. Complete em Perfil → Banco de questões → Catálogo.
- **PDF escaneado** precisa de OCR antes. Provas com layout incomum podem exigir mais ajustes na revisão.
