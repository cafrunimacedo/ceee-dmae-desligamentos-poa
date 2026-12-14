# CEEE-DMAE-desligamentos-poa

App público que mostra os desligamentos de luz (CEEE Equatorial) e de água (DMAE) em Porto Alegre e avisa por push.

- Site: https://ceee-dmae-desligamentos-poa.vercel.app
- Requisitos e plano: no projeto do Claude, doc `app-desligamentos-requisitos.md`.
- Jeito de trabalhar e stack: doc `como-construimos-apps.md`.

## Estado atual: passo 1

`/api/teste-fontes` confere, a partir da Vercel (região `gru1`, São Paulo), se dá para ler as fontes e se os dados estão em dia:

| Fonte | Endereço | O que esperamos |
|---|---|---|
| CEEE, página antiga | ceee.equatorialenergia.com.br/desligamento-programado/ | Dados atuais, mas protegida pela Imperva contra robôs. Visto em 14/12/2026: devolve a tela "Pardon Our Interruption". |
| CEEE, Agência Virtual | agenciavirtual.equatorialenergia.com.br/DesligamentoProgramado/ | Chamada JSON pública, abre sem login. Visto em 14/12/2026: última data 03/12 e o campo "BAIRRO" traz códigos de rede (P12, RIN...). |
| DMAE | prefeitura.poa.br/external-tools/dmae.php | Página simples, em dia. |

O app não tenta contornar proteção contra robôs.

## Arquivos

- `lib/fontes.js`: download com tempo e tamanho limitados, leitura das três fontes, datas.
- `api/teste-fontes.js`: função do passo 1 (resposta em cache por 5 min).
- `tests/`: testes sem internet (sites simulados).

## Testes

```
npm test
```

Erros sempre trazem código e causa (ex.: `TEMPO_ESGOTADO: sem resposta em 40 s`, `HTTP_403: ...`, `POSSIVEL_BLOQUEIO: ...`).
