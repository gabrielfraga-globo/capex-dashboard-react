import type { CommitmentSourceBundle, CurationMap, DecisionConfidence, NonOccurrenceReason, RcCurationUpsertRequest } from "./types";
import { deriveStage, deriveSubState, deriveOwner, deriveDaysInStage, commitmentLineToStageInput } from "./stage";
import type { ReadDecisionResult } from "./decision";
import { readDecision, suggestPaymentDate } from "./decision";
import { DELIVERY_TO_NF_DAYS, NF_TO_PAYMENT_DAYS } from "./stageConfig";
import type { PaymentRecord } from "./payment";

/** Rótulos das etapas da esteira (RADAR_V1_COPILOT_PROMPT.md, seção 6.3). */
export const STAGE_LABELS: Record<string, string> = {
  E0: "Demanda sem RC",
  E1: "RC em aprovação",
  E2: "Cotação / OC a emitir",
  E3: "OC em aprovação",
  E4: "Aguardando entrega",
  E5: "Recebido, aguardando NF",
  E6: "NF em lançamento",
  E7: "Em pagamento",
  RESIDUAL: "Residual",
  DESCONHECIDA: "Não classificada",
};

export interface OperationalRow {
  rc: string;
  rubricas: string[];
  projectName: string;
  n4: string;
  platformManager: string | null;
  supplier: string;
  priority: "ALTA" | "MEDIA" | "BAIXA" | null;
  stage: string;
  value: number;
  /** valor da RC repartido por projeto (uma RC pode atender mais de um projeto) */
  valueByProject?: Record<string, number>;
  /** valor da RC repartido por rubrica (só linhas com rubrica informada no compromisso) */
  valueByRubrica?: Record<string, number>;
  lineCount: number;
  ocCount: number;
  daysInStage: number | null;
  subState: string;
  owner: string;
  /** área responsável da etapa (Suprimentos, Gestor da plataforma, Fornecedor…), sem o nome da pessoa */
  ownerArea: string;
  tooltip: {
    statusRc: string;
    statusCompromisso: string;
    oc: string;
    comprador: string;
    dataPrometida: string;
  };
  forecast: "CAIXA_EXERCICIO" | "CAIXA_PROXIMO_EXERCICIO" | "NAO_OCORRE" | null;
  forecastPaymentDate: string | null;
  suggestedPaymentDate: string | null;
  isEarlyException: boolean;
  confidence: "CONFIRMADO" | "PROVAVEL" | "INCERTO" | null;
  nextAction: string | null;
  isResidual: boolean;
  /** Já pago desta RC (Realizado_Pago, todas as NFs). Só informativo: não entra em nenhum contador de etapa. */
  paidToDate?: number;
  classification: "CAIXA_26" | "EM_RISCO" | "CAIXA_27" | "NAO_OCORRE";
  isClassificationConfirmed: boolean;
  effectiveCuration?: CurationMap[string] | null;
}

/** RC com parte já paga e saldo ainda em aberto (linha de compromisso, não residual). */
export const ehPagamentoParcial = (row: OperationalRow): boolean =>
  (row.paidToDate ?? 0) > 0 && row.value > 0 && !row.isResidual && row.stage !== "E7";

/** RC sem previsão de caixa do gestor (contador e filtro "Não confirmadas"). Linhas de pagamento não entram. */
export const ehNaoConfirmada = (row: OperationalRow): boolean =>
  !row.forecast && !row.isResidual && row.stage !== "DESCONHECIDA";

export interface PipelineCounters {
  byStage: Record<string, { count: number; value: number }>;
  noForecast: { count: number; value: number };
}

export function suggestClassification(row: OperationalRow, exerciseYear: number): "CAIXA_26" | "EM_RISCO" | "CAIXA_27" | "NAO_OCORRE" {
  const limit = `${exerciseYear}-12-31`;
  // a data sugerida decide o ano primeiro; só dentro do exercício a etapa decide entre Caixa 26 e Em risco
  if (!row.suggestedPaymentDate || row.suggestedPaymentDate > limit) return "CAIXA_27";
  if (row.stage === "E1" || row.stage === "E2" || row.stage === "E3" || row.subState === "E4_ATRASADO") {
    return "EM_RISCO";
  }
  return "CAIXA_26";
}

