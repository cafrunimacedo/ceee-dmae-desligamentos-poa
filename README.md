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

## Endpoints

- `GET /api/desligamentos`: lista pública (cache de 2 min na CDN). Se o retrato tem mais de 15 min, tenta coletar antes.
- `GET /api/coletar`: coleta e grava. Chamado pelo GitHub Actions a cada 30 min (`.github/workflows/coletar.yml`). No máximo uma coleta a cada 10 min; as outras chamadas respondem `RECENTE` ou `EM_ANDAMENTO`.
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
- `tests/`: testes sem internet e sem Firestore (sites e banco simulados).

## Testes

```
npm install
npm test
```

Erros sempre trazem código e causa (ex.: `TEMPO_ESGOTADO: sem resposta em 30 s`, `HTTP_502: ...`, `FIRESTORE_NAO_CRIADO: ...`).
