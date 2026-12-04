import { useMemo, useState, useRef, useEffect } from "react";
import { buildOperationalRows, buildPipelineCounters, ehNaoConfirmada, ehPagamentoParcial, STAGE_LABELS, suggestClassification, buildClassificationPayload, dataCoerenteComEstado, rotuloEstado } from "./operational";
import { effectiveCriticality, buildRadarSummary, buildDeltaCaixa } from "./executive";
import { buildFechamento } from "../../domain/fechamento";
import { ordenarLinhas, proximaOrdem, type ChaveOrdemOperacional, type OrdemOperacional } from "./ordenacaoOperacional";
import { buildStageCounters, buildDirectorateBreakdown, displayStage, DISPLAY_STAGE_LABELS, directorateOf, buildPaymentRows, type DisplayStage } from "./esteira";
import type { OperationalRow } from "./operational";
import type { ProjetoBase } from "../../types";
import { OPERATIONAL_TABLE_WIDTH, OperationalColGroup } from "./tableLayout";
import { ScrollTable } from "../../components/ui/ScrollTable";
import type { CommitmentSourceBundle, CurationMap, RcCurationUpsertRequest, RcCurationUpsertResponse, NonOccurrenceReason } from "./types";
import { NON_OCCURRENCE_REASONS } from "./types";
import { fmtBRL, fmtNumber } from "../../lib/format";
import { Star, Edit2, ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

interface Props {
  bundle: CommitmentSourceBundle;
  curationMap: CurationMap;
  referenceDateStr: string;
  allowedRcs: Set<string>;
  /** RCs em pagamento que passam nos filtros da página (muitas não têm compromisso aberto, então não estão em allowedRcs) */
  allowedPaymentRcs?: Set<string>;
  salvarRc: (rc: string, payload: RcCurationUpsertRequest) => Promise<RcCurationUpsertResponse | null>;
  erroDe: (chave: string) => string | null;
  lista: ProjetoBase[];
  /** Busca por texto ativa (RC, fornecedor, descrição): o recorte deixa de ser de projetos inteiros. */
  buscaAtiva?: boolean;
}

export const ENUM_LABELS: Record<string, string> = {
  CANCELAR: "Cancelar", REDUZIR: "Reduzir", TROCAR_FORNECEDOR: "Trocar fornecedor", ENCERRAR_SALDO: "Encerrar saldo",
};

/** Largura da coluna Crit. (OperationalColGroup), usada para fixar a coluna RC logo após ela. */
const RC_STICKY_LEFT = 40;
export type Estado = "CAIXA_26" | "EM_RISCO" | "CAIXA_27" | "NAO_OCORRE";
const PAYMENT_ROW_BG = "color-mix(in srgb, var(--color-card-alt) 40%, var(--color-card))";

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return d && m && y ? `${d}/${m}/${y.slice(2)}` : iso;
}

/** Etapas da esteira agrupadas pela diretoria dona da etapa (mesma divisão do "Gargalo por diretoria"). */
const GRUPOS_ESTEIRA: Array<{ diretoria: string; cor: string; etapas: DisplayStage[] }> = [
  { diretoria: "Tecnologia", cor: "bg-info", etapas: ["A_EMITIR", "RC_APROVACAO"] },
  { diretoria: "Suprimentos", cor: "bg-warn", etapas: ["NEGOCIACAO", "OC_APROVACAO", "AGUARDANDO"] },
  { diretoria: "Contas a Pagar", cor: "bg-ok", etapas: ["EM_PAGAMENTO"] },
];

function TituloGrupo({ cor, children }: { cor?: string; children: string }) {
  return (
    <div className="flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.06em] text-text-muted">
      {cor && <span aria-hidden className={`h-2 w-2 rounded-full ${cor}`} />}
      {children}
    </div>
  );
}

/** Cartão dos contadores: rótulo, valor em destaque e detalhe. Com onClick vira filtro da lista. */
function CartaoContador({ titulo, valor, detalhe, dica, selecionado = false, tracejado = false, onClick }: {
  titulo: string;
  valor: string;
  detalhe: string;
  dica?: string;
  selecionado?: boolean;
  tracejado?: boolean;
  onClick?: () => void;
}) {
  const base = `flex h-full min-w-0 flex-col gap-0.5 rounded border px-3 py-2 text-left text-xs transition-colors ${tracejado ? "border-dashed" : ""}`;
  const conteudo = (
    <>
      <span className={`truncate font-semibold ${selecionado ? "" : "text-text-muted"}`} title={titulo}>{titulo}</span>
      <span className="truncate text-sm font-bold tabular-nums">{valor}</span>
      <span className={`truncate text-[10px] ${selecionado ? "" : "text-text-faint"}`} title={detalhe}>{detalhe}</span>
    </>
  );
  if (!onClick) {
    return <div title={dica} className={`${base} border-border bg-card-alt/40 text-text`}>{conteudo}</div>;
  }
  return (
    <button
      type="button"
      title={dica}
      aria-pressed={selecionado}
      onClick={onClick}
      className={`${base} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
        selecionado ? "border-accent bg-accent text-accent-fg" : "border-border bg-card text-text hover:border-text-muted"
      }`}
    >
      {conteudo}
    </button>
  );
}

