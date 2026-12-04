import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { InfoTooltip } from "../../components/ui/primitives";
import { cn } from "../../lib/utils";
import { fmtBRL } from "../../lib/format";
import { aplicarMascaraData, isoParaMascara, mascaraParaIso } from "./dateMask";
import type {
  CommitmentCuration,
  CommitmentView,
  CurationUpsertRequest,
  NonOccurrenceReason,
  RcCurationUpsertRequest,
  RcCurationUpsertResponse,
  RcView,
} from "./types";
import { NON_OCCURRENCE_REASONS } from "./types";
import { buildClassificationPayload, type OperationalRow } from "./operational";
import { ENUM_LABELS, type Estado } from "./OperationalTable";
import { fornecedorDoCompromisso, fornecedoresDaRc } from "./suppliers";
import { COMMITMENT_TABLE_WIDTH, CommitmentColGroup, OverflowText } from "./tableLayout";
import { useOverflowTitle } from "./useOverflowTitle";

const ESTADOS: Estado[] = ["CAIXA_26", "EM_RISCO", "CAIXA_27", "NAO_OCORRE"];

const ESTADO_BADGE: Record<Estado, string> = {
  CAIXA_26: "bg-emerald-700 text-white",
  EM_RISCO: "bg-amber-700 text-white",
  CAIXA_27: "bg-sky-700 text-white",
  NAO_OCORRE: "bg-red-700 text-white",
};

const MOTIVOS = NON_OCCURRENCE_REASONS.filter((motivo) => motivo !== "LEGADO");

function rotuloEstado(estado: Estado, exerciseYear: number): string {
  if (estado === "CAIXA_26") return `Caixa ${String(exerciseYear).slice(2)}`;
  if (estado === "CAIXA_27") return `Caixa ${String(exerciseYear + 1).slice(2)}`;
  return estado === "EM_RISCO" ? "Em risco" : "Não ocorre";
}

type DecisaoPayload = Omit<CurationUpsertRequest, "sourceValue">;

/** Salvar nota nunca altera a classificação: a API grava só a coluna notes. */
type NotaPayload = { exerciseYear: number; notes: string | null };

/** Volta a linha a "não classificada". Sem campos legados: a API grava em modo DECISAO. */
function payloadLimparDecisao(exerciseYear: number): DecisaoPayload {
  return {
    exerciseYear,
    cashForecast: null,
    nonOccurrenceReason: null,
    forecastPaymentDate: null,
    confidence: null,
    paymentExceptionReason: null,
  };
}

function motivoGravado(cur: CommitmentCuration | null | undefined): NonOccurrenceReason | null {
  const motivo = cur?.nonOccurrenceReason ?? null;
  return motivo === "LEGADO" ? null : motivo;
}

/** Regrava a decisão exibida (ao salvar nota, revisar ou atualizar valor) sem confirmar uma sugestão. */
function payloadManterDecisao(row: OperationalRow, cur: CommitmentCuration | null | undefined, exerciseYear: number): DecisaoPayload {
  if (!row.isClassificationConfirmed) return payloadLimparDecisao(exerciseYear);
  if (row.classification === "NAO_OCORRE") {
    return buildClassificationPayload(row, "NAO_OCORRE", { motivo: motivoGravado(cur) }, exerciseYear);
  }
  return buildClassificationPayload(
    row,
    row.classification,
    { dataPagamento: row.forecastPaymentDate, justificativa: cur?.paymentExceptionReason ?? null },
    exerciseYear
  );
}

function mensagemDe(e: unknown): string {
  return e instanceof Error ? e.message : "Não foi possível salvar.";
}

/** Só campos de texto seguram a re-sincronização; seletor e botões não. */
function digitandoNaLinha(linha: HTMLTableRowElement | null): boolean {
  const ativo = document.activeElement;
  return ativo instanceof HTMLInputElement && (linha?.contains(ativo) ?? false);
}

