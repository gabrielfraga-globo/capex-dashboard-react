/**
 * Mapeia a planilha dos times (status, chegada e pagamento por RC) para chamadas do
 * PUT /api/curation/rc/:rc. Função pura: não lê arquivo nem chama a API.
 *
 * A API grava em dois modos (api/_lib/curationColumns.ts):
 *  - DECISÃO (quando há data de pagamento): grava a previsão de pagamento e recalcula a
 *    entrega como pagamento − 30 dias;
 *  - OPERACIONAL: grava a data de entrega informada, prioridade, próxima ação e chegada física.
 * Por isso, com as duas datas, são duas chamadas: primeiro a decisão, depois a entrega real.
 */
import { derivarPoStatus } from "../../src/features/radar/types";
import type { CommitmentSourceBundle, PriorityLevel, RcCurationUpsertRequest } from "../../src/features/radar/types";

export interface LinhaPlanilhaTimes {
  linha: number;
  rc: string;
  oc: string | null;
  po: string;
  valor: number | null;
  projeto: string | null;
  escopo: string;
  status: string;
  prioridade: string | null;
  /** AAAA-MM-DD */
  chegada: string | null;
  /** AAAA-MM-DD */
  pagamento: string | null;
}

export interface ItemImportacao {
  linha: number;
  rc: string;
  projeto: string | null;
  /** Corpos do PUT, na ordem; vazio quando a RC não está no BI e não há o que gravar. */
  chamadas: RcCurationUpsertRequest[];
  /** Chaves (RC+OC+PPM) que recebem a curadoria. */
  chaves: string[];
  chegada: string | null;
  pagamento: string | null;
  saldoBi: number;
  avisos: string[];
}

const EXERCICIO = 2026;
const DATA_MAXIMA = `${EXERCICIO + 1}-12-31`;

const PRIORIDADE: Record<string, PriorityLevel> = { alta: "ALTA", media: "MEDIA", média: "MEDIA", baixa: "BAIXA" };

const normalizar = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function mapearPlanilhaTimes(
  linhas: LinhaPlanilhaTimes[],
  bundle: Pick<CommitmentSourceBundle, "commitments">,
  dataPlanilha: string
): ItemImportacao[] {
  const porRc = new Map<string, CommitmentSourceBundle["commitments"]>();
  for (const c of bundle.commitments) {
    const lista = porRc.get(c.rc) ?? [];
    lista.push(c);
    porRc.set(c.rc, lista);
  }

  // Mesma RC pode aparecer em mais de uma linha (uma por OC): agrupa as OCs citadas por RC.
  return linhas.map((l) => {
    const avisos: string[] = [];
    const chaves = porRc.get(l.rc) ?? [];
    const ocsPlanilha = new Set(l.oc?.match(/OCGCP\d+/g) ?? []);
    let alvo = chaves.filter((c) => ocsPlanilha.size === 0 || ocsPlanilha.has(c.oc) || c.oc === "PENDING");
    if (alvo.length === 0) alvo = chaves;
    const saldoBi = alvo.reduce((s, c) => s + c.sourceValue, 0);

    if (chaves.length === 0) {
      avisos.push("RC fora do BI (paga, cancelada ou sem saldo): nada a gravar");
      return { linha: l.linha, rc: l.rc, projeto: l.projeto, chamadas: [], chaves: [], chegada: null, pagamento: null, saldoBi: 0, avisos };
    }

    let chegada = l.chegada;
    if (chegada && chegada > DATA_MAXIMA) {
      avisos.push(`data de chegada inválida (${chegada}): não gravada`);
      chegada = null;
    }
    let pagamento = l.pagamento;
    if (pagamento && pagamento > DATA_MAXIMA) {
      avisos.push(`data de pagamento inválida (${pagamento}): não gravada`);
      pagamento = null;
    }
    const status = normalizar(l.status);
    if (!chegada && status !== "aguardando pagamento") avisos.push("sem data de chegada");
    if (!pagamento) avisos.push("sem data de pagamento");

    const prioridade = l.prioridade ? PRIORIDADE[normalizar(l.prioridade)] : undefined;
    const statusLegivel = l.status.trim().replace(/\s+/g, " ");

    const comum = {
      notes: `Planilha dos times (${dataPlanilha}): ${statusLegivel} · PO ${l.po.trim()} · linha ${l.linha}`.slice(0, 2000),
      sourceValue: saldoBi,
      nextAction: statusLegivel.slice(0, 80),
      ...(prioridade ? { priority: prioridade } : {}),
      ...(status === "aguardando pagamento" ? { physicalArrival: true } : {}),
      targets: alvo.map((c) => ({ commitmentKey: c.commitmentKey, sourceValue: c.sourceValue })),
    };
    const chamadas: RcCurationUpsertRequest[] = [];
    if (pagamento) {
      // modo DECISÃO: a API define o status e uma entrega provisória (pagamento − 30 dias)
      chamadas.push({ ...comum, estimatedDeliveryDate: null, poStatus: "NO_VISIBILITY", exerciseYear: EXERCICIO, forecastPaymentDate: pagamento });
    }
    if (chegada || !pagamento) {
      // modo OPERACIONAL: grava a chegada informada pelo time (sem mexer na decisão)
      // o status só vai quando não houve a chamada de decisão (linha nova exige status)
      chamadas.push({
        ...comum,
        estimatedDeliveryDate: chegada,
        ...(pagamento ? {} : { poStatus: derivarPoStatus(chegada, EXERCICIO) }),
      } as RcCurationUpsertRequest);
    }
    return {
      linha: l.linha,
      rc: l.rc,
      projeto: l.projeto,
      chamadas,
      chaves: comum.targets.map((t) => t.commitmentKey),
      chegada,
      pagamento,
      saldoBi,
      avisos,
    };
  });
}