/** Linha "Em pagamento" (NF a pagar): somente leitura, sem classificação nem criticidade. */
function PaymentRowReadOnly({ row }: { row: OperationalRow }) {
  return (
    <tr className="bg-card-alt/40">
      <td className="st-sticky-col p-2 w-8 text-center align-middle" style={{ left: 0, background: PAYMENT_ROW_BG }}><div className="w-2.5 h-2.5 rounded-full mx-auto bg-muted-foreground/40" title="Em pagamento: sem criticidade" /></td>
      <td className="st-sticky-col st-sticky-edge p-2 whitespace-nowrap font-semibold" style={{ left: RC_STICKY_LEFT, background: PAYMENT_ROW_BG }}>{row.rc}</td>
      <td className="p-2 min-w-0">
        <div className="font-medium text-text truncate" title={row.projectName}>{row.projectName || "-"}</div>
        <div className="text-text-muted text-[11px] truncate" title={row.supplier}>{row.supplier || "-"}</div>
      </td>
      <td className="p-2 text-right font-medium whitespace-nowrap">{fmtBRL(row.value)}</td>
      <td className="p-2">
        <div className="block max-w-full truncate whitespace-nowrap font-medium px-2 py-0.5 rounded bg-ok/15 text-ok">{DISPLAY_STAGE_LABELS.EM_PAGAMENTO}</div>
        <div className="mt-0.5 text-[11px] text-text-muted truncate">Contas a Pagar</div>
      </td>
      <td className="p-2 text-right whitespace-nowrap">—</td>
      <td className="p-2 whitespace-nowrap text-xs" title="Data de pagamento da NF">{row.forecastPaymentDate ? `${fmtDate(row.forecastPaymentDate)} · pgto` : "—"}</td>
      <td className="p-2 text-text-muted">—</td>
      <td className="p-2 text-[11px] text-text-muted">Caixa 26 · NF lançada</td>
    </tr>
  );
}

