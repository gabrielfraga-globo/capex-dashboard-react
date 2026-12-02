import type { ProjetoBase } from "../types";
import type { OperationalRow } from "../features/radar/operational";
import { displayStage, DISPLAY_STAGE_LABELS } from "../features/radar/esteira";
import { normalizarNome } from "./metricas";
import { EXCECOES_FECHAMENTO, type ExcecaoFechamento } from "../config/fechamentoExcecoes";

/** Envio das notas / contabilização do exercício (decisão D2, 01/12/2026). */
export const DATA_FECHAMENTO = "2026-12-14";

/** Projeto entra na lista de ofensores a partir deste valor em risco. */
export const LIMIAR_OFENSOR = 100_000;

/**
 * Agrupamento do empenho pela etapa da esteira (mesmos contadores da Classificação Risco Empenho).
 * Não usa nenhuma decisão da curadoria (decisão de 01/12: os times ainda não editaram).
 *   COM_OC: OC em aprovação ou aguardando entrega / pagamento → possível
 *   SEM_OC: RC em aprovação ou negociação / emissão de OC      → em risco
 * Residual e etapa desconhecida também contam (decisão de 02/12: empenho = compromisso do BI);
 * vão para com OC se a linha tem OC, senão para sem OC.
 * Fora: cancelado e em pagamento (em pagamento já está no contabilizado).
 */
export type GrupoEmpenho = "COM_OC" | "SEM_OC";

export function grupoDoEmpenho(row: Pick<OperationalRow, "stage" | "tooltip">): GrupoEmpenho | null {
  const etapa = displayStage(row);
  if (etapa === "OC_APROVACAO" || etapa === "AGUARDANDO") return "COM_OC";
  if (etapa === "RC_APROVACAO" || etapa === "NEGOCIACAO") return "SEM_OC";
  if (row.stage === "RESIDUAL" || row.stage === "DESCONHECIDA" || row.stage === "E0") {
    const status = row.tooltip?.statusCompromisso?.trim().toUpperCase() || "";
    if (status === "CANCELLED") return null;
    return row.tooltip?.oc?.trim() ? "COM_OC" : "SEM_OC";
  }
  return null;
}

/**
 * Empenho = compromisso (o mesmo valor do BI): com OC + sem OC, inteiro, sem limitar ao delta.
 * Sem emissão = parte do delta que nenhum empenho cobre.
 * Para o risco, o delta é coberto nesta ordem: com OC, depois sem OC (`semOcNoDelta`); o resto é sem emissão.
 * Projeto em exceção (EXCECOES_FECHAMENTO): o delta vai para `excecao` e sai do risco (o empenho continua visível).
 * Identidades (por projeto e somadas):
 *   compromisso  = comOc + semOc
 *   deltaBruto   = min(compromisso, deltaBruto) + semEmissao + excecao   (projeto a projeto)
 *   deltaLiquido = deltaBruto − caixaAcimaBg = bg − contabilizado
 */
export interface FechamentoValores {
  bg: number;
  pago: number;
  emPagamento: number;
  contabilizado: number;
  /** Orçamento − contabilizado (pode ser negativo por projeto). */
  deltaLiquido: number;
  /** Só a parte positiva: o que falta pagar nos projetos ainda abaixo do BG. */
  deltaBruto: number;
  /** Empenho com OC: OC em aprovação ou aguardando entrega / pagamento (possível). */
  comOc: number;
  /** Empenho sem OC: RC em aprovação ou negociação / emissão de OC. */
  semOc: number;
  /** Empenho total = comOc + semOc = Compromisso do BI. */
  compromisso: number;
  /** Parte do delta sem nenhum empenho (risco alto). */
  semEmissao: number;
  /** Parte do delta coberta só por empenho sem OC (em risco). */
  semOcNoDelta: number;
  /** Delta de projetos em exceção (fora do risco por decisão de negócio). */
  excecao: number;
  /** Empenho acima do delta do projeto (antecipação ou 2027). */
  excedente: number;
  /** Contabilizado acima do BG. */
  caixaAcimaBg: number;
  /** semOcNoDelta + semEmissao */
  emRisco: number;
  projetosAbaixoBg: number;
  projetosAcimaBg: number;
}

