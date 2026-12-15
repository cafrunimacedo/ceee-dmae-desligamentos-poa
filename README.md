# ceee-dmae-desligamentos-poa

App público que mostra os desligamentos de luz (CEEE Equatorial) e de água (DMAE) em Porto Alegre e avisa por push.

- Site: https://ceee-dmae-desligamentos-poa.vercel.app
- Requisitos e plano: no projeto do Claude, doc `app-desligamentos-requisitos.md`.
- Jeito de trabalhar e stack: doc `como-construimos-apps.md`.

## Fontes

| Fonte | Como lemos | Situação (dez/2026) |
|---|---|---|
| DMAE (água) | `prefeitura.poa.br/external-tools/dmae.php`, um cartão por parada | Em dia. Algumas emergências vêm com início "-" (só a previsão de fim). |
| CEEE Agência Virtual (luz) | POST JSON público do app OutSystems (`DataActionObterDesligamentos`, RS / "Porto alegre") | Abre da Vercel, mas estava desatualizada (última data 03/12). O campo BAIRRO traz códigos de rede (P12, RIN...). |
| CEEE página antiga | `ceee.equatorialenergia.com.br/desligamento-programado/` | Protegida pela Imperva contra robôs. Não usamos, e o app não tenta contornar. |

Quando a Equatorial publica uma versão nova do app da Agência Virtual, a coleta descobre os valores novos (`moduleVersion`/`apiVersion`) sozinha e guarda em `controle/agencia`.

## Telas (passo 3)

`index.html` (um arquivo, JS puro, Tailwind pelo CDN, ícones SVG do Lucide embutidos) + `web/logica.js` (lógica sem DOM, testada no Node):
- Lista por dia: **Agora** (em execução ou entre início e fim), **Hoje**, **Amanhã**, e os dias seguintes.
- Filtro Tudo / Água / Luz e busca por bairro ou rua (sem acento, com abreviações como "Av."/"Avenida", "Dra."/"Doutora"; número precisa bater inteiro). Busca e filtro ficam na URL (`?q=...&f=agua`).
- Cartão abre o detalhe: bairros afetados, local do serviço, endereços (luz), link para a fonte oficial.
- Situação de cada fonte no topo (em dia / parada no tempo / erro com o motivo real).
- Todo texto das fontes entra na página por `textContent` (nunca como HTML).

Bairros: `lib/bairros.js` tem os 94 bairros oficiais (Lei 12.112/2016, mapa "Bairros Oficiais" do ObservaPOA) e apelidos usados pelas fontes. A coleta grava `bairroNome`, `bairrosAfetados` e `regioesSemBairro` nos desligamentos de água.

## Login e Seus lugares (passo 4)

Login com Google (popup, Firebase 11.6.1 pelo CDN). Configuração pública em `web/firebase-config.js`. Cada pessoa grava só `users/{uid}/lugares/{id}` (`firestore.rules`). `web/lugares.js` cruza lugar × desligamento: luz por rua e número (`seu número` / `sua rua`), água por bairro (`seu bairro` / `parte do bairro`).

## Avisos no celular (passo 5)

- **Aparelho:** `manifest.json` + `icones/` (PWA; no iPhone só com o app na Tela de Início), `sw.js` (mostra o aviso e abre `/?abrir=<id>`), botão "Ligar avisos neste aparelho" (grava `users/{uid}/push/{sha256(endpoint)}`), "Mandar aviso de teste", "Desligar". Sair da conta desliga os avisos do aparelho.
- **Servidor:** `/api/coletar` roda os avisos depois da coleta (no máximo 1 rodada a cada 5 min). `lib/avisos.js` decide; `lib/push.js` registra em `avisos/{uid}_{evento}_{tipo}` (nunca repete) e manda com `web-push`. Inscrição vencida (404/410) é apagada.
- **Tipos:** `novo` (atinge um lugar; emergência em andamento), `vespera` (na primeira rodada depois das 20h do dia anterior; se cair no silêncio, sai às 7h como "Hoje"), `removido` (saiu da lista antes de começar; só com a fonte respondendo bem). Silêncio das 22h às 7h, menos o urgente (agora ou em até 3 h). Vários lugares da mesma pessoa no mesmo desligamento = um aviso.
- **Chaves VAPID:** criadas pelo próprio servidor na primeira vez e guardadas em `controle/vapid` (nada para colar na Vercel). `/api/push-chave` devolve a pública.
- `/api/push-teste` (POST, token do Firebase): manda um teste para os aparelhos da pessoa.