function RcRowOperational({ row, exerciseYear, bundle, referenceDateStr, salvarRc, erroDe }: { row: OperationalRow, exerciseYear: number, bundle: CommitmentSourceBundle, referenceDateStr: string, salvarRc: Props["salvarRc"], erroDe: Props["erroDe"] }) {
  const [editingPayment, setEditingPayment] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [excecaoEstado, setExcecaoEstado] = useState<Estado | null>(null);
  const [justificativa, setJustificativa] = useState("");
  const [editingAction, setEditingAction] = useState<boolean>(false);
  const [actionVal, setActionVal] = useState(row.nextAction || "");
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [critPopoverOpen, setCritPopoverOpen] = useState(false);
  const critMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!critPopoverOpen) return;
    const fechar = (e: MouseEvent) => {
      if (critMenuRef.current && !critMenuRef.current.parentElement?.contains(e.target as Node)) setCritPopoverOpen(false);
    };
    document.addEventListener("mousedown", fechar);
    return () => document.removeEventListener("mousedown", fechar);
  }, [critPopoverOpen]);
  const actionInputRef = useRef<HTMLInputElement>(null);
  const paymentInputRef = useRef<HTMLInputElement>(null);

  const rcCommitments = bundle.commitments.filter(c => c.rc === row.rc);
  const targets = rcCommitments.map(c => ({ commitmentKey: c.commitmentKey, sourceValue: c.sourceValue }));
  
  const suggestedClass = suggestClassification(row, exerciseYear);
  const paymentExceptionReason = row.effectiveCuration?.paymentExceptionReason ?? null;
  
  let currentClass: Estado | null = null;
  if (row.forecast === "NAO_OCORRE") currentClass = "NAO_OCORRE";
  else if (row.forecast === "CAIXA_PROXIMO_EXERCICIO") currentClass = "CAIXA_27";
  else if (row.confidence === "INCERTO") currentClass = "EM_RISCO";
  else if (row.forecast === "CAIXA_EXERCICIO") currentClass = "CAIXA_26";

  const isConfirmed = !!currentClass;
  const activeClass = currentClass || suggestedClass;
  const criticality = effectiveCriticality(row, new Date(referenceDateStr));
  const hasOverride = !!row.effectiveCuration?.criticalityOverride;
  const updatedBy = row.effectiveCuration?.criticalityUpdatedBy;
  const updatedAt = row.effectiveCuration?.criticalityUpdatedAt;

  const handleCritChange = async (val: "CRITICO" | "ATENCAO" | "NORMAL" | null) => {
    try {
      const ok = await salvarRc(row.rc, { criticalityOverride: val, targets, sourceValue: row.value } as unknown as RcCurationUpsertRequest);
      if (!ok) { alert("Não foi possível salvar a criticidade. Tente de novo."); return; }
      setCritPopoverOpen(false);
    } catch (e: any) { alert(e.message); }
  };



  useEffect(() => {
    if (editingAction && actionInputRef.current) actionInputRef.current.focus();
  }, [editingAction]);

  useEffect(() => {
    if (editingPayment !== null && paymentInputRef.current) paymentInputRef.current.focus();
  }, [editingPayment]);

  /** Grava a decisão; devolve false quando a API recusa (o erro já vai para erroDe). */
  const doSave = async (estado: Estado, options: { dataPagamento?: string | null; motivo?: NonOccurrenceReason | null; justificativa?: string | null }) => {
    const payload = buildClassificationPayload(row, estado, options, exerciseYear);
    const res = await salvarRc(row.rc, { ...payload, targets, sourceValue: row.value } as RcCurationUpsertRequest);
    return res !== null;
  };

  /** Erro de data incoerente: mostra na linha, abre o campo de data e não grava. */
  const falharData = (mensagem: string) => {
    setPaymentError(mensagem);
    setEditingPayment(row.forecastPaymentDate ?? "");
  };

  const aplicar = async (estado: Estado, motivo?: NonOccurrenceReason, justificativaDecisao?: string | null) => {
    setPaymentError(null);
    try {
      const ok = await doSave(estado, { dataPagamento: dataCoerenteComEstado(estado, row.forecastPaymentDate, exerciseYear), motivo, justificativa: justificativaDecisao ?? paymentExceptionReason });
      if (ok) {
        setPopoverOpen(false);
        setExcecaoEstado(null);
        setJustificativa("");
      }
    } catch (e) {
      falharData(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  const clicarEstado = (estado: Estado) => {
    if (estado === "NAO_OCORRE") { setPopoverOpen(!popoverOpen); return; }
    if (suggestedClass && estado !== suggestedClass) { setExcecaoEstado(estado); return; }
    aplicar(estado);
  };

  const savePayment = async () => {
    const val = editingPayment;
    if (val === null) return;
    setEditingPayment(null);
    if (val === (row.forecastPaymentDate ?? "")) { setPaymentError(null); return; }
    const estado = currentClass || suggestedClass;
    if (!estado) { falharData("Escolha a previsão de caixa antes de informar a data."); return; }
    setPaymentError(null);
    try {
      await doSave(estado, { dataPagamento: val || null, justificativa: paymentExceptionReason });
    } catch (e) {
      falharData(e instanceof Error ? e.message : "Não foi possível salvar a data.");
    }
  };

  const saveAction = async () => {
    setEditingAction(false);
    if (actionVal === (row.nextAction || "")) return;
    try {
      // só o campo operacional: não confirma a classificação sugerida
      await salvarRc(row.rc, { nextAction: actionVal.trim() || null, targets, sourceValue: row.value } as unknown as RcCurationUpsertRequest);
    } catch (e: any) { alert(e.message); }
  };

  const togglePriority = async () => {
    try {
      // só o campo operacional: não confirma a classificação sugerida
      await salvarRc(row.rc, { priority: row.priority === "ALTA" ? null : "ALTA", targets, sourceValue: row.value } as unknown as RcCurationUpsertRequest);
    } catch (e: any) { alert(e.message); }
  };

  const renderBtn = (estado: string, label: string) => {
    const isActive = activeClass === estado;
    const isSuggested = suggestedClass === estado && !isConfirmed;
    let cls = "px-1.5 py-1 text-[10px] whitespace-nowrap font-medium rounded transition-colors ";
    
    if (isActive && isConfirmed) {
      cls += "bg-accent text-accent-fg border border-accent ";
    } else if (isSuggested) {
      cls += "border border-dashed border-border bg-muted/30 text-text-muted hover:border-text-muted ";
    } else {
      cls += "bg-card border border-border text-text hover:bg-muted ";
    }

    return (
      <button 
        key={estado}
        className={cls}
        onClick={() => clicarEstado(estado as Estado)}
      >
        {label}
        {isSuggested && <span className="block text-[8px] opacity-70">Sugerido</span>}
      </button>
    );
  };

  return (
    <>
      <tr className="hover:bg-muted/50 transition-colors">
        <td className="st-sticky-col p-2 w-8 text-center align-middle relative" style={{ left: 0 }}>
          <button 
            className="p-1 rounded hover:bg-muted/50 transition-colors inline-block"
            onClick={() => setCritPopoverOpen(!critPopoverOpen)}
            title={hasOverride ? `Ajustada por ${updatedBy || "gestor"} em ${fmtDate(updatedAt)}` : "Sugestão do sistema"}
          >
            <div className={`w-2.5 h-2.5 rounded-full mx-auto ${hasOverride ? 'ring-2 ring-offset-2 ring-offset-card ring-text-muted' : ''} ${criticality === 'CRITICO' ? 'bg-crit' : criticality === 'ATENCAO' ? 'bg-warn' : 'bg-muted-foreground'}`} />
          </button>
          {critPopoverOpen && (
            <div ref={critMenuRef} className="absolute left-1 top-full mt-1 z-30 w-36 bg-card border border-border shadow-lg rounded p-1 text-left">
              <button onClick={() => handleCritChange("CRITICO")} className="block w-full text-left px-2 py-1 text-xs hover:bg-muted rounded text-crit font-medium">Crítico</button>
              <button onClick={() => handleCritChange("ATENCAO")} className="block w-full text-left px-2 py-1 text-xs hover:bg-muted rounded text-warn font-medium">Atenção</button>
              <button onClick={() => handleCritChange("NORMAL")} className="block w-full text-left px-2 py-1 text-xs hover:bg-muted rounded text-text font-medium">Normal</button>
              {hasOverride && (
                <div className="pt-1 mt-1 border-t border-border">
                  <button onClick={() => handleCritChange(null)} className="block w-full text-left px-2 py-1 text-[10px] hover:bg-muted rounded text-text-muted">Voltar à sugestão</button>
                </div>
              )}
            </div>
          )}
        </td>
        <td className="st-sticky-col st-sticky-edge p-2 whitespace-nowrap" style={{ left: RC_STICKY_LEFT }}>
          <div className="flex items-center gap-1 font-semibold">
            <button onClick={togglePriority} className={`p-0.5 rounded ${row.priority === "ALTA" ? "text-accent" : "text-text-muted hover:text-text"}`}>
              <Star size={14} className={row.priority === "ALTA" ? "fill-current" : ""} />
            </button>
            {row.rc}
          </div>
          {row.ocCount > 1 && (
            <span className="inline-block mt-1 px-1.5 py-0.5 rounded-full bg-border text-[9px] text-text-muted font-medium tracking-wide uppercase">
              {row.ocCount} OCs
            </span>
          )}
        </td>
        <td className="p-2 min-w-0">
          <div className="font-medium text-text truncate" title={row.projectName}>{row.projectName || "-"}</div>
          <div className="text-text-muted text-[11px] truncate" title={row.supplier}>{row.supplier || "-"}</div>
        </td>
        <td className="p-2 text-right font-medium whitespace-nowrap">
          {fmtBRL(row.value)}
          {(row.paidToDate ?? 0) > 0 && (
            <div className="text-[10px] font-normal text-text-muted" title="Já pago desta RC (todas as NFs), segundo o Realizado do BI. O valor acima é o saldo ainda em aberto.">
              já pago {fmtBRL(row.paidToDate)}
            </div>
          )}
        </td>
        <td className="p-2">
          <div className="block max-w-full truncate whitespace-nowrap font-medium px-2 py-0.5 rounded bg-muted text-text cursor-help" title={`Etapa interna: ${row.stage} · ${STAGE_LABELS[row.stage] ?? row.stage}\nStatus RC: ${row.tooltip.statusRc || "—"}\nStatus compromisso: ${row.tooltip.statusCompromisso || "—"}\nOC: ${row.tooltip.oc || "—"}\nComprador: ${row.tooltip.comprador || "—"}\nData prometida: ${fmtDate(row.tooltip.dataPrometida)}`}>
            {(() => { const ds = displayStage(row); return ds ? DISPLAY_STAGE_LABELS[ds] : (STAGE_LABELS[row.stage] ?? row.stage); })()}
          </div>
          <div className="mt-0.5 text-[11px] text-text-muted truncate" title={row.owner}>{row.owner || "—"}</div>
          {(row.stage === "E5" || row.stage === "E6") && (
            <div className="text-[10px] text-text-muted">Recebido</div>
          )}
        </td>
        <td className="p-2 text-right whitespace-nowrap" title={row.stage === "E4" ? "E4: dias de atraso" : "Dias na etapa"}>
          {row.daysInStage == null ? "—" : row.stage === "E4" ? (row.daysInStage < 0 ? `faltam ${-row.daysInStage}` : `${row.daysInStage} atraso`) : row.daysInStage}
        </td>
        <td className="p-2 whitespace-nowrap text-text text-xs">
          {editingPayment !== null ? (
            <input 
              ref={paymentInputRef}
              type="date" 
              aria-label="Pagto previsto"
              className={`border bg-card text-text rounded px-1 py-0.5 w-28 text-xs ${paymentError ? "border-risk-critico" : "border-border"}`}
              value={editingPayment} 
              onChange={e => setEditingPayment(e.target.value)} 
              onBlur={savePayment}
              onKeyDown={e => e.key === "Enter" && savePayment()}
            />
          ) : (
            <div 
              className={`cursor-pointer hover:underline ${!isConfirmed ? 'text-text-muted' : ''}`} 
              onClick={() => { if (activeClass !== "NAO_OCORRE") { setPaymentError(null); setEditingPayment(row.forecastPaymentDate ?? "") } }}
              title={row.forecastPaymentDate ? "Pagto previsto (informado)" : "Pagto previsto (sugerido pelo sistema)"}
            >
              {row.forecastPaymentDate ? fmtDate(row.forecastPaymentDate) : <span className="text-text-faint">{fmtDate(row.suggestedPaymentDate)}</span>}
            </div>
          )}
          {paymentExceptionReason && (
            <span className="inline-block mt-0.5 px-1 rounded bg-warn/15 text-[9px] text-warn font-medium" title={paymentExceptionReason}>exceção</span>
          )}
          {paymentError && <div className="text-[10px] text-risk-critico mt-1 whitespace-normal">{paymentError}</div>}
        </td>

        <td className="p-2">
          <div className="flex items-center gap-1">
            {editingAction ? (
              <input 
                ref={actionInputRef}
                type="text" 
                maxLength={80} 
                className="border border-border bg-card text-text rounded px-1 py-0.5 w-full text-xs" 
                value={actionVal} 
                onChange={e => setActionVal(e.target.value)}
                onBlur={saveAction}
                onKeyDown={e => e.key === "Enter" && saveAction()}
              />
            ) : (
              <>
                <div className="truncate text-xs flex-1" title={row.nextAction || undefined}>{row.nextAction || "-"}</div>
                <button onClick={() => setEditingAction(true)} className="text-text-muted hover:text-text p-1"><Edit2 size={12} /></button>
              </>
            )}
          </div>
        </td>
        <td className="p-2 relative">
          <div className="flex flex-nowrap gap-1">
            {renderBtn("CAIXA_26", "Caixa 26")}
            {renderBtn("EM_RISCO", "Em risco")}
            {renderBtn("CAIXA_27", "Caixa 27")}
            {renderBtn("NAO_OCORRE", "Não ocorre")}
          </div>
          {popoverOpen && (
            <div className="absolute right-0 top-full mt-1 z-10 w-48 bg-card border border-border shadow-lg rounded p-2">
              <div className="text-[10px] font-bold mb-2">Motivo</div>
              <div className="space-y-1">
                {NON_OCCURRENCE_REASONS.filter(r => r !== 'LEGADO').map(r => (
                  <button 
                    key={r} 
                    className="block w-full text-left px-2 py-1 text-xs hover:bg-muted rounded"
                    onClick={() => { setPopoverOpen(false); aplicar("NAO_OCORRE", r); }}
                  >
                    {ENUM_LABELS[r] ?? r}
                  </button>
                ))}
              </div>
            </div>
          )}
          {excecaoEstado && (
            <div
              className="absolute right-0 top-full mt-1 z-10 w-56 bg-card border border-border shadow-lg rounded p-2"
              onKeyDown={e => { if (e.key === "Escape") { setExcecaoEstado(null); setJustificativa(""); } }}
            >
              <div className="text-[10px] font-bold mb-1">Classificar contra a sugestão</div>
              <div className="text-[10px] text-text-muted mb-2">
                Sugestão: {suggestedClass ? rotuloEstado(suggestedClass, exerciseYear) : "—"} → você escolheu {rotuloEstado(excecaoEstado, exerciseYear)}
              </div>
              <input
                autoFocus
                type="text"
                maxLength={120}
                placeholder="Motivo (opcional)"
                aria-label="Motivo da exceção"
                className="border border-border bg-card text-text rounded px-1 py-0.5 w-full text-xs mb-2"
                value={justificativa}
                onChange={e => setJustificativa(e.target.value)}
              />
              <div className="flex justify-end gap-1">
                <button className="px-2 py-1 text-[10px] rounded hover:bg-muted" onClick={() => { setExcecaoEstado(null); setJustificativa(""); }}>Cancelar</button>
                <button className="px-2 py-1 text-[10px] rounded border border-border hover:bg-muted" onClick={() => aplicar(excecaoEstado, undefined, null)}>Salvar sem motivo</button>
                <button className="px-2 py-1 text-[10px] rounded bg-accent text-accent-fg" onClick={() => aplicar(excecaoEstado, undefined, justificativa.trim() || null)}>Salvar</button>
              </div>
            </div>
          )}
          {erroDe(`rc:${row.rc}`) && <div className="text-[10px] text-risk-critico mt-1">{erroDe(`rc:${row.rc}`)}</div>}
        </td>
      </tr>
    </>
  );
}

export function OperationalTable({
  bundle,
  curationMap,
  referenceDateStr,
  allowedRcs,
  allowedPaymentRcs,
  salvarRc,
  erroDe,
  lista,
  buscaAtiva = false,
}: Props) {
  const [selectedStage, setSelectedStage] = useState<string | null>(null);
  const [showResidual, setShowResidual] = useState(false);
  const [showEmPagamento, setShowEmPagamento] = useState(true);
  const [activeCardFilter, setActiveCardFilter] = useState<string | null>(null);
  const [ordem, setOrdem] = useState<OrdemOperacional | null>(null);

  const paymentRows = useMemo(() => {
    return buildPaymentRows(bundle).filter(r => (allowedPaymentRcs ?? allowedRcs).has(r.rc));
  }, [bundle, allowedRcs, allowedPaymentRcs]);

  const allRows = useMemo(() => {
    return buildOperationalRows(bundle, curationMap, referenceDateStr);
  }, [bundle, curationMap, referenceDateStr]);

  const filteredRows = useMemo(() => allRows.filter((r) => allowedRcs.has(r.rc)), [allRows, allowedRcs]);

  const counters = useMemo(() => {
    return buildPipelineCounters(filteredRows, bundle.payments);
  }, [filteredRows, bundle.payments]);

  const deltaCaixa = useMemo(() => buildDeltaCaixa(lista), [lista]);
  const bgTotal = useMemo(() => lista.reduce((a, p) => a + (p.orcamento2026 ?? 0), 0), [lista]);
  // "A emitir" = parte do delta sem nenhuma RC (mesma regra do "sem emissão" da Visão Diretoria, pela etapa).
  // Antes vinha da classificação por data, que desde dezembro joga tudo para 2027 e contava de novo
  // o que já está nas etapas de Suprimentos.
  // Com busca por texto a lista vira um punhado de RCs: o "a emitir" é do projeto inteiro e não se aplica (seria o delta todo).
  const aEmitir2026 = useMemo(
    () => (buscaAtiva ? 0 : buildFechamento(lista, filteredRows).total.semEmissao),
    [lista, filteredRows, buscaAtiva]
  );

  // Em pagamento acompanha os filtros da página (antes vinha do total da carteira)
  const emPagamentoFiltrado = useMemo(() => ({ count: paymentRows.length, value: paymentRows.reduce((a, r) => a + r.value, 0) }), [paymentRows]);

  const stageCounters = useMemo(() => {
    return buildStageCounters(filteredRows, aEmitir2026, emPagamentoFiltrado);
  }, [filteredRows, aEmitir2026, emPagamentoFiltrado]);

  const directorateBreakdown = useMemo(() => {
    return buildDirectorateBreakdown(filteredRows, aEmitir2026, emPagamentoFiltrado);
  }, [filteredRows, aEmitir2026, emPagamentoFiltrado]);

  // Pagamento parcial: só informativo, não entra nos contadores de etapa
  const parcial = useMemo(() => {
    const linhas = filteredRows.filter(ehPagamentoParcial);
    return {
      rcs: new Set(linhas.map((r) => r.rc)),
      saldo: linhas.reduce((a, r) => a + r.value, 0),
      pago: linhas.reduce((a, r) => a + (r.paidToDate ?? 0), 0),
    };
  }, [filteredRows]);

  const summary = useMemo(() => buildRadarSummary(filteredRows, 145_500_000, new Date(referenceDateStr)), [filteredRows, referenceDateStr]);

  // Com busca ativa o bloco Atenção some: um filtro dele que estivesse ligado deixa de valer
  const etapaAtiva =
    buscaAtiva && (selectedStage === "NO_FORECAST" || selectedStage === "PAGAMENTO_PARCIAL") ? null : selectedStage;

  const displayRows = useMemo(() => {
    let res = filteredRows;
    // "Não confirmadas" conta só RCs: as linhas de pagamento não têm previsão e não entram no filtro
    if (showEmPagamento && etapaAtiva !== "NO_FORECAST") {
      res = [...res, ...paymentRows];
    }
    if (!showResidual) {
      res = res.filter((r) => !r.isResidual);
    }
    if (etapaAtiva) {
      if (etapaAtiva === "NO_FORECAST") {
        res = res.filter(ehNaoConfirmada);
      } else if (etapaAtiva === "PAGAMENTO_PARCIAL") {
        // mostra o saldo em aberto e, se houver, a NF em pagamento da mesma RC
        res = res.filter((r) => parcial.rcs.has(r.rc));
      } else {
        res = res.filter((r) => displayStage(r) === etapaAtiva);
      }
    }
    
    if (activeCardFilter) {
      const dataBase = new Date(referenceDateStr);
      if (activeCardFilter === 'RCs') {
        res = res.filter(r => r.classification === 'EM_RISCO' || r.classification === 'CAIXA_27');
      } else if (activeCardFilter.startsWith('Gargalo:')) {
        const [, stage, area] = activeCardFilter.split(':');
        res = res.filter(r => r.stage === stage && r.ownerArea === area);
      } else if (activeCardFilter.startsWith('Dir:')) {
        const dir = activeCardFilter.split(':')[1];
        res = res.filter(r => {
          const ds = displayStage(r);
          return ds && directorateOf(ds) === dir;
        });
      } else if (activeCardFilter.startsWith('Crit:')) {
        const crit = activeCardFilter.split(':')[1];
        res = res.filter(r => effectiveCriticality(r, dataBase) === crit);
      }
    }

    if (ordem) return ordenarLinhas(res, ordem);

    // Default sorting: criticidade desc, value desc
    const dataBase = new Date(referenceDateStr);
    const critWeight = { CRITICO: 3, ATENCAO: 2, NORMAL: 1 };
    res = [...res].sort((a, b) => {
      const wA = critWeight[effectiveCriticality(a, dataBase)] || 1;
      const wB = critWeight[effectiveCriticality(b, dataBase)] || 1;
      if (wA !== wB) return wB - wA;
      return b.value - a.value;
    });

    return res;
  }, [filteredRows, paymentRows, showEmPagamento, showResidual, etapaAtiva, activeCardFilter, referenceDateStr, ordem, parcial]);

  const cabecalho = (chave: ChaveOrdemOperacional, rotulo: string, direita = false) => {
    const ativa = ordem?.chave === chave;
    const Icone = !ativa ? ArrowUpDown : ordem.direcao === "asc" ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        onClick={() => setOrdem((atual) => proximaOrdem(atual, chave))}
        title="Ordenar (terceiro clique volta à ordem padrão: criticidade e valor)"
        className={`inline-flex items-center gap-1 font-medium hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${direita ? "flex-row-reverse" : ""} ${ativa ? "text-text" : ""}`}
      >
        {rotulo}
        <Icone aria-hidden size={11} className={ativa ? "" : "opacity-40"} />
      </button>
    );
  };
  const ariaSort = (chave: ChaveOrdemOperacional): "ascending" | "descending" | "none" =>
    ordem?.chave === chave ? (ordem.direcao === "asc" ? "ascending" : "descending") : "none";

  const toggleStage = (stage: string) => {
    setSelectedStage((prev) => (prev === stage ? null : stage));
  };

  return (
    <div className="space-y-3">
      {/* 4 Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-3">
        {/* Card 1: Delta caixa */}
        <div className="flex flex-col p-4 rounded-card border border-border bg-card">
          <div className="text-text-muted text-[11px] font-semibold uppercase tracking-wide mb-1">Delta caixa (Orçamento − Realizado)</div>
          <div className="text-2xl font-bold text-text tabular-nums leading-tight">
            R$ {(deltaCaixa / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M
          </div>
          <div className="text-text-muted text-xs mt-1">
            {bgTotal > 0 ? Math.round((deltaCaixa / bgTotal) * 100) : 0}% do BG
          </div>
          <div className="text-text-muted text-[10px] mt-auto pt-2">
            BG total: {fmtBRL(bgTotal, true)}
          </div>
        </div>

        {/* Card 2: RCs */}
        <button 
          onClick={() => setActiveCardFilter(activeCardFilter === 'RCs' ? null : 'RCs')}
          className={`flex flex-col p-4 rounded-card border text-left transition-colors cursor-pointer ${activeCardFilter === 'RCs' ? 'border-accent bg-accent/5' : 'border-border bg-card hover:border-text-muted'}`}
        >
          <div className="text-text-muted text-[11px] font-semibold uppercase tracking-wide mb-1">RCs impactadas</div>
          <div className="text-2xl font-bold text-text tabular-nums leading-tight">
            {summary.rcs.emRisco + summary.rcs.caixa27}
          </div>
          <div className="text-text-muted text-xs mt-1">
            {summary.rcs.emRisco} em risco · {summary.rcs.caixa27} em 27
          </div>
          <div className="text-text-muted text-[10px] mt-auto pt-2">
            {summary.rcs.confirmadas} confirmadas
          </div>
        </button>

        {/* Card 3: Onde trava */}
        {summary.gargalo ? (
          <button 
            onClick={() => setActiveCardFilter(activeCardFilter === `Gargalo:${summary.gargalo!.stage}:${summary.gargalo!.area}` ? null : `Gargalo:${summary.gargalo!.stage}:${summary.gargalo!.area}`)}
            className={`flex flex-col p-4 rounded-card border text-left transition-colors cursor-pointer ${activeCardFilter === `Gargalo:${summary.gargalo!.stage}:${summary.gargalo!.area}` ? 'border-accent bg-accent/5' : 'border-border bg-card hover:border-text-muted'}`}
          >
            <div className="text-text-muted text-[11px] font-semibold uppercase tracking-wide mb-1">Onde trava (maior impacto)</div>
            <div className="text-lg font-bold text-text leading-tight truncate w-full" title={`${summary.gargalo.stage} · ${summary.gargalo.area}`}>
              {summary.gargalo.stage} · {summary.gargalo.area}
            </div>
            <div className="text-text-muted text-xs mt-1 tabular-nums">
              R$ {(summary.gargalo.value / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M · {summary.gargalo.rcCount} RCs
            </div>
            <div className="text-text-muted text-[10px] mt-auto pt-2">
              {Math.round(summary.gargalo.pctImpacto * 100)}% do valor em risco
            </div>
          </button>
        ) : (
          <div className="flex flex-col p-4 rounded-card border border-border bg-card justify-center items-center text-text-muted text-xs">
            Nenhum gargalo
          </div>
        )}

        {/* Card 4: Gargalo por diretoria */}
        <div className="flex flex-col p-4 rounded-card border border-border bg-card relative">
          <div className="text-text-muted text-[11px] font-semibold uppercase tracking-wide mb-2">Gargalo por diretoria</div>
          <div className="flex-1 flex gap-2">
            <div className="flex flex-col justify-between text-[11px] flex-1 min-w-0">
              {directorateBreakdown.map(c => {
                const isActive = activeCardFilter === `Dir:${c.label}`;
                return (
                  <button 
                    key={c.label} 
                    onClick={() => setActiveCardFilter(isActive ? null : `Dir:${c.label}`)}
                    className={`flex items-center gap-1.5 hover:bg-muted/50 rounded px-1 -mx-1 transition-colors cursor-pointer ${isActive ? 'bg-accent/10 font-medium' : ''}`}
                  >
                    <div className={`w-2 h-2 rounded-full shrink-0 ${
                       c.label === "Tecnologia" ? "bg-[#3B82F6]" :
                       c.label === "Suprimentos" ? "bg-[#F59E0B]" :
                       "bg-[#10B981]"
                    }`} />
                    <span className="text-text flex-1 text-left whitespace-nowrap" title={c.label}>{c.label}</span>
                    <span className="text-text-muted tabular-nums text-right pr-1 whitespace-nowrap">{fmtBRL(c.value, true)}</span>
                    <span className="text-text-muted w-6 text-right tabular-nums">{Math.round(c.pct * 100)}%</span>
                  </button>
                );
              })}
            </div>
            <div className="w-16 h-16 shrink-0 relative">
              <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                {(() => {
                  const total = directorateBreakdown.reduce((sum, d) => sum + d.value, 0);
                  if (total === 0) return <circle cx="18" cy="18" r="15.915" fill="none" stroke="#3f3f46" strokeWidth="4" />;
                  
                  const dPct = (label: string) => {
                    const d = directorateBreakdown.find(x => x.label === label);
                    return d ? (d.value / total) * 100 : 0;
                  };
                  const tPct = dPct("Tecnologia");
                  const sPct = dPct("Suprimentos");
                  const cPct = dPct("Contas a Pagar");
                  
                  let offset = 100;
                  return (
                    <>
                      {tPct > 0 && <circle cx="18" cy="18" r="15.915" fill="none" stroke="#3B82F6" strokeWidth="4" strokeDasharray={`${tPct} ${100 - tPct}`} strokeDashoffset={offset} />}
                      {sPct > 0 && <circle cx="18" cy="18" r="15.915" fill="none" stroke="#F59E0B" strokeWidth="4" strokeDasharray={`${sPct} ${100 - sPct}`} strokeDashoffset={offset - tPct} />}
                      {cPct > 0 && <circle cx="18" cy="18" r="15.915" fill="none" stroke="#10B981" strokeWidth="4" strokeDasharray={`${cPct} ${100 - cPct}`} strokeDashoffset={offset - tPct - sPct} />}
                    </>
                  );
                })()}
              </svg>
            </div>
          </div>
        </div>
      </div>

      {activeCardFilter && (
        <div className="flex items-center gap-2 mb-3">
          <span className="text-[11px] font-semibold text-text-muted uppercase">Filtro ativo:</span>
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-accent/10 border border-accent/20 text-accent text-xs font-medium">
            {activeCardFilter === 'RCs' && 'RCs em Risco e Caixa 27'}
            {activeCardFilter.startsWith('Gargalo:') && `Trava em ${activeCardFilter.split(':')[1]} · ${activeCardFilter.split(':')[2]}`}
            {activeCardFilter.startsWith('Crit:') && `Criticidade: ${activeCardFilter.split(':')[1]}`}
            <button onClick={() => setActiveCardFilter(null)} className="ml-1 hover:text-text" aria-label="Limpar filtro">
              &times;
            </button>
          </div>
          <button onClick={() => setActiveCardFilter(null)} className="text-xs text-text-muted hover:underline ml-2">
            Limpar
          </button>
        </div>
      )}

      {/* Cartões: esteira (etapas por diretoria) e, sem busca por texto, os filtros de atenção na mesma faixa */}
      <section
        aria-label="Esteira do empenho"
        className={`mb-2 grid grid-cols-1 gap-x-2 gap-y-3 rounded-card border border-border bg-card p-2 md:grid-cols-[2fr_3fr_1fr] ${
          buscaAtiva ? "" : "xl:grid-cols-[2fr_3fr_1fr_2fr]"
        }`}
      >
        {GRUPOS_ESTEIRA.map((g) => (
          <div key={g.diretoria} className="flex min-w-0 flex-col gap-1.5">
            <TituloGrupo cor={g.cor}>{g.diretoria}</TituloGrupo>
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${g.etapas.length}, minmax(0, 1fr))` }}>
              {g.etapas.map((s) => {
                const c = stageCounters[s];
                if (s === "A_EMITIR") {
                  // sem RC, não há linhas para filtrar: o contador é só informativo
                  return buscaAtiva ? (
                    <CartaoContador
                      key={s}
                      titulo="A emitir (sem RC)"
                      valor="—"
                      detalhe="não se aplica à busca"
                      dica="A emitir é a parte do delta do projeto sem nenhuma RC. Com busca por RC, fornecedor ou descrição, não há projeto inteiro para calcular. Limpe a busca para ver."
                      tracejado
                    />
                  ) : (
                    <CartaoContador
                      key={s}
                      titulo="A emitir (sem RC)"
                      valor={fmtBRL(c?.value ?? 0)}
                      detalhe="parte do delta sem RC"
                      dica="Parte do delta caixa sem nenhuma RC emitida (sem emissão). Só informativo."
                      tracejado
                    />
                  );
                }
                return (
                  <CartaoContador
                    key={s}
                    titulo={DISPLAY_STAGE_LABELS[s]}
                    valor={fmtBRL(c?.value ?? 0)}
                    detalhe={`${fmtNumber(c?.count ?? 0)} ${(c?.count ?? 0) === 1 ? "RC" : "RCs"}`}
                    selecionado={selectedStage === s}
                    onClick={() => toggleStage(s)}
                  />
                );
              })}
            </div>
          </div>
        ))}

        {!buscaAtiva && (
          <div className="flex min-w-0 flex-col gap-1.5 md:col-span-3 xl:col-span-1 xl:border-l xl:border-border-subtle xl:pl-2">
            <TituloGrupo>Atenção</TituloGrupo>
            <div className="grid grid-cols-2 gap-1.5">
              <CartaoContador
                titulo="Não confirmadas"
                valor={fmtBRL(counters.noForecast.value)}
                detalhe={`${fmtNumber(counters.noForecast.count)} ${counters.noForecast.count === 1 ? "RC" : "RCs"} sem previsão`}
                dica="RCs sem previsão de caixa do gestor."
                selecionado={selectedStage === "NO_FORECAST"}
                onClick={() => toggleStage("NO_FORECAST")}
              />
              <CartaoContador
                titulo="Pagamento parcial"
                valor={fmtBRL(parcial.saldo)}
                detalhe={`${fmtNumber(parcial.rcs.size)} ${parcial.rcs.size === 1 ? "RC" : "RCs"} · já pago ${fmtBRL(parcial.pago)}`}
                dica="RCs com parte já paga e saldo ainda em aberto (valor em destaque). Só informativo: o saldo já está nas etapas da esteira."
                selecionado={selectedStage === "PAGAMENTO_PARCIAL"}
                onClick={() => toggleStage("PAGAMENTO_PARCIAL")}
                tracejado
              />
            </div>
          </div>
        )}
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-end gap-4">
        <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
          <input
            type="checkbox"
            checked={showEmPagamento}
            onChange={(e) => setShowEmPagamento(e.target.checked)}
            className="rounded border-border"
          />
          Mostrar em pagamento
        </label>
        <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
          <input
            type="checkbox"
            checked={showResidual}
            onChange={(e) => setShowResidual(e.target.checked)}
            className="rounded border-border"
          />
          Mostrar residuais
        </label>
      </div>

      <ScrollTable ariaLabel="Tabela de RCs da classificação" className="rounded border border-border">
        <table className="st-table-compact w-full table-fixed text-left text-xs text-text border-collapse" style={{ width: OPERATIONAL_TABLE_WIDTH }}>
          <OperationalColGroup />
          <thead className="text-text-muted border-b border-border">
            <tr>
              <th className="st-sticky-col p-2 font-medium text-center" style={{ left: 0 }}>Crit.</th>
              <th aria-sort={ariaSort("rc")} className="st-sticky-col st-sticky-edge p-2 font-medium whitespace-nowrap" style={{ left: RC_STICKY_LEFT }}>{cabecalho("rc", "RC")}</th>
              <th aria-sort={ariaSort("projeto")} className="p-2 font-medium">{cabecalho("projeto", "Projeto / Fornecedor")}</th>
              <th aria-sort={ariaSort("valor")} className="p-2 font-medium text-right">{cabecalho("valor", "Valor", true)}</th>
              <th aria-sort={ariaSort("etapa")} className="p-2 font-medium">{cabecalho("etapa", "Etapa")}</th>
              <th aria-sort={ariaSort("dias")} className="p-2 font-medium text-right">{cabecalho("dias", "Dias", true)}</th>
              <th aria-sort={ariaSort("entrega")} className="p-2 font-medium">{cabecalho("entrega", "Pagto previsto")}</th>
              <th aria-sort={ariaSort("proximaAcao")} className="p-2 font-medium">{cabecalho("proximaAcao", "Próxima ação")}</th>
              <th aria-sort={ariaSort("previsao")} className="p-2 font-medium">{cabecalho("previsao", "Previsão caixa")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {displayRows.map((row) => (
              row.stage === "E7"
                ? <PaymentRowReadOnly key={`pg:${row.rc}`} row={row} />
                : <RcRowOperational key={row.rc} row={row} exerciseYear={bundle.exerciseYear} bundle={bundle} referenceDateStr={referenceDateStr} salvarRc={salvarRc} erroDe={erroDe} />
            ))}
            {displayRows.length === 0 && (
              <tr>
                <td colSpan={9} className="p-8 text-center text-text-muted">
                  Nenhuma RC encontrada para os filtros atuais.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollTable>
    </div>
  );
}
