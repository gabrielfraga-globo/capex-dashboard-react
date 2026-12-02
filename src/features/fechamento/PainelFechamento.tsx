import { SidePanel } from "../../components/ui/sidepanel";
import { fmtMilhoes } from "../../lib/format";
import { ROTULO_MOTIVO, type FechamentoProjeto } from "../../domain/fechamento";
import { BarraEmpenho } from "./FechamentoCard";
import { SeloProjeto } from "./RiscoGerenciaTable";

interface PainelFechamentoProps {
  projeto: FechamentoProjeto | null;
  onFechar: () => void;
  onAbrirProjeto: (indice: number) => void;
  onVerRcs: (projeto: string) => void;
}

const titulo = "text-[11px] font-bold uppercase tracking-[0.06em] text-text-muted";

/** Detalhe do projeto: composição do delta pela gestão do empenho, motivo, responsável e atalhos. */
export function PainelFechamento({ projeto: p, onFechar, onAbrirProjeto, onVerRcs }: PainelFechamentoProps) {
  const linha = (rotulo: string, valor: number, cor = "") => (
    <>
      <span className={cor}>{rotulo}</span>
      <span className={`text-right tabular-nums ${cor}`}>{fmtMilhoes(valor)}</span>
    </>
  );

  return (
    <SidePanel open={p !== null} onOpenChange={(aberto) => !aberto && onFechar()} title={p?.projeto ?? ""}>
      {p && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
            {p.gerencia} · <SeloProjeto p={p} />
            {p.motivo && <span className="text-xs">maior parte: {ROTULO_MOTIVO[p.motivo].toLowerCase()}</span>}
          </div>
          {p.excecaoMotivo && (
            <p className="rounded-md border border-border bg-card-alt px-3 py-2 text-sm text-text-muted">
              <b className="text-text">Fora do risco.</b> {p.excecaoMotivo}
            </p>
          )}
          <section className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between">
              <p className={titulo}>Delta do projeto</p>
              <span className="text-xs tabular-nums text-text-faint">
                orçamento {fmtMilhoes(p.bg)} − contabilizado {fmtMilhoes(p.contabilizado)}
              </span>
            </div>
            {p.deltaBruto > 0 && <BarraEmpenho valores={p} altura="h-3" />}
            <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
              {linha("Delta caixa", p.deltaLiquido, "font-bold")}
              {linha("Empenho (compromisso)", p.compromisso, "font-semibold")}
              {linha("· com OC", p.comOc, "pl-3 text-text-muted")}
              {linha("· sem OC", p.semOc, "pl-3 text-warn")}
              {linha("Sem emissão · delta sem empenho", p.semEmissao, "text-crit")}
              {p.semOcNoDelta > 0 && linha("Delta coberto só por sem OC", p.semOcNoDelta, "text-warn")}
              {p.excecao > 0 && linha("Exceção · fora do risco", p.excecao, "text-text-muted")}
              {p.excedente > 0 && linha("Empenho acima do delta", p.excedente, "text-text-faint")}
            </div>
          </section>
          <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-border pt-4 text-sm">
            <dt className="text-text-faint">Responsável</dt>
            <dd>{p.responsavel ?? p.gestor ?? "—"}</dd>
            <dt className="text-text-faint">Próxima ação</dt>
            <dd className={p.proximaAcao ? "" : "italic text-text-muted"}>{p.proximaAcao ?? "Não registrada na curadoria"}</dd>
            <dt className="text-text-faint">Plano alternativo</dt>
            <dd className="text-text-muted">a definir</dd>
          </dl>
          <div className="flex flex-wrap gap-4 text-sm">
            <button type="button" onClick={() => onVerRcs(p.projeto)} className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              Ver RCs na Classificação ›
            </button>
            <button type="button" onClick={() => onAbrirProjeto(p.indice)} className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              Abrir projeto ›
            </button>
          </div>
        </div>
      )}
    </SidePanel>
  );
}