## Endpoints

- `GET /api/desligamentos`: lista pública (cache de 2 min na CDN). Se o retrato tem mais de 15 min, tenta coletar antes.
- `GET /api/coletar`: coleta e grava. Chamado pelo GitHub Actions a cada hora (`.github/workflows/coletar.yml`; o GitHub às vezes pula uma rodada). No máximo uma coleta a cada 10 min; as outras chamadas respondem `RECENTE` ou `EM_ANDAMENTO`.
- `GET /api/teste-fontes`: diagnóstico do passo 1 (lê as três fontes e diz se estão em dia).

## Dados (Firestore)

Só o servidor lê e escreve, com a conta de serviço em `FIREBASE_SERVICE_ACCOUNT` (variável da Vercel, só Production). As regras (`firestore.rules`) negam tudo aos navegadores.

| Documento | Conteúdo |
|---|---|
| `retratos/atual` | `geradoEm`, `fontes` (situação de cada fonte, com o erro real), `desligamentos` |
| `retratos/anterior` | o retrato antes do atual |
| `controle/coleta` | trava e hora da última coleta |
| `controle/agencia` | versão atual do app da Agência Virtual |
| `historico/AAAA-MM-DD` | resumo do dia por fonte (para ver quando a CEEE volta a ficar em dia) |

Um desligamento tem `id` estável (`luz-...` ou `agua-...`), `servico`, `natureza` (programado/emergencial), `inicio` e `fim` em ISO com `-03:00` (`inicio` pode ser `null`), `situacao`, `emExecucao`, `previsaoVencida`, e:
- luz: `codigoRede` e `enderecos` (`texto`, `rua` normalizada, `numero`);
- água: `bairro`, `local`, `tipo`, `regioesTexto` e `regioes` (`nome` normalizado, `parcial`).

Se uma fonte falha, a coleta mantém os desligamentos antigos dela que ainda valem e marca a fonte com `ok: false`, `erro` e `dadosDe`.

## Arquivos

- `lib/fontes.js`: download com tempo e tamanho limitados; leitura das fontes; descoberta da versão da Agência.
- `lib/normalizar.js`: acentos, texto quebrado, ruas, regiões do DMAE, datas.
- `lib/coleta.js`: monta e grava o retrato.
- `lib/armazem.js`: Firestore e mensagens de erro em português.
- `lib/servir.js`: resposta de `/api/desligamentos`.
- `lib/bairros.js`: bairros oficiais e apelidos.
- `web/logica.js`: lógica das telas (datas, grupos, busca, situação das fontes).
- `web/lugares.js`, `web/aparelho.js`: lugares e avisos no navegador.
- `lib/avisos.js`, `lib/push.js`: decisão e envio dos avisos.
- `tests/`: testes sem internet e sem Firestore (sites e banco simulados). `tests/ui*.test.mjs` e `tests/sw.test.mjs` abrem a página no Chrome com Playwright (API simulada, relógio parado, Firebase e push falsos em `tests/stubs` e `tests/apoio/navegador.mjs`; o falso do Firestore aplica as mesmas regras). Sem Chrome, esses testes são pulados.

## Testes

```
npm install
npm test
```

Erros sempre trazem código e causa (ex.: `TEMPO_ESGOTADO: sem resposta em 30 s`, `HTTP_502: ...`, `FIRESTORE_NAO_CRIADO: ...`).
