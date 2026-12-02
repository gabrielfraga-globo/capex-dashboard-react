import { fmtMilhoes, fmtPct } from "../../lib/format";
import { InfoTooltip } from "../../components/ui/primitives";
import type { FechamentoValores } from "../../domain/fechamento";

export type ModoDelta = "liquido" | "bruto";

interface FechamentoCardProps {
  total: FechamentoValores;
  modo: ModoDelta;
  onModo: (modo: ModoDelta) => void;
  dias: number;
  /** Data do fechamento já formatada (dd/mm). */
  dataFechamento: string;
}

const SEGMENTOS_EMPENHO = [
  { chave: "comOc", rotulo: "Com OC", nota: "possível", cor: "#2F6BFF", barra: "bg-info", texto: "text-text" },
  { chave: "semOc", rotulo: "Sem OC", nota: "em risco", cor: "#F5A524", barra: "bg-warn", texto: "text-warn" },
  { chave: "semEmissao", rotulo: "Sem emissão", nota: "risco alto", cor: "#EF4444", barra: "bg-crit", texto: "text-crit" },
  { chave: "excecao", rotulo: "Exceção", nota: "fora do risco", cor: "#64748B", barra: "bg-slate-500", texto: "text-text-muted" },
] as const;

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const segmentosVisiveis = (v: FechamentoValores) => SEGMENTOS_EMPENHO.filter((s) => s.chave !== "excecao" || v.excecao > 0);

/** Barra segmentada Com OC · Sem OC · Sem emissão (· Exceção) sobre o delta bruto. Usada no painel da gerência. */
export function BarraEmpenho({ valores, altura = "h-7" }: { valores: FechamentoValores; altura?: string }) {
  const base = valores.deltaBruto;
  const fracao = (v: number) => (base > 0 ? Math.max(0, v) / base : 0);
  const segs = segmentosVisiveis(valores);
  return (
    <div
      role="img"
      aria-label={segs.map((s) => `${s.rotulo} ${fmtPct(fracao(valores[s.chave]), 0)}`).join(", ")}
      className={`flex ${altura} w-full gap-0.5 overflow-hidden rounded-md bg-card-alt`}
    >
      {segs.map((s) => (
        <div
          key={s.chave}
          title={`${s.rotulo}: ${fmtMilhoes(valores[s.chave])} (${fmtPct(fracao(valores[s.chave]), 0)})`}
          className={s.barra}
          style={{ width: `${fracao(valores[s.chave]) * 100}%` }}
        />
      ))}
    </div>
  );
}

const RAIO = 40;
const CIRCUNFERENCIA = 2 * Math.PI * RAIO;
const FOLGA = 1.5;