export function classificationFromDecision(decision: ReadDecisionResult, exerciseYear: number): "CAIXA_26" | "EM_RISCO" | "CAIXA_27" | "NAO_OCORRE" | null {
  if (decision.cashForecast === "NAO_OCORRE" || decision.nonOccurrenceReason === "LEGADO") return "NAO_OCORRE";
  if (decision.cashForecast === "CAIXA_EXERCICIO" || decision.cashForecast === "CAIXA_PROXIMO_EXERCICIO") {
    if (decision.confidence === "INCERTO") return "EM_RISCO";
    return decision.cashForecast === "CAIXA_EXERCICIO" ? "CAIXA_26" : "CAIXA_27";
  }
  if (decision.cashYear && decision.cashYear > exerciseYear) return "CAIXA_27";
  if (decision.confidence === "INCERTO") return "EM_RISCO";
  
  if (decision.origin === "LEGADO") {
    if (decision.cashForecast === "CAIXA_EXERCICIO") {
      return "CAIXA_26";
    }
    if (decision.cashForecast === "CAIXA_PROXIMO_EXERCICIO") return "CAIXA_27";
  }
  
  if (decision.origin === "NOVO") {
    if (decision.cashForecast === "CAIXA_EXERCICIO" || decision.cashYear === exerciseYear) return "CAIXA_26";
  }
  
  return null;
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function paymentFromDelivery(delivery: string): string {
  return addDays(delivery, DELIVERY_TO_NF_DAYS + NF_TO_PAYMENT_DAYS);
}

export function deliveryFromPayment(payment: string): string {
  return addDays(payment, -(DELIVERY_TO_NF_DAYS + NF_TO_PAYMENT_DAYS));
}

export function buildClassificationPayload(
  row: OperationalRow,
  estado: "CAIXA_26" | "EM_RISCO" | "CAIXA_27" | "NAO_OCORRE",
  options: { dataPagamento?: string | null; motivo?: NonOccurrenceReason | null; justificativa?: string | null },
  exerciseYear: number
): Partial<RcCurationUpsertRequest> {
  if (estado === "NAO_OCORRE") {
    if (!options.motivo) throw new Error("Motivo de não ocorre é obrigatório.");
    return {
      exerciseYear,
      cashForecast: "NAO_OCORRE",
      forecastPaymentDate: null,
      suggestedPaymentDate: null,
      paymentExceptionReason: null,
      nonOccurrenceReason: options.motivo,
      confidence: null,
      blocker: null,
      nextAction: row.nextAction,
    };
  }

  const limite = `${exerciseYear}-12-31`;
  const cashForecast = estado === "CAIXA_27" ? "CAIXA_PROXIMO_EXERCICIO" : "CAIXA_EXERCICIO";
  const sugestaoCoerente = !!row.suggestedPaymentDate && (cashForecast === "CAIXA_EXERCICIO"
    ? row.suggestedPaymentDate <= limite
    : row.suggestedPaymentDate > limite);
  const data = options.dataPagamento ?? (sugestaoCoerente ? row.suggestedPaymentDate : null);
  if (data && cashForecast === "CAIXA_EXERCICIO" && data > limite) {
    throw new Error(`Data de pagamento em ${exerciseYear + 1} não combina com Caixa ${String(exerciseYear).slice(2)}.`);
  }
  if (data && cashForecast === "CAIXA_PROXIMO_EXERCICIO" && data <= limite) {
    throw new Error(`Data de pagamento em ${exerciseYear} não combina com Caixa ${String(exerciseYear + 1).slice(2)}.`);
  }

  const anoSugerido = row.suggestedPaymentDate && row.suggestedPaymentDate <= limite ? "CAIXA_EXERCICIO" : "CAIXA_PROXIMO_EXERCICIO";
  const excecao = cashForecast !== anoSugerido;
  
  const confidence: DecisionConfidence = estado === "EM_RISCO" ? "INCERTO" : "CONFIRMADO";

  return {
    exerciseYear,
    cashForecast,
    nonOccurrenceReason: null,
    suggestedPaymentDate: row.suggestedPaymentDate,
    forecastPaymentDate: data,
    paymentExceptionReason: excecao ? (options.justificativa?.trim() || "contra a sugestão").slice(0, 120) : null,
    confidence,
    nextAction: row.nextAction,
  };
}

/** Rótulo para o usuário: "Caixa 26", "Caixa 27", "Em risco" ou "Não ocorre". */
export function rotuloEstado(estado: "CAIXA_26" | "EM_RISCO" | "CAIXA_27" | "NAO_OCORRE", exerciseYear: number): string {
  if (estado === "CAIXA_26") return `Caixa ${String(exerciseYear).slice(2)}`;
  if (estado === "CAIXA_27") return `Caixa ${String(exerciseYear + 1).slice(2)}`;
  if (estado === "EM_RISCO") return "Em risco";
  return "Não ocorre";
}

/** Reaproveita a data gravada só se ela combina com o estado escolhido; senão devolve null. */
export function dataCoerenteComEstado(
  estado: "CAIXA_26" | "EM_RISCO" | "CAIXA_27" | "NAO_OCORRE",
  data: string | null | undefined,
  exerciseYear: number
): string | null {
  if (!data || estado === "NAO_OCORRE") return null;
  const limite = `${exerciseYear}-12-31`;
  const coerente = estado === "CAIXA_27" ? data > limite : data <= limite;
  return coerente ? data : null;
}

const STAGE_ORDER: Record<string, number> = {
  E0: 0,
  E1: 1,
  E2: 2,
  E3: 3,
  E4: 4,
  E5: 5,
  E6: 6,
  E7: 7,
  DESCONHECIDA: 99,
  RESIDUAL: 100,
};

function getStagePriority(stage: string): number {
  if (stage in STAGE_ORDER) return STAGE_ORDER[stage];
  return 101;
}

export function buildOperationalRows(
  bundle: CommitmentSourceBundle,
  curations: CurationMap,
  referenceDateStr: string
): OperationalRow[] {
  const referenceDate = new Date(referenceDateStr);
  const rows: OperationalRow[] = [];

  for (const group of bundle.rcGroups) {
    const rcCommitments = bundle.commitments.filter(c => c.rc === group.rc);
    if (rcCommitments.length === 0) continue;

    let dominantStage = "RESIDUAL";
    let dominantStagePriority = Number.POSITIVE_INFINITY;
    let dominantLineDetails: any = null;
    let dominantCommitment: any = null;
    let totalValue = 0;
    const valueByProject: Record<string, number> = {};
    const valueByRubrica: Record<string, number> = {};
    let lineCount = 0;
    const ocs = new Set<string>();
    const rubricas = new Set<string>();

    for (const c of rcCommitments) {
      if (c.rubrica) rubricas.add(c.rubrica);
      for (const line of c.details) {
        lineCount++;
        totalValue += line.valorCompromisso ?? 0;
        if (c.projectName) valueByProject[c.projectName] = (valueByProject[c.projectName] ?? 0) + (line.valorCompromisso ?? 0);
        if (c.rubrica) valueByRubrica[c.rubrica] = (valueByRubrica[c.rubrica] ?? 0) + (line.valorCompromisso ?? 0);
        if (line.ordemCompra && line.ordemCompra !== "PENDING") {
          ocs.add(line.ordemCompra);
        }

        const input = commitmentLineToStageInput(line);
        const stage = deriveStage(input, { referenceDate });
        const priority = getStagePriority(stage);

        if (priority < dominantStagePriority) {
          dominantStagePriority = priority;
          dominantStage = stage;
          dominantLineDetails = input;
          dominantCommitment = c;
        }
      }
    }

    if (!dominantLineDetails) continue;

    // Curadoria da RC: prefere a chave da linha dominante; senão, a de maior valor entre as chaves da RC
    // (a curadoria pode ter sido gravada em outra OC da mesma RC, ou na chave OC:PENDING antes da OC existir).
    const keyOf = (c: { commitmentKey: string; oc: string; projectId: string }) => [
      c.commitmentKey,
      `RC:${group.rc}|OC:PENDING|PPM:${c.projectId}`,
    ];
    const candidates = [dominantCommitment, ...[...rcCommitments].sort((a, b) => b.sourceValue - a.sourceValue)];
    let curation = null as CurationMap[string] | null;
    for (const c of candidates) {
      for (const k of keyOf(c)) {
        if (curations[k]) { curation = curations[k]; break; }
      }
      if (curation) break;
    }
    const hasHighPriority = rcCommitments.some((c) => keyOf(c).some((k) => curations[k]?.priority === "ALTA"));

    const subState = deriveSubState(dominantLineDetails, dominantStage as any, { referenceDate });
    const ownerResult = deriveOwner(dominantStage, subState, dominantLineDetails);
    let ownerStr = ownerResult.displayName ?? ownerResult.name ?? "";
    if (ownerStr && ownerResult.area) {
      ownerStr += ` · ${ownerResult.area}`;
    } else if (!ownerStr) {
      ownerStr = ownerResult.area;
    }

    const daysInStage = deriveDaysInStage(dominantLineDetails, dominantStage as any, { referenceDate });

    const decision = readDecision(curation, bundle.exerciseYear, referenceDateStr);
    
    let suggested = suggestPaymentDate(dominantStage, dominantLineDetails, referenceDate);
    if (!suggested && decision.suggestedPaymentDate) {
       suggested = decision.suggestedPaymentDate;
    }

    const row: OperationalRow = {
      rc: group.rc,
      rubricas: Array.from(rubricas),
      projectName: [...new Set(rcCommitments.map((c) => c.projectName).filter(Boolean))].join(", "),
      n4: [...new Set(rcCommitments.map((c) => c.n4).filter(Boolean))].join(", "),
      platformManager: [...new Set(rcCommitments.map((c) => c.platformManager).filter(Boolean))].join(", "),
      supplier: group.suppliers.join(", "),
      priority: hasHighPriority ? "ALTA" : curation?.priority ?? null,
      stage: dominantStage,
      value: totalValue,
      valueByProject,
      valueByRubrica,
      lineCount,
      ocCount: ocs.size,
      daysInStage,
      subState,
      owner: ownerStr,
      ownerArea: ownerResult.area ?? "",
      tooltip: {
        statusRc: dominantLineDetails.statusRc ?? "",
        statusCompromisso: dominantLineDetails.statusCompromisso ?? "",
        oc: dominantLineDetails.oc ?? "",
        comprador: dominantLineDetails.comprador ?? "",
        dataPrometida: dominantLineDetails.dataPrometida ?? "",
      },
      forecast: decision.cashForecast,
      forecastPaymentDate: decision.forecastPaymentDate,
      suggestedPaymentDate: suggested,
      isEarlyException: decision.isEarlyException,
      confidence: decision.confidence,
      nextAction: decision.nextAction,
      isResidual: dominantStage === "RESIDUAL",
      paidToDate: bundle.payments?.paidByRc?.[group.rc] ?? 0,
      classification: "CAIXA_26",
      isClassificationConfirmed: false,
      effectiveCuration: curation,
    };

    const fromDec = classificationFromDecision(decision, bundle.exerciseYear);
    if (fromDec) {
      row.classification = fromDec;
      row.isClassificationConfirmed = true;
    } else {
      row.classification = suggestClassification(row, bundle.exerciseYear);
    }

    rows.push(row);
  }

  rows.sort((a, b) => b.value - a.value);

  return rows;
}

export function buildPipelineCounters(
  rows: OperationalRow[],
  payments?: { inPayment: PaymentRecord[] }
): PipelineCounters {
  const counters: PipelineCounters = {
    byStage: {
      E1: { count: 0, value: 0 },
      E2: { count: 0, value: 0 },
      E3: { count: 0, value: 0 },
      E4: { count: 0, value: 0 },
      E5: { count: 0, value: 0 },
      E6: { count: 0, value: 0 },
      E7: { count: 0, value: 0 },
    },
    noForecast: { count: 0, value: 0 },
  };

  for (const row of rows) {
    if (row.stage.startsWith("E") && counters.byStage[row.stage]) {
      counters.byStage[row.stage].count += 1;
      counters.byStage[row.stage].value += row.value;
    }
    if (ehNaoConfirmada(row)) {
      counters.noForecast.count += 1;
      counters.noForecast.value += row.value;
    }
  }

  if (payments && payments.inPayment) {
    let e7Value = 0;
    const e7Rcs = new Set<string>();
    for (const p of payments.inPayment) {
      if (p.pending !== 0) {
        e7Value += p.pending;
        if (p.rc) e7Rcs.add(p.rc);
      }
    }
    counters.byStage["E7"] = {
      count: e7Rcs.size,
      value: e7Value,
    };
  }

  return counters;
}