export type MotivoOfensor = "SEM_EMISSAO" | "RC_APROVACAO" | "NEGOCIACAO";

export const ROTULO_MOTIVO: Record<MotivoOfensor, string> = {
  SEM_EMISSAO: "Sem emissão",
  RC_APROVACAO: DISPLAY_STAGE_LABELS.RC_APROVACAO,
  NEGOCIACAO: DISPLAY_STAGE_LABELS.NEGOCIACAO,
};

export interface FechamentoProjeto extends FechamentoValores {
  /** Posição do projeto na lista de entrada. */
  indice: number;
  projeto: string;
  gerencia: string;
  gestor: string | null;
  motivo: MotivoOfensor | null;
  proximaAcao: string | null;
  /** Responsável pela etapa da maior RC sem OC, ou o gestor quando o motivo é sem emissão. */
  responsavel: string | null;
  /** Motivo da exceção, quando o projeto foi tirado do risco. */
  excecaoMotivo: string | null;
}

export interface FechamentoGerencia extends FechamentoValores {
  gerencia: string;
  gestor: string | null;
  projetos: number;
  ofensores: number;
}

export interface Fechamento {
  total: FechamentoValores;
  porGerencia: FechamentoGerencia[];
  porProjeto: FechamentoProjeto[];
}

const ZERO: FechamentoValores = {
  bg: 0, pago: 0, emPagamento: 0, contabilizado: 0, deltaLiquido: 0, deltaBruto: 0,
  comOc: 0, semOc: 0, compromisso: 0, semEmissao: 0, semOcNoDelta: 0, excecao: 0, excedente: 0, caixaAcimaBg: 0, emRisco: 0,
  projetosAbaixoBg: 0, projetosAcimaBg: 0,
};

/** Empenho inteiro por etapa; o delta é coberto primeiro pelo com OC, depois pelo sem OC; o resto é sem emissão. */
export function valoresDoProjeto(
  p: Pick<ProjetoBase, "orcamento2026" | "realizado2026" | "emPagamento2026">,
  empenhoComOc: number,
  empenhoSemOc: number
): FechamentoValores {
  const bg = p.orcamento2026 ?? 0;
  const pago = p.realizado2026 ?? 0;
  const emPagamento = p.emPagamento2026 ?? 0;
  const contabilizado = pago + emPagamento;
  const deltaLiquido = bg - contabilizado;
  const deltaBruto = Math.max(0, deltaLiquido);
  const compromisso = empenhoComOc + empenhoSemOc;
  const cobertoComOc = Math.min(Math.max(0, empenhoComOc), deltaBruto);
  const semOcNoDelta = Math.min(Math.max(0, empenhoSemOc), deltaBruto - cobertoComOc);
  const semEmissao = deltaBruto - cobertoComOc - semOcNoDelta;
  return {
    bg,
    pago,
    emPagamento,
    contabilizado,
    deltaLiquido,
    deltaBruto,
    comOc: empenhoComOc,
    semOc: empenhoSemOc,
    compromisso,
    semEmissao,
    semOcNoDelta,
    excecao: 0,
    excedente: Math.max(0, compromisso - deltaBruto),
    caixaAcimaBg: Math.max(0, -deltaLiquido),
    emRisco: semOcNoDelta + semEmissao,
    projetosAbaixoBg: deltaLiquido > 0 ? 1 : 0,
    projetosAcimaBg: deltaLiquido < 0 ? 1 : 0,
  };
}

/** Projeto em exceção: o delta inteiro vira `excecao` e sai do risco; o empenho continua como está. */
export function comoExcecao(v: FechamentoValores): FechamentoValores {
  return { ...v, semEmissao: 0, semOcNoDelta: 0, excecao: v.deltaBruto, emRisco: 0 };
}

