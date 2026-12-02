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

type Segmento = { chave: string; rotulo: string; cor: string; barra: string; texto: string; valor: (v: FechamentoValores) => number };

const COM_OC = { chave: "comOc", rotulo: "Com OC", cor: "#2F6BFF", barra: "bg-info", texto: "text-text" };
const SEM_OC = { chave: "semOc", rotulo: "Sem OC", cor: "#F5A524", barra: "bg-warn", texto: "text-warn" };
const SEM_EMISSAO = { chave: "semEmissao", rotulo: "Sem emissão", cor: "#EF4444", barra: "bg-crit", texto: "text-crit" };
const EXCECAO = { chave: "excecao", rotulo: "Exceção", cor: "#64748B", barra: "bg-slate-500", texto: "text-text-muted" };

/** Rosca do card: o empenho (= compromisso) dividido por etapa. */
const SEGMENTOS_EMPENHO: Segmento[] = [
  { ...COM_OC, valor: (v) => v.comOc },
  { ...SEM_OC, valor: (v) => v.semOc },
];

/** Barra do painel: como o delta do projeto é coberto (com OC primeiro, depois sem OC; o resto é sem emissão). */
const SEGMENTOS_DELTA: Segmento[] = [
  { ...COM_OC, rotulo: "Coberto com OC", valor: (v) => v.deltaBruto - v.semOcNoDelta - v.semEmissao - v.excecao },
  { ...SEM_OC, rotulo: "Coberto só sem OC", valor: (v) => v.semOcNoDelta },
  { ...SEM_EMISSAO, valor: (v) => v.semEmissao },
  { ...EXCECAO, valor: (v) => v.excecao },
];

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Barra segmentada do delta bruto: coberto com OC · só sem OC · sem emissão (· exceção). Usada no painel do projeto. */
export function BarraEmpenho({ valores, altura = "h-7" }: { valores: FechamentoValores; altura?: string }) {
  const base = valores.deltaBruto;
  const fracao = (v: number) => (base > 0 ? Math.max(0, v) / base : 0);
  const segs = SEGMENTOS_DELTA.filter((s) => s.valor(valores) > 0);
  return (
    <div
      role="img"
      aria-label={segs.map((s) => `${s.rotulo} ${fmtPct(fracao(s.valor(valores)), 0)}`).join(", ")}
      className={`flex ${altura} w-full gap-0.5 overflow-hidden rounded-md bg-card-alt`}
    >
      {segs.map((s) => (
        <div
          key={s.chave}
          title={`${s.rotulo}: ${fmtMilhoes(s.valor(valores))} (${fmtPct(fracao(s.valor(valores)), 0)})`}
          className={s.barra}
          style={{ width: `${fracao(s.valor(valores)) * 100}%` }}
        />
      ))}
    </div>
  );
}

const RAIO = 40;
const CIRCUNFERENCIA = 2 * Math.PI * RAIO;
const FOLGA = 1.5;

/** Rosca discreta da gestão do empenho, com o empenho total (= compromisso) no centro. */
function RoscaEmpenho({ valores }: { valores: FechamentoValores }) {
  const segs = SEGMENTOS_EMPENHO;
  const base = segs.reduce((soma, s) => soma + Math.max(0, s.valor(valores)), 0);
  const fracoes = segs.map((s) => (base > 0 ? Math.max(0, s.valor(valores)) / base : 0));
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
              <title>{`${s.rotulo}: ${fmtMilhoes(s.valor(valores))} (${fmtPct(f, 0)})`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-sm font-bold tabular-nums">{fmtMilhoes(valores.compromisso)}</span>
        <span className="text-[10px] text-text-faint">empenho</span>
      </div>
    </div>
  );
}

function InfoFechamento({ total }: { total: FechamentoValores }) {
  const linhas = [
    "Contabilizado = pago + em pagamento.",
    `Delta líquido = orçamento − contabilizado (${fmtMilhoes(total.deltaLiquido)}). Delta bruto = só o que falta nos projetos abaixo do BG (${fmtMilhoes(total.deltaBruto)}).`,
    `Empenho = compromisso em aberto (Compromisso Conecta), o mesmo valor do BI: ${fmtMilhoes(total.compromisso)}. Inclui compromissos residuais.`,
    "Com OC: OC em aprovação ou aguardando entrega / pagamento. Sem OC: RC em aprovação ou negociação / emissão de OC.",
    `Sem emissão: parte do delta que nenhum empenho cobre, projeto a projeto (${fmtMilhoes(total.semEmissao)}). Em projeto onde só há empenho sem OC cobrindo o delta, essa parte também conta como risco.`,
    `Empenho acima do delta do próprio projeto (antecipação ou 2027): ${fmtMilhoes(total.excedente)}. É o "A emitir" negativo do BI, calculado por projeto.`,
    ...(total.excecao > 0 ? [`Exceção: ${fmtMilhoes(total.excecao)} de delta de projetos tirados do risco por decisão de negócio (config/fechamentoExcecoes.ts).`] : []),
    "Não usa as decisões da curadoria.",
  ];
  return (
    <ul className="flex flex-col gap-1">
      {linhas.map((l) => <li key={l}>{l}</li>)}
    </ul>
  );
}

function LinhaLegenda({ seg, valor }: { seg: Omit<Segmento, "valor">; valor: number }) {
  return (
    <li className="flex items-center gap-1.5 text-text-muted">
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-sm ${seg.barra}`} />
      <span>{seg.rotulo}</span>
      <b className={`ml-auto pl-3 tabular-nums ${seg.texto}`}>{fmtMilhoes(valor)}</b>
    </li>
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
              <LinhaLegenda seg={COM_OC} valor={total.comOc} />
              <LinhaLegenda seg={SEM_OC} valor={total.semOc} />
              <li className="flex items-center gap-1.5 border-t border-border-subtle pt-0.5 text-text-muted">
                <span>Empenho total</span>
                <b className="ml-auto pl-3 tabular-nums text-text">{fmtMilhoes(total.compromisso)}</b>
              </li>
            </ul>
            <p className="mt-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-text-muted">Delta sem empenho</p>
            <ul className="flex flex-col gap-0.5 text-xs">
              <LinhaLegenda seg={SEM_EMISSAO} valor={total.semEmissao} />
              {total.excecao > 0 && <LinhaLegenda seg={EXCECAO} valor={total.excecao} />}
            </ul>
          </div>
        </section>
      </div>
    </article>
  );
}
