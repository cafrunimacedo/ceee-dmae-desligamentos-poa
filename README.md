# Desligamentos em Porto Alegre

App público e gratuito que mostra, num só lugar, os desligamentos de água (DMAE) e de luz (CEEE Equatorial) em Porto Alegre, e avisa no celular quando um deles atinge um lugar seu.

- Site: https://ceee-dmae-desligamentos-poa.vercel.app
- Privacidade: https://ceee-dmae-desligamentos-poa.vercel.app/privacidade.html
- App não oficial, feito por Kaue. Não é da CEEE Equatorial nem do DMAE.

## O que o app faz

- **Lista por dia:** Agora (em execução), Hoje, Amanhã e os dias seguintes. Filtro Tudo / Água / Luz e busca por bairro ou rua (sem acento, com abreviações como "Av." e "Dra."). Busca, filtro e tela ficam na URL (`?q=...&f=agua&v=mapa`).
- **Detalhe:** bairros afetados, local do serviço, endereços (luz), previsão vencida ("Previsão era 9h01. Ainda consta em execução.") e link para a fonte oficial.
- **Mapa da água:** os 94 bairros oficiais pintados pela urgência (vermelho agora, laranja hoje ou amanhã, azul mais adiante; tracejado = parte do bairro). Tocar num bairro mostra os desligamentos dele. Só água: a CEEE não informa bairro.
- **Seus lugares** (com login Google): até 10 lugares (apelido, rua, número, bairro), com a situação da luz e da água de cada um.
- **Avisos no celular** (Web Push): desligamento novo num lugar seu, lembrete na noite anterior e "saiu da lista". Silêncio das 22h às 7h, menos o urgente. No iPhone, só com o app na Tela de Início.
- **Situação das fontes** no topo, sempre com o motivo real quando algo falha.
- **Perfil:** foto no canto de cima (a do Google com login; um boneco vazio sem login). O painel tem Entrar ou Sair, os avisos deste aparelho, Privacidade e "Apagar minha conta".
- **Privacidade:** página própria e botão "Apagar minha conta" no perfil.

## Fontes

| Fonte | Como o app usa | Situação (16/12/2026) |
|---|---|---|
| DMAE (água) | Lê `prefeitura.poa.br/external-tools/dmae.php` (um cartão por parada). | Em dia. Algumas emergências vêm com início "-" (só a previsão de fim). |
| CEEE, Agência Virtual (luz) | Lê o POST JSON público do app OutSystems (`DataActionObterDesligamentos`, RS / "Porto alegre"). | Abre, mas parada no tempo: nada depois de 03/12. O campo Bairro traz códigos de rede (P12, RIN...). |
| CEEE, desligamentos programados | Só link. `ceee.equatorialenergia.com.br/desligamento-programado/` | Em dia no navegador, mas atrás da Imperva (proteção contra robôs). Servidor recebe "Pardon Our Interruption". |
| CEEE, mapa de faltas de luz | Só link. `ceee.equatorialenergia.com.br/monitoramento-de-interrupcoes/` | Dados ótimos (bairro, clientes, previsão de volta) em `/api-etr/`, mas atrás da mesma Imperva. |

O app **não contorna** a proteção contra robôs da CEEE (nem com navegador automatizado). Enquanto a Agência Virtual estiver parada, o app diz isso, mostra links para as duas páginas oficiais e avisa que os avisos de luz estão parados (`luzSemDados` em `web/logica.js`). A coleta continua lendo a Agência Virtual: se a CEEE voltar a publicar, a luz volta sozinha.

Quando a Equatorial publica uma versão nova do app da Agência Virtual, a coleta descobre os valores novos (`moduleVersion`/`apiVersion`) sozinha e guarda em `controle/agencia`.

## Como funciona

- **Coleta** (`/api/coletar`, `lib/coleta.js`): lê as fontes, normaliza (acentos quebrados, abreviações, bairros oficiais) e grava um retrato no Firestore. Se uma fonte falha, mantém os desligamentos antigos dela que ainda valem e marca `ok: false` com o erro.
- **Agenda:** GitHub Actions de hora em hora (`.github/workflows/coletar.yml`; o GitHub às vezes pula uma rodada). A lista também coleta sob demanda quando o retrato tem mais de 15 min. No máximo uma coleta a cada 10 min.
- **Avisos** (`lib/avisos.js` decide, `lib/push.js` manda): rodam depois de cada coleta, no máximo a cada 5 min. Cada aviso é registrado em `avisos/{uid}_{evento}_{tipo}` e nunca se repete. Registros com mais de 30 dias são apagados na rodada seguinte. Chaves VAPID são criadas pelo servidor e guardadas em `controle/vapid`.
- **Login no servidor:** o token do Firebase é conferido à mão (`lib/token.js`, RS256 com os certificados do Google). Não usar `firebase-admin/auth` na Vercel: ele não carrega lá (`ERR_REQUIRE_ESM`).

## Endpoints