/** Rosca discreta da gestão do empenho, com o delta bruto no centro. */
function RoscaEmpenho({ valores }: { valores: FechamentoValores }) {
  const base = valores.deltaBruto;
  const segs = segmentosVisiveis(valores);
  const fracoes = segs.map((s) => (base > 0 ? Math.max(0, valores[s.chave]) / base : 0));
  return (
    <div className="relative h-[104px] w-[104px] shrink-0">
      <svg
        viewBox="0 0 104 104"
        className="h-full w-full -rotate-90"
        role="img"
        aria-label={segs.map((s, i) => `${s.rotulo} ${fmtPct(fracoes[i], 0)}`).join(", ")}
      >
        <circle cx="52" cy="52" r={RAIO} fill="none" strokeWidth="10" className="stroke-card-alt" />
        {segs.map((s, i) => {
          const f = fracoes[i];
          const inicio = fracoes.slice(0, i).reduce((soma, x) => soma + x, 0) * CIRCUNFERENCIA;
          const comprimento = Math.max(0, f * CIRCUNFERENCIA - (f > 0 && f < 1 ? FOLGA : 0));
          if (comprimento <= 0) return null;
          return (
            <circle
              key={s.chave}
              cx="52"
              cy="52"
              r={RAIO}
              fill="none"
              stroke={s.cor}
              strokeWidth="10"
              strokeDasharray={`${comprimento} ${CIRCUNFERENCIA}`}
              strokeDashoffset={-inicio}
            >
              <title>{`${s.rotulo}: ${fmtMilhoes(valores[s.chave])} (${fmtPct(f, 0)})`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-sm font-bold tabular-nums">{fmtMilhoes(base)}</span>
        <span className="text-[10px] text-text-faint">bruto</span>
      </div>
    </div>
  );
}

function InfoFechamento({ total }: { total: FechamentoValores }) {
  const linhas = [
    "Contabilizado = pago + em pagamento.",
    `Delta líquido = orçamento − contabilizado (${fmtMilhoes(total.deltaLiquido)}). Delta bruto = só o que falta nos projetos abaixo do BG (${fmtMilhoes(total.deltaBruto)}).`,
    "Gestão do empenho pela etapa, projeto a projeto: primeiro o empenho com OC, depois o sem OC; o que sobra é sem emissão.",
    "Com OC: OC em aprovação ou aguardando entrega / pagamento. Sem OC: RC em aprovação ou negociação / emissão de OC.",
    `Compromisso = todo o saldo em aberto (Compromisso Conecta), igual ao BI: ${fmtMilhoes(total.compromisso)}. Compromissos residuais (fechados, sem pagamento ou com entrega antiga) também contam.`,
    "Não usa as decisões da curadoria.",
    ...(total.excecao > 0 ? [`Exceção: ${fmtMilhoes(total.excecao)} de projetos tirados do risco por decisão de negócio (lista em config/fechamentoExcecoes.ts).`] : []),
    `Compromisso acima do delta do projeto (antecipação ou 2027): ${fmtMilhoes(total.compromisso - total.comOc - total.semOc)}. O BI mostra o mesmo efeito no "A emitir" negativo, mas somado no total.`,
  ];
  return (
    <ul className="flex flex-col gap-1">
      {linhas.map((l) => <li key={l}>{l}</li>)}
    </ul>
  );
}

/** Compromisso do BI dividido entre o que cobre o delta e o que fica acima dele. */
function ResumoCompromisso({ total }: { total: FechamentoValores }) {
  const cobre = total.comOc + total.semOc;
  const acima = total.compromisso - cobre;
  return (
    <dl className="mt-1 flex flex-col gap-0.5 border-t border-border-subtle pt-1.5 text-xs text-text-muted">
      <div className="flex items-center gap-1.5">
        <dt>Compromisso</dt>
        <dd className="ml-auto pl-3 font-bold tabular-nums text-text">{fmtMilhoes(total.compromisso)}</dd>
      </div>
      <div className="flex items-center gap-1.5 pl-2">
        <dt>cobre o delta</dt>
        <dd className="ml-auto pl-3 tabular-nums">{fmtMilhoes(cobre)}</dd>
      </div>
      <div className="flex items-center gap-1.5 pl-2" title="Compromisso acima do delta do próprio projeto: antecipação ou caixa 2027.">
        <dt>acima do delta</dt>
        <dd className="ml-auto pl-3 tabular-nums">{fmtMilhoes(acima)}</dd>
      </div>
    </dl>
  );
}

/** Resumo do fechamento: Orçamento → Contabilizado → Delta, e a gestão do empenho sobre o delta. */
export function FechamentoCard({ total, modo, onModo, dias, dataFechamento }: FechamentoCardProps) {
  const delta = modo === "liquido" ? total.deltaLiquido : total.deltaBruto;
  const notaDelta =
    modo === "liquido"
      ? total.caixaAcimaBg > 0
        ? `Orçamento − contabilizado. Inclui −${fmtMilhoes(total.caixaAcimaBg)} já pagos acima do BG em ${plural(total.projetosAcimaBg, "projeto", "projetos")}.`
        : "Orçamento − contabilizado."
      : `Só o que falta nos ${plural(total.projetosAbaixoBg, "projeto", "projetos")} abaixo do BG.`;

  return (
    <article className="flex flex-col gap-4 rounded-card border border-border bg-card px-6 py-5 text-text shadow-card">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-text-muted">Fechamento · 2026</p>
          <InfoTooltip content={<InfoFechamento total={total} />} label="Como o fechamento é calculado" />
        </div>
        <span className="rounded-full border border-warn-30 bg-warn-10 px-2.5 py-0.5 text-xs font-semibold text-warn">
          {dias === 0 ? `Contabilização em ${dataFechamento}` : `Faltam ${plural(dias, "dia", "dias")} · contabilização em ${dataFechamento}`}
        </span>
      </header>

      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <div className="flex min-w-0 flex-[3_1_520px] flex-wrap items-end gap-x-7 gap-y-3">
          <div className="flex flex-col">
            <span className="text-xs text-text-muted">Orçamento 26</span>
            <span className="text-[28px] font-bold leading-tight tabular-nums">{fmtMilhoes(total.bg)}</span>
          </div>
          <span aria-hidden className="pb-1.5 text-2xl text-text-faint">→</span>
          <div className="flex flex-col">
            <span className="text-xs text-text-muted">Contabilizado</span>
            <span className="text-[28px] font-bold leading-tight tabular-nums" title={`Pago ${fmtMilhoes(total.pago)} · Em pagamento ${fmtMilhoes(total.emPagamento)}`}>
              {fmtMilhoes(total.contabilizado)}
            </span>
          </div>
          <span aria-hidden className="pb-1.5 text-2xl text-text-faint">→</span>
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-text">Delta a pagar</span>
              <div role="group" aria-label="Base do delta" className="inline-flex overflow-hidden rounded-md border border-border text-[11px]">
                {(["liquido", "bruto"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={modo === m}
                    onClick={() => onModo(m)}
                    className={`px-2 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      modo === m ? "bg-info font-semibold text-white" : "text-text-muted hover:text-text"
                    }`}
                  >
                    {m === "liquido" ? "Líquido" : "Bruto"}
                  </button>
                ))}
              </div>
            </div>
            <span className="text-[42px] font-extrabold leading-none tabular-nums">{fmtMilhoes(delta)}</span>
            <span className="mt-1 max-w-[340px] text-xs text-text-faint">{notaDelta}</span>
          </div>
        </div>

        <section aria-label="Gestão do empenho" className="flex flex-[1_1_300px] items-center gap-4 border-l border-border-subtle pl-6">
          <RoscaEmpenho valores={total} />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-text-muted">Gestão do empenho</p>
            <ul className="flex flex-col gap-0.5 text-xs">
              {segmentosVisiveis(total).map((s) => (
                <li key={s.chave} className="flex items-center gap-1.5 text-text-muted">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-sm ${s.barra}`} />
                  <span>{s.rotulo}</span>
                  <b className={`ml-auto pl-3 tabular-nums ${s.texto}`}>{fmtMilhoes(total[s.chave])}</b>
                </li>
              ))}
            </ul>
            <ResumoCompromisso total={total} />
          </div>
        </section>
      </div>
    </article>
  );
}