export function somarValores(itens: FechamentoValores[]): FechamentoValores {
  const soma = { ...ZERO };
  for (const v of itens) {
    for (const k of Object.keys(ZERO) as Array<keyof FechamentoValores>) soma[k] += v[k];
  }
  return soma;
}

interface EmpenhoDoProjeto {
  comOc: number;
  semOc: number;
  semOcPorEtapa: Partial<Record<"RC_APROVACAO" | "NEGOCIACAO", number>>;
  maiorSemOc: { valor: number; linha: OperationalRow } | null;
  proximaAcao: { valor: number; texto: string } | null;
}

function empenhoPorProjeto(linhas: OperationalRow[]): Map<string, EmpenhoDoProjeto> {
  const mapa = new Map<string, EmpenhoDoProjeto>();
  for (const linha of linhas) {
    const grupo = grupoDoEmpenho(linha);
    if (!grupo) continue;
    const etapa = displayStage(linha);
    const split = linha.valueByProject ?? { [linha.projectName]: linha.value };
    for (const [nome, valor] of Object.entries(split)) {
      const chave = normalizarNome(nome);
      let acc = mapa.get(chave);
      if (!acc) {
        acc = { comOc: 0, semOc: 0, semOcPorEtapa: {}, maiorSemOc: null, proximaAcao: null };
        mapa.set(chave, acc);
      }
      if (grupo === "COM_OC") {
        acc.comOc += valor;
      } else {
        acc.semOc += valor;
        if (etapa === "RC_APROVACAO" || etapa === "NEGOCIACAO") {
          acc.semOcPorEtapa[etapa] = (acc.semOcPorEtapa[etapa] ?? 0) + valor;
        }
        if (!acc.maiorSemOc || valor > acc.maiorSemOc.valor) acc.maiorSemOc = { valor, linha };
      }
      const texto = linha.nextAction?.trim();
      if (texto && (!acc.proximaAcao || valor > acc.proximaAcao.valor)) acc.proximaAcao = { valor, texto };
    }
  }
  return mapa;
}

/** Gestor mais frequente entre os projetos da gerência. */
function gestorMaisFrequente(gestores: Array<string | null>): string | null {
  const cont = new Map<string, number>();
  for (const g of gestores) if (g) cont.set(g, (cont.get(g) ?? 0) + 1);
  let melhor: string | null = null;
  let max = 0;
  for (const [g, n] of cont) if (n > max) { melhor = g; max = n; }
  return melhor;
}

export type Severidade = "ALTA" | "MEDIA" | "BAIXA";

export const ROTULO_SEVERIDADE: Record<Severidade, string> = { ALTA: "Alta", MEDIA: "Média", BAIXA: "Baixa" };

/** Alta: sem emissão a partir do limiar · Média: delta coberto só por sem OC a partir do limiar · Baixa: abaixo disso. */
export function severidadeDe(v: Pick<FechamentoValores, "semEmissao" | "semOcNoDelta">, limiar = LIMIAR_OFENSOR): Severidade {
  if (v.semEmissao >= limiar) return "ALTA";
  if (v.semOcNoDelta >= limiar) return "MEDIA";
  return "BAIXA";
}

/** Ordem da reunião: sem emissão ↓, sem OC ↓, delta bruto ↓. */
export function ordenarGerencias<T extends FechamentoValores>(xs: T[]): T[] {
  return [...xs].sort((a, b) => b.semEmissao - a.semEmissao || b.semOcNoDelta - a.semOcNoDelta || b.deltaBruto - a.deltaBruto);
}

function motivoDe(v: FechamentoValores, acc: EmpenhoDoProjeto | undefined): MotivoOfensor | null {
  if (v.emRisco <= 0) return null;
  if (v.semEmissao >= v.semOcNoDelta) return "SEM_EMISSAO";
  const rc = acc?.semOcPorEtapa.RC_APROVACAO ?? 0;
  const neg = acc?.semOcPorEtapa.NEGOCIACAO ?? 0;
  return rc > neg ? "RC_APROVACAO" : "NEGOCIACAO";
}