| Rota | O que faz |
|---|---|
| `GET /api/desligamentos` | Lista pública (cache de 2 min na CDN). |
| `GET /api/coletar` | Coleta, grava e roda os avisos. Responde `RECENTE` ou `EM_ANDAMENTO` quando não é a vez. |
| `GET /api/push-chave` | Chave pública VAPID. |
| `POST /api/push-teste` | Aviso de teste para os aparelhos da pessoa (token do Firebase). |
| `POST /api/apagar-conta` | Apaga lugares, aparelhos e registros de avisos da pessoa (token do Firebase). O login é apagado depois, no navegador (`deleteUser`). |
| `GET /api/teste-fontes` | Diagnóstico: lê as fontes e diz se estão em dia. |

## Dados (Firestore, em southamerica-east1)

| Documento | Conteúdo | Quem acessa |
|---|---|---|
| `retratos/atual`, `retratos/anterior` | `geradoEm`, `fontes`, `desligamentos` | Só o servidor |
| `controle/coleta`, `controle/agencia`, `controle/avisos`, `controle/vapid` | Travas, versão da Agência, chaves VAPID | Só o servidor |
| `historico/AAAA-MM-DD` | Resumo do dia por fonte | Só o servidor |
| `users/{uid}/lugares/{id}` | Apelido, rua, número, bairro, luz/água | A própria pessoa (`firestore.rules`) e o servidor |
| `users/{uid}/push/{id}` | Inscrição de push do aparelho | A própria pessoa e o servidor |
| `avisos/{uid}_{evento}_{tipo}` | Aviso enviado (30 dias) | Só o servidor |

Um desligamento tem `id` estável (`luz-...` ou `agua-...`), `servico`, `natureza` (programado/emergencial), `inicio` e `fim` em ISO com `-03:00` (`inicio` pode ser `null`), `situacao`, `emExecucao`, `previsaoVencida` e:
- luz: `codigoRede` e `enderecos` (`texto`, `rua` normalizada, `numero`);
- água: `bairro`, `bairroChave`, `local`, `tipo`, `regioes`, `bairrosAfetados` (`chave`, `parcial`) e `regioesSemBairro`.

## Configuração (para publicar do zero)

1. **Firebase** (plano Spark): projeto com Authentication → Google ligado e o domínio do site em *Authorized domains*; Firestore em `southamerica-east1`; regras de `firestore.rules` coladas em Firestore → Regras → Publicar. A configuração pública do navegador fica em `web/firebase-config.js` (não é segredo).
2. **Conta de serviço:** Configurações do projeto → Contas de serviço → Gerar nova chave. O JSON inteiro vai na variável `FIREBASE_SERVICE_ACCOUNT` da Vercel (só Production). Nunca no código nem no chat. Variável nova só vale no próximo deploy.
3. **Vercel** (plano Hobby): importar o repositório; Node 22.x, região `gru1` (`vercel.json`). Cada commit no `main` publica sozinho.
4. **Agenda:** o workflow `.github/workflows/coletar.yml` chama `/api/coletar` de hora em hora. Um horário novo pode levar ~2 h para começar.

## Mapa

- Limites oficiais: KML do ObservaPOA, camada "Bairros vigentes". Para refazer `web/bairros-mapa.json`: `node scripts/kml-para-geojson.mjs bairros_vigentes.kml` (usa o mapshaper pelo `npx`, fora das dependências do app; confere os 94 bairros).
- Leaflet 1.9.4 pelo jsDelivr com hash de integridade (SRI); mapa de fundo do OpenStreetMap. Os dois só carregam quando a pessoa abre o mapa.

## Arquivos

- `index.html`: o app inteiro (JS puro, Tailwind pelo CDN, ícones Lucide embutidos). `privacidade.html`: página de privacidade.
- `web/logica.js` (datas, grupos, busca, fontes, luz sem dados), `web/lugares.js`, `web/aparelho.js`, `web/mapa.js`: lógica das telas, sem DOM, testada no Node.
- `lib/fontes.js` (download e leitura das fontes), `lib/normalizar.js`, `lib/bairros.js` (94 bairros e apelidos), `lib/coleta.js`, `lib/servir.js`, `lib/armazem.js` (Firestore e erros em português), `lib/token.js`, `lib/avisos.js`, `lib/push.js`.
- `api/*.js`: rotas da Vercel. `sw.js`, `manifest.json`, `icones/`: PWA e avisos.
- `scripts/kml-para-geojson.mjs`: limites dos bairros.

## Testes

```
npm install
npm test
```

Sem internet e sem Firestore: sites, banco, login e push são simulados (`tests/apoio/`, `tests/stubs/`; o Firestore falso aplica as mesmas regras). Os testes `tests/ui*.test.mjs` e `tests/sw.test.mjs` abrem a página no Chrome com Playwright; sem Chrome, são pulados. `tests/carregar-na-vercel.test.mjs` carrega todas as rotas como a Vercel (`--no-experimental-require-module`).

Erros sempre trazem código e causa (ex.: `TEMPO_ESGOTADO: sem resposta em 30 s`, `HTTP_502: ...`, `LOGIN_INVALIDO: ...`).

## Como mudar algo

Uma branch por mudança → pull request → `npm test` → merge com **rebase** (a Vercel recusa commits de outra conta do GitHub num merge "squash") → conferir o status "Vercel" do commit no `main` → conferir no site.