function MotivosNaoOcorre({ onEscolher, onCancelar }: { onEscolher: (motivo: NonOccurrenceReason) => void; onCancelar: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Motivo de não ocorre"
      className="absolute right-0 top-full z-20 mt-1 w-40 rounded border border-border bg-card p-1 text-left shadow-lg"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancelar();
      }}
    >
      <div className="px-1 pb-1 text-[10px] text-text-muted">Motivo (obrigatório)</div>
      {MOTIVOS.map((motivo, i) => (
        <button
          key={motivo}
          type="button"
          autoFocus={i === 0}
          className="block w-full rounded px-1.5 py-1 text-left text-[11px] text-text hover:bg-muted"
          onClick={() => onEscolher(motivo)}
        >
          {ENUM_LABELS[motivo] ?? motivo}
        </button>
      ))}
      <button type="button" className="mt-1 block w-full px-1.5 py-0.5 text-left text-[10px] text-text-muted hover:text-text" onClick={onCancelar}>
        Cancelar
      </button>
    </div>
  );
}

const HETEROGENEITY_LABEL: Record<string, string> = {
  multiplos_projetos: "múltiplos projetos",
  multiplas_ocs: "múltiplas OCs",
  multiplos_fornecedores: "múltiplos fornecedores",
  status_divergente: "status divergente",
  datas_divergentes: "datas divergentes",
  divide_exercicio: "cruza o exercício",
};

/** dataMasked = pagamento previsto (forecastPaymentDate); a entrega é só informativa. */
interface Draft {
  dataMasked: string;
  nota: string;
}

function draftInicial(pagamento: string | null | undefined, cur: CommitmentCuration | null): Draft {
  return {
    dataMasked: isoParaMascara(pagamento ?? null),
    nota: cur?.notes ?? "",
  };
}

function draftsIguais(a: Draft, b: Draft): boolean {
  return a.dataMasked === b.dataMasked && a.nota === b.nota;
}

export function precisaAtencao(rc: RcView): boolean {
  return rc.commitments.some((c) => !c.isCurated || c.requiresReview || c.isStale);
}

interface RcRowProps {
  rcView: RcView;
  /** Mesma leitura da aba Operacional (readDecision + classificationFromDecision). */
  operacional?: OperationalRow;
  isSavingRc: boolean;
  errorRc: string | null;
  isSavingChave: (chave: string) => boolean;
  erroDaChave: (chave: string) => string | null;
  onSalvarRc: (rc: string, payload: RcCurationUpsertRequest) => Promise<RcCurationUpsertResponse | null>;
  onSalvarChave: (chave: string, payload: CurationUpsertRequest) => Promise<boolean>;
  onEnterProximaRc: (rcAtual: string) => void;
  exerciseYear: number;
}