export function buildFechamento(
  projetos: ProjetoBase[],
  linhas: OperationalRow[],
  limiarOfensor = LIMIAR_OFENSOR,
  excecoes: ExcecaoFechamento[] = EXCECOES_FECHAMENTO
): Fechamento {
  const empenho = empenhoPorProjeto(linhas);
  const motivoExcecao = new Map(excecoes.map((e) => [normalizarNome(e.projeto), e.motivo]));

  const porProjeto: FechamentoProjeto[] = projetos.map((p, indice) => {
    const acc = empenho.get(normalizarNome(p.nome));
    const excecaoMotivo = motivoExcecao.get(normalizarNome(p.nome)) ?? null;
    const calculado = valoresDoProjeto(p, acc?.comOc ?? 0, acc?.semOc ?? 0);
    const v = excecaoMotivo ? comoExcecao(calculado) : calculado;
    const motivo = motivoDe(v, acc);
    const gestor = p.gestor ?? null;
    const responsavel =
      motivo === null ? null
      : motivo === "SEM_EMISSAO" ? gestor
      : acc?.maiorSemOc?.linha.owner || acc?.maiorSemOc?.linha.ownerArea || gestor;
    return {
      ...v,
      indice,
      projeto: p.nome,
      gerencia: p.n4Curta || p.n4 || "Sem gerência",
      gestor,
      motivo,
      proximaAcao: acc?.proximaAcao?.texto ?? null,
      responsavel,
      excecaoMotivo,
    };
  });

  const grupos = new Map<string, FechamentoProjeto[]>();
  for (const p of porProjeto) {
    const lista = grupos.get(p.gerencia) ?? [];
    lista.push(p);
    grupos.set(p.gerencia, lista);
  }

  const porGerencia: FechamentoGerencia[] = ordenarGerencias(
    [...grupos.entries()].map(([gerencia, ps]) => ({
      ...somarValores(ps),
      gerencia,
      gestor: gestorMaisFrequente(ps.map((p) => p.gestor)),
      projetos: ps.length,
      ofensores: ps.filter((p) => p.emRisco >= limiarOfensor).length,
    }))
  );

  return { total: somarValores(porProjeto), porGerencia, porProjeto };
}

/** Ofensores (geral ou de uma gerência), do maior valor em risco para o menor. */
export function ofensoresDe(f: Fechamento, gerencia: string | null, limiar = LIMIAR_OFENSOR): FechamentoProjeto[] {
  return f.porProjeto
    .filter((p) => p.emRisco >= limiar && (gerencia === null || p.gerencia === gerencia))
    .sort((a, b) => b.emRisco - a.emRisco);
}

/**
 * Projetos com delta (ou com risco), do maior delta para o menor.
 * `modo` "liquido" ordena pelo delta caixa (orçamento − contabilizado); "bruto", pelo delta só positivo.
 */
export function projetosPorDelta(
  f: Fechamento,
  gerencia: string | null,
  modo: "liquido" | "bruto" = "liquido"
): FechamentoProjeto[] {
  const delta = (p: FechamentoProjeto) => (modo === "liquido" ? p.deltaLiquido : p.deltaBruto);
  return f.porProjeto
    .filter((p) => (gerencia === null || p.gerencia === gerencia) && (Math.abs(p.deltaLiquido) >= 0.5 || p.emRisco > 0))
    .sort((a, b) => delta(b) - delta(a) || b.emRisco - a.emRisco);
}

/** Dias corridos da data base até o fechamento (nunca negativo). */
export function diasAteFechamento(dataBase: Date, fechamento = DATA_FECHAMENTO): number {
  const [a, m, d] = fechamento.split("-").map(Number);
  const alvo = Date.UTC(a, m - 1, d);
  const base = Date.UTC(dataBase.getFullYear(), dataBase.getMonth(), dataBase.getDate());
  return Math.max(0, Math.round((alvo - base) / 86_400_000));
}
