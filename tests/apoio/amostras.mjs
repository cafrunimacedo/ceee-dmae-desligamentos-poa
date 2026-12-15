// Desligamentos de exemplo, gerados pelo mesmo código da coleta (mesmo formato que a produção).
import { desligamentosDoDmae, desligamentosDaAgencia } from '../../lib/coleta.js';

// "Agora" dos testes de tela: terça 15/12/2026 11:30 em Porto Alegre.
export const AGORA = new Date('2026-12-15T14:30:00Z');

export const PARADAS_DMAE = [
  { bairro: 'SAO JOAO', inicio: '-', fim: '15/12/26 às 09:30', tipo: 'Manutenção Emergencial (FGA)', situacao: 'EXECUÇÃO', local: 'AV SEVERO DULLIUS, 521', regioes: 'SÃO JOÃO, ANCHIETA.' },
  { bairro: 'MOINHOS VENTO', inicio: '17/12/26 às 06:00', fim: '17/12/26 às 08:00', tipo: 'Manutenção Programada (PREV.DVM)', situacao: 'AUTORIZADA', local: 'R FERNANDO GOMES, 183', regioes: 'AUXILIADORA, BOM FIM, RIO BRANCO, BELA VISTA, INDEPENDêNCIA, JARDIM BOTâNICO (PARTE), MOINHOS DE VENTO, MONTSERRAT, PETRóPOLIS ; RIO BRANCO; (JARDIM DO SALSO E BOM JESUS )' },
  { bairro: 'SARANDI', inicio: '15/12/26 às 14:00', fim: '15/12/26 às 18:00', tipo: 'Manutenção Programada (PREV.DVM)', situacao: 'AUTORIZADA', local: 'AV BALTAZAR DE OLIVEIRA GARCIA, 534', regioes: 'JD.ITU-SABARÃ¡; PQ.DO ARVOREDO' },
];

export const LINHAS_CEEE = [
  { endereco: 'AV PROTASIO ALVES, 100', bairro: 'P12', inicio: '2026-12-16 09:00:00', fim: '2026-12-16 13:00:00', descricao: '' },
  { endereco: 'AV PROTASIO ALVES, 120', bairro: 'P12', inicio: '2026-12-16 09:00:00', fim: '2026-12-16 13:00:00', descricao: '' },
  { endereco: 'R. DRA.LENITA PERONDI LUZ, 132', bairro: 'P12', inicio: '2026-12-16 09:00:00', fim: '2026-12-16 13:00:00', descricao: '' },
];

export function amostraDesligamentos() {
  return [...desligamentosDoDmae(PARADAS_DMAE, AGORA), ...desligamentosDaAgencia(LINHAS_CEEE, AGORA)];
}

export function respostaApi({ desligamentos = amostraDesligamentos(), fontes } = {}) {
  const lido = '2026-12-15T14:19:49.375Z';
  return {
    ok: true,
    geradoEm: lido,
    fontes: fontes ?? {
      dmae: { ok: true, erro: null, lidoEm: lido, dadosDe: lido, desligamentos: 3, itensNaFonte: 3, ultimaDataNaFonte: '2026-12-17' },
      ceee: { ok: true, erro: null, lidoEm: lido, dadosDe: lido, desligamentos: 1, itensNaFonte: 3, ultimaDataNaFonte: '2026-12-16' },
    },
    desligamentos,
  };
}