export function RcRow({
  rcView,
  operacional,
  isSavingRc,
  errorRc,
  isSavingChave,
  erroDaChave,
  onSalvarRc,
  onSalvarChave,
  onEnterProximaRc,
  exerciseYear,
}: RcRowProps) {
  const linhaRef = useRef<HTMLTableRowElement>(null);
  const dataInputRef = useRef<HTMLInputElement>(null);
  const calendarInputRef = useRef<HTMLInputElement>(null);
  const [expandido, setExpandido] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftInicial(operacional?.forecastPaymentDate, rcView.effectiveCuration));
  const [preservadas, setPreservadas] = useState<number | null>(null);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const [escolhendoMotivo, setEscolhendoMotivo] = useState(false);
  const salvoRef = useRef<Draft>(draft);

  // Re-sincroniza o rascunho com o servidor quando o gestor não está digitando na linha
  // (evita apagar o que ele digita enquanto o refetch acontece).
  useEffect(() => {
    if (!digitandoNaLinha(linhaRef.current)) {
      const novo = draftInicial(operacional?.forecastPaymentDate, rcView.effectiveCuration);
      setDraft(novo);
      salvoRef.current = novo;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rcView.effectiveCuration?.updatedAt, rcView.hasMixedCuration, operacional?.forecastPaymentDate]);

  useEffect(() => {
    if (preservadas === null) return;
    const timer = setTimeout(() => setPreservadas(null), 5000);
    return () => clearTimeout(timer);
  }, [preservadas]);

  const temFilhosVisiveis = rcView.isHeterogeneous;
  const requerRevisao = rcView.commitments.some((c) => c.requiresReview);
  const chaveUnica = rcView.commitments.length === 1 ? rcView.commitments[0].commitmentKey : null;
  const estado = operacional?.classification ?? null;
  const confirmado = operacional?.isClassificationConfirmed ?? false;
  const naoOcorre = confirmado && estado === "NAO_OCORRE";
  const justificativaAtual = rcView.effectiveCuration?.paymentExceptionReason ?? null;

  /** Sempre modo DECISAO (nunca envia poStatus/estimatedDeliveryDate). */
  async function gravar(montar: () => DecisaoPayload | NotaPayload): Promise<boolean> {
    let payload: DecisaoPayload | NotaPayload;
    try {
      payload = montar();
    } catch (e) {
      setErroLocal(mensagemDe(e));
      return false;
    }
    setErroLocal(null);
    if (chaveUnica) {
      return onSalvarChave(chaveUnica, { ...payload, sourceValue: rcView.commitments[0].sourceValue });
    }
    const resposta = await onSalvarRc(rcView.rc, {
      ...payload,
      sourceValue: rcView.totalValue,
      targets: rcView.commitments.map((c) => ({ commitmentKey: c.commitmentKey, sourceValue: c.sourceValue })),
    });
    if (resposta && resposta.preserved.length > 0) setPreservadas(resposta.preserved.length);
    return resposta !== null;
  }

  async function salvarSeMudou() {
    if (!operacional || draftsIguais(draft, salvoRef.current)) return;

    let iso: string | null = null;
    if (draft.dataMasked !== "") {
      iso = mascaraParaIso(draft.dataMasked);
      if (iso === null) return; // data incompleta/ inválida — não grava ainda
    }

    const antes = { ...salvoRef.current };
    const dataMudou = draft.dataMasked !== antes.dataMasked;
    const atual = draft;
    const row = operacional;
    const ok = await gravar((): DecisaoPayload | NotaPayload => {
      // Data nova confirma a classificação exibida (sugerida ou não); o ano nunca é trocado pela data.
      if (!dataMudou) return { exerciseYear, notes: atual.nota || null };
      const base = buildClassificationPayload(row, row.classification, { dataPagamento: iso, justificativa: justificativaAtual }, exerciseYear);
      return { ...base, ...(iso === null ? { forecastPaymentDate: null } : {}), notes: atual.nota || null };
    });
    if (!ok) {
      setDraft(antes);
      salvoRef.current = antes;
      if (dataMudou) dataInputRef.current?.focus();
      return;
    }
    salvoRef.current = atual;
  }

  function aoTeclarEnter() {
    void salvarSeMudou();
    onEnterProximaRc(rcView.rc);
  }

  async function escolherEstado(novo: Estado) {
    if (!operacional) return;
    if (novo === "NAO_OCORRE") {
      setEscolhendoMotivo(true);
      return;
    }
    const row = operacional;
    const ok = await gravar(() => ({
      ...buildClassificationPayload(row, novo, { dataPagamento: row.forecastPaymentDate, justificativa: justificativaAtual }, exerciseYear),
      notes: draft.nota || null,
    }));
    if (!ok) dataInputRef.current?.focus();
  }

  async function escolherMotivo(motivo: NonOccurrenceReason) {
    if (!operacional) return;
    const row = operacional;
    const ok = await gravar(() => ({
      ...buildClassificationPayload(row, "NAO_OCORRE", { motivo }, exerciseYear),
      notes: draft.nota || null,
    }));
    if (ok) setEscolhendoMotivo(false);
  }

  function reverter() {
    void gravar(() => ({ ...payloadLimparDecisao(exerciseYear), notes: draft.nota || null }));
  }

  function atualizarValor() {
    if (!operacional) return;
    const row = operacional;
    const cur = rcView.commitments[0].curation;
    void gravar(() => ({ ...payloadManterDecisao(row, cur, exerciseYear), notes: cur?.notes ?? null }));
  }

  function abrirCalendario() {
    const input = calendarInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") input.showPicker();
    else input.click();
  }

  const salvando = chaveUnica ? isSavingChave(chaveUnica) : isSavingRc;
  const erro = erroLocal ?? (chaveUnica ? erroDaChave(chaveUnica) : errorRc);
  const fornecedores = fornecedoresDaRc(rcView);
  const fornecedor = fornecedores.length === 1 ? fornecedores[0] : `${fornecedores.length} fornecedores`;
  const quantidade = rcView.commitments.reduce((total, commitment) => total + commitment.lineCount, 0);
  const ordensCompra = Array.from(new Set(rcView.commitments.map((commitment) => commitment.oc)));
  const statusesCompromisso = Array.from(new Set(rcView.commitments.map((commitment) => commitment.systemStatus).filter(Boolean)));
  const descricoes = Array.from(new Set(rcView.commitments.map((commitment) => commitment.requestDescription?.trim()).filter((value): value is string => Boolean(value))));
  const ordemCompra = ordensCompra.length === 1 ? (ordensCompra[0] === "PENDING" ? "—" : ordensCompra[0]) : `${ordensCompra.length} OCs`;
  const statusCompromisso = statusesCompromisso.length <= 1 ? (statusesCompromisso[0] ?? "—") : `${statusesCompromisso.length} status`;
  const entrega = rcView.effectiveCuration?.estimatedDeliveryDate ?? null;
  const entregaFormatada = entrega ? isoParaMascara(entrega) : "—";
  const sugestaoPagamento = operacional?.suggestedPaymentDate ? isoParaMascara(operacional.suggestedPaymentDate) : null;
  const edicaoBloqueada = !operacional;
  const noteOverflow = useOverflowTitle<HTMLInputElement>(draft.nota);
  const resumoRc = [rcView.rc, ...rcView.heterogeneityReasons.map((reason) => HETEROGENEITY_LABEL[reason] ?? reason)].join(" · ");

  return (
    <>
      <tr
        ref={linhaRef}
        data-rc-key={rcView.rc}
        className={cn("commitment-data-row border-b border-border/60 text-xs", requerRevisao && "commitment-review-row")}
      >
        <td className="py-1.5 pr-2">
          <OverflowText text={resumoRc} className="flex items-center gap-1">
            {temFilhosVisiveis ? (
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setExpandido((v) => !v)}
                className="text-text-muted hover:text-text shrink-0"
                aria-label={expandido ? "Recolher RC" : "Expandir RC"}
                aria-expanded={expandido}
              >
                {expandido ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
            ) : (
              <span className="w-[13px] shrink-0" />
            )}
            <span className="font-mono">{rcView.rc}</span>
            {descricoes.length > 0 && (
              <span title={descricoes.join("\n")}>
                <InfoTooltip text={descricoes.join("\n")} />
              </span>
            )}
            {requerRevisao && <span className="text-[10px] font-bold text-risk-revisao">revisar</span>}
            {temFilhosVisiveis && rcView.heterogeneityReasons.length > 0 && (
              <span className="text-[10px] text-text-faint">
              {rcView.heterogeneityReasons.map((r) => HETEROGENEITY_LABEL[r] ?? r).join(", ")}
              </span>
            )}
          </OverflowText>
        </td>
        <td className="py-1.5 pr-2">
          <OverflowText text={fornecedores.join("\n")}>{fornecedor}</OverflowText>
        </td>
        <td className="py-1.5 pr-2">
          <OverflowText text={ordensCompra.join("\n")}>{ordemCompra}</OverflowText>
        </td>
        <td className="py-1.5 pr-2">
          <OverflowText text={statusesCompromisso.join("\n") || "—"}>{statusCompromisso}</OverflowText>
        </td>
        <td className="py-1.5 pr-2 text-right"><OverflowText text={fmtBRL(rcView.totalValue)}>{fmtBRL(rcView.totalValue)}</OverflowText></td>
        <td className="py-1.5 pr-2 text-right"><OverflowText text={String(quantidade)}>{quantidade}</OverflowText></td>
        <td className="py-1.5 pr-2 text-text-muted">
          <OverflowText text={`Entrega (informativa): ${entregaFormatada}`}>{entregaFormatada}</OverflowText>
        </td>
        <td className="py-1.5 pr-2">
          <div className="relative">
            <input
              ref={dataInputRef}
              data-role="date-input"
              type="text"
              inputMode="numeric"
              aria-label={`Pagamento previsto da RC ${rcView.rc}`}
              placeholder={sugestaoPagamento ?? "dd/mm/aa"}
              disabled={edicaoBloqueada || naoOcorre}
              value={draft.dataMasked}
              onChange={(e) => setDraft((prev) => ({ ...prev, dataMasked: aplicarMascaraData(e.target.value) }))}
              onBlur={() => void salvarSeMudou()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  aoTeclarEnter();
                }
              }}
              className={cn(
                "w-[72px] rounded border border-border bg-card px-1.5 py-1 text-text placeholder:text-text-faint focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50",
                draft.dataMasked !== "" && mascaraParaIso(draft.dataMasked) === null && draft.dataMasked.length === 8 && "border-risk-critico"
              )}
              title={naoOcorre ? "Não ocorre: sem data de pagamento." : sugestaoPagamento ? `Sugerido: ${sugestaoPagamento}` : undefined}
            />
            <button
              type="button"
              disabled={edicaoBloqueada || naoOcorre}
              className="ml-1 text-text-muted hover:text-text disabled:opacity-50"
              aria-label="Abrir calendário"
              onClick={abrirCalendario}
            >
              <Calendar size={14} />
            </button>
            <input
              ref={calendarInputRef}
              type="date"
              tabIndex={-1}
              aria-hidden="true"
              className="absolute h-0 w-0 opacity-0"
              value={mascaraParaIso(draft.dataMasked) ?? ""}
              onChange={(e) => setDraft((prev) => ({ ...prev, dataMasked: isoParaMascara(e.target.value) }))}
              onBlur={() => void salvarSeMudou()}
            />
            {confirmado && justificativaAtual && (
              <div className="mt-0.5 text-[9px] text-amber-600" title={justificativaAtual}>
                exceção
              </div>
            )}
          </div>
        </td>
        <td className="py-1.5 pr-2">
          <div className="relative">
            <select
              aria-label={`Previsão de caixa da RC ${rcView.rc}`}
              disabled={edicaoBloqueada || salvando}
              value={confirmado && estado ? estado : ""}
              onChange={(e) => {
                const novo = ESTADOS.find((opcao) => opcao === e.target.value);
                if (novo) void escolherEstado(novo);
              }}
              title={edicaoBloqueada ? "RC sem leitura operacional; não é possível classificar." : confirmado ? undefined : "Sugestão; escolha um estado para confirmar."}
              className={cn(
                "w-full rounded px-1 py-1 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-60",
                confirmado && estado ? ESTADO_BADGE[estado] : "border border-dashed border-border bg-card text-text-muted"
              )}
            >
              {!(confirmado && estado) && (
                <option value="" disabled>
                  {estado ? `${rotuloEstado(estado, exerciseYear)} · sugerido` : "—"}
                </option>
              )}
              {ESTADOS.map((opcao) => (
                <option key={opcao} value={opcao}>
                  {rotuloEstado(opcao, exerciseYear)}
                </option>
              ))}
            </select>
            {escolhendoMotivo && (
              <MotivosNaoOcorre onEscolher={(motivo) => void escolherMotivo(motivo)} onCancelar={() => setEscolhendoMotivo(false)} />
            )}
          </div>
        </td>
        <td className="py-1.5 pr-2">
          <input
            ref={noteOverflow.ref}
            type="text"
            maxLength={2000}
            placeholder="nota"
            disabled={edicaoBloqueada}
            value={draft.nota}
            onChange={(e) => setDraft((prev) => ({ ...prev, nota: e.target.value }))}
            onBlur={() => void salvarSeMudou()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                aoTeclarEnter();
              }
            }}
            title={noteOverflow.title}
            className="w-full min-w-[90px] rounded border border-border bg-card px-1.5 py-1 text-text focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          />
        </td>
        <td className="py-1.5 pr-1">
          <OverflowText text={confirmado ? "reverter: limpar a decisão" : ""} className="flex items-center">
            {confirmado && (
              <button
                type="button"
                disabled={salvando}
                onClick={reverter}
                title="Limpar a decisão; a linha volta a não classificada."
                className="mr-2 whitespace-nowrap text-[10px] text-text-muted hover:text-text"
              >
                reverter
              </button>
            )}
            {salvando && <Loader2 size={12} className="shrink-0 animate-spin text-text-faint" aria-label="Salvando…" />}
            {!salvando && erro && (
              <span className="text-risk-critico" title={erro}>
                !
              </span>
            )}
            {!salvando && !erro && preservadas !== null && (
              <span className="text-[10px] text-text-faint whitespace-nowrap">{preservadas} preservada(s)</span>
            )}
          </OverflowText>
        </td>
      </tr>

      {chaveUnica && rcView.commitments[0].isStale && (
        <tr className="commitment-message-row text-[10px] text-risk-medio">
          <td colSpan={11} className="pb-1.5 pl-6">
            valor mudou: {fmtBRL(rcView.commitments[0].curation?.sourceValueAtCuration)} → {fmtBRL(rcView.commitments[0].sourceValue)}
            {" · "}
            <button type="button" className="underline disabled:opacity-50" disabled={edicaoBloqueada || salvando} onClick={atualizarValor}>
              atualizar valor
            </button>
          </td>
        </tr>
      )}

      {expandido && temFilhosVisiveis && (
        <tr className="commitment-detail-row">
          <td colSpan={11} className="pb-2">
            <div className="st-detail">
              <table className="commitment-child-table commitment-grid table-fixed border-collapse text-[11px]" style={{ width: COMMITMENT_TABLE_WIDTH }}>
                <CommitmentColGroup />
                <tbody>
                  {rcView.commitments.map((c) => (
                    <ChildRow
                      key={c.commitmentKey}
                      view={c}
                      operacional={operacional}
                      exerciseYear={exerciseYear}
                      onSalvarChave={onSalvarChave}
                      isSaving={isSavingChave(c.commitmentKey)}
                      erro={erroDaChave(c.commitmentKey)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function ChildRow({
  view,
  operacional,
  exerciseYear,
  onSalvarChave,
  isSaving,
  erro,
}: {
  view: CommitmentView;
  operacional: OperationalRow | undefined;
  exerciseYear: number;
  onSalvarChave: (chave: string, payload: CurationUpsertRequest) => Promise<boolean>;
  isSaving: boolean;
  erro: string | null;
}) {
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const [escolhendoMotivo, setEscolhendoMotivo] = useState(false);
  const cur = view.curation;
  const proprioNaoOcorre = cur?.cashForecast === "NAO_OCORRE";

  /** Grava só a chave do filho, sempre em modo DECISAO. */
  async function gravar(montar: (row: OperationalRow) => DecisaoPayload): Promise<boolean> {
    if (!operacional) return false;
    let payload: DecisaoPayload;
    try {
      payload = montar(operacional);
    } catch (e) {
      setErroLocal(mensagemDe(e));
      return false;
    }
    setErroLocal(null);
    return onSalvarChave(view.commitmentKey, { ...payload, notes: cur?.notes ?? null, sourceValue: view.sourceValue });
  }

  async function escolherMotivo(motivo: NonOccurrenceReason) {
    const ok = await gravar((row) => buildClassificationPayload(row, "NAO_OCORRE", { motivo }, exerciseYear));
    if (ok) setEscolhendoMotivo(false);
  }

  function reverter() {
    void gravar(() => payloadLimparDecisao(exerciseYear));
  }

  function revisar() {
    void gravar((row) =>
      proprioNaoOcorre
        ? buildClassificationPayload(row, "NAO_OCORRE", { motivo: motivoGravado(cur) }, exerciseYear)
        : payloadManterDecisao(row, cur, exerciseYear)
    );
  }

  const fornecedor = fornecedorDoCompromisso(view);
  const ordemCompra = view.oc === "PENDING" ? "—" : view.oc;
  const statusCompromisso = view.systemStatus || "—";
  const entrega = cur?.estimatedDeliveryDate ? isoParaMascara(cur.estimatedDeliveryDate) : "—";
  const pagamento = !proprioNaoOcorre && view.expectedPaymentDate ? isoParaMascara(view.expectedPaymentDate) : "—";
  const estadoFilho: Estado | null = proprioNaoOcorre ? "NAO_OCORRE" : operacional?.classification ?? null;
  const confirmadoFilho = proprioNaoOcorre || (operacional?.isClassificationConfirmed ?? false);
  const rotulo = estadoFilho ? rotuloEstado(estadoFilho, exerciseYear) : "—";
  const origemCuradoria = view.curation?.curationLevel === "KEY" ? "própria" : "herdada da RC";
  const erroExibido = erroLocal ?? erro;
  const acaoNaoOcorre = proprioNaoOcorre ? "reverter" : "não ocorre";

  return (
    <tr className={cn("commitment-child-row border-b border-border/40", view.requiresReview && "commitment-review-row")}>
      <td className="py-1 pr-2 text-text-muted">
        <OverflowText text={`PPM ${view.projectId}`}>PPM {view.projectId}</OverflowText>
      </td>
      <td className="py-1 pr-2 text-text-muted"><OverflowText text={fornecedor}>{fornecedor}</OverflowText></td>
      <td className="py-1 pr-2 text-text-muted"><OverflowText text={ordemCompra}>{ordemCompra}</OverflowText></td>
      <td className="py-1 pr-2 text-text-muted"><OverflowText text={statusCompromisso}>{statusCompromisso}</OverflowText></td>
      <td className="py-1 pr-2 text-right"><OverflowText text={fmtBRL(view.sourceValue)}>{fmtBRL(view.sourceValue)}</OverflowText></td>
      <td className="py-1 pr-2 text-right"><OverflowText text={String(view.lineCount)}>{view.lineCount}</OverflowText></td>
      <td className="py-1 pr-2 text-text-muted">
        <OverflowText text={`Entrega (informativa): ${entrega}`}>{entrega}</OverflowText>
      </td>
      <td className="py-1 pr-2 text-text-muted">
        <OverflowText text={pagamento}>{pagamento}</OverflowText>
      </td>
      <td className="py-1 pr-2">
        <OverflowText text={proprioNaoOcorre ? rotulo : `${rotulo} (classificação da RC)`}>
          {estadoFilho && confirmadoFilho ? (
            <span className={cn("inline-flex rounded px-1 py-0.5 font-semibold", ESTADO_BADGE[estadoFilho])}>{rotulo}</span>
          ) : estadoFilho ? (
            <span className="inline-flex rounded border border-dashed border-border px-1 py-0.5 text-text-muted">{rotulo} · sugerido</span>
          ) : (
            "—"
          )}
        </OverflowText>
      </td>
      <td className="py-1 pr-2">
        <OverflowText text={view.isStale ? `${origemCuradoria}; valor mudou: ${fmtBRL(view.curation?.sourceValueAtCuration)} → ${fmtBRL(view.sourceValue)}` : origemCuradoria}>
          <span className="text-[10px] text-text-faint">{origemCuradoria}</span>
        {view.isStale && (
          <span className="ml-1 text-risk-medio">
            valor mudou: {fmtBRL(view.curation?.sourceValueAtCuration)} → {fmtBRL(view.sourceValue)}
          </span>
        )}
        </OverflowText>
      </td>
      <td className="py-1 pr-1">
        <div className="relative">
          <OverflowText text={`${acaoNaoOcorre}${view.requiresReview ? "; revisar" : ""}`} className="flex items-center">
            <button
              type="button"
              disabled={isSaving || !operacional}
              className="mr-2 whitespace-nowrap text-[10px] text-text-muted hover:text-text disabled:opacity-50"
              title={proprioNaoOcorre ? "Limpar a decisão deste compromisso." : "Marcar só este compromisso como não ocorre."}
              onClick={() => (proprioNaoOcorre ? reverter() : setEscolhendoMotivo(true))}
            >
              {acaoNaoOcorre}
            </button>
            {view.requiresReview && (
              <button type="button" disabled={isSaving || !operacional} className="underline text-risk-revisao disabled:opacity-50" onClick={revisar}>
                revisar
              </button>
            )}
            {isSaving && <Loader2 size={11} className="ml-1 shrink-0 animate-spin text-text-faint" />}
            {erroExibido && (
              <span className="text-risk-critico ml-1" title={erroExibido}>
                !
              </span>
            )}
          </OverflowText>
          {escolhendoMotivo && (
            <MotivosNaoOcorre onEscolher={(motivo) => void escolherMotivo(motivo)} onCancelar={() => setEscolhendoMotivo(false)} />
          )}
        </div>
      </td>
    </tr>
  );
}
