import { Fragment } from "react";
import { useDiretoriaUi, alternarItem } from "../../store/diretoriaUiStore";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  ROTULO_SEVERIDADE,
  severidadeDe,
  type FechamentoGerencia,
  type FechamentoProjeto,
  type FechamentoValores,
  type Severidade,
} from "../../domain/fechamento";
import type { ModoDelta } from "./FechamentoCard";
import { CabecalhoValores, CelulasValores } from "./celulas";
import { mi } from "./formato";

const ESTILO_SEVERIDADE: Record<Severidade, string> = {
  ALTA: "border border-crit-30 bg-crit-10 text-crit",
  MEDIA: "border border-warn-30 bg-warn-10 text-warn",
  BAIXA: "bg-card-alt text-text-muted",
};

export function SeloSeveridade({ severidade }: { severidade: Severidade }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${ESTILO_SEVERIDADE[severidade]}`}>
      {ROTULO_SEVERIDADE[severidade]}
    </span>
  );
}

/** Selo do projeto: "Exceção" quando ele foi tirado do risco; senão a severidade. */
export function SeloProjeto({ p }: { p: FechamentoProjeto }) {
  if (p.excecaoMotivo) {
    return (
      <span title={p.excecaoMotivo} className="rounded-full border border-dashed border-border px-2.5 py-0.5 text-[11px] font-semibold text-text-muted">
        Exceção
      </span>
    );
  }
  return <SeloSeveridade severidade={severidadeDe(p)} />;
}

/** Linha de projeto (drill da gerência e lista de projetos). Clique abre o detalhe. */
export function LinhaProjeto({
  p,
  modo,
  onAbrir,
  recuo = false,
  mostrarGerencia = false,
}: {
  p: FechamentoProjeto;
  modo: ModoDelta;
  onAbrir: (p: FechamentoProjeto) => void;
  recuo?: boolean;
  mostrarGerencia?: boolean;
}) {
  return (
    <tr className="border-b border-border-subtle hover:bg-card-alt">
      <td className={`py-0.5 pr-2 ${recuo ? "pl-8" : ""}`}>
        <button
          type="button"
          onClick={() => onAbrir(p)}
          className="flex min-h-[34px] w-full max-w-[360px] flex-col justify-center text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span className="truncate text-sm" title={p.projeto}>{p.projeto}</span>
          {mostrarGerencia && <span className="text-[11px] text-text-muted">{p.gerencia}</span>}
        </button>
      </td>
      <CelulasValores v={p} modo={modo} apagado={p.excecaoMotivo !== null} />
      <td className="text-center"><SeloProjeto p={p} /></td>
      <td className="text-text-muted"><ChevronRight aria-hidden className="h-4 w-4" /></td>
    </tr>
  );
}

const LIMITE_DRILL = 10;

interface RiscoGerenciaTableProps {
  gerencias: FechamentoGerencia[];
  total: FechamentoValores;
  modo: ModoDelta;
  /** Projetos da gerência já na ordem de exibição. */
  projetosDe: (gerencia: string) => FechamentoProjeto[];
  onAbrirProjeto: (p: FechamentoProjeto) => void;
}

/** Fechamento por gerência com drill: a linha abre os projetos da gerência; o projeto abre o detalhe. */
export function RiscoGerenciaTable({ gerencias, total, modo, projetosDe, onAbrirProjeto }: RiscoGerenciaTableProps) {
  // drill aberto e "ver todos" ficam no store da tela: voltam como estavam depois de navegar
  const abertas = useDiretoriaUi((s) => s.gerenciasAbertas);
  const completas = useDiretoriaUi((s) => s.gerenciasCompletas);
  const atualizar = useDiretoriaUi((s) => s.atualizar);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] border-collapse text-sm">
        <caption className="sr-only">Fechamento por gerência, em R$ milhões</caption>
        <CabecalhoValores primeira="Gerência / projeto" modo={modo} />
        <tbody>
          {gerencias.map((g) => {
            const aberta = abertas.includes(g.gerencia);
            const projetos = aberta ? projetosDe(g.gerencia) : [];
            const visiveis = completas.includes(g.gerencia) ? projetos : projetos.slice(0, LIMITE_DRILL);
            const Icone = aberta ? ChevronDown : ChevronRight;
            return (
              <Fragment key={g.gerencia}>
                <tr className={`border-b border-border-subtle hover:bg-card-alt ${aberta ? "bg-card-alt" : ""}`}>
                  <td className="py-1 pr-2">
                    <button
                      type="button"
                      aria-expanded={aberta}
                      onClick={() => atualizar({ gerenciasAbertas: alternarItem(abertas, g.gerencia) })}
                      className="flex min-h-[40px] w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <Icone aria-hidden className="h-4 w-4 shrink-0 text-text-muted" />
                      <span className="flex flex-col">
                        <span className="font-semibold">{g.gerencia}</span>
                        <span className="text-[11px] text-text-muted">{g.gestor ?? "—"} · {g.projetos} projetos</span>
                      </span>
                    </button>
                  </td>
                  <CelulasValores v={g} modo={modo} />
                  <td className="text-center"><SeloSeveridade severidade={severidadeDe(g)} /></td>
                  <td />
                </tr>
                {aberta &&
                  visiveis.map((p) => <LinhaProjeto key={p.indice} p={p} modo={modo} onAbrir={onAbrirProjeto} recuo />)}
                {aberta && projetos.length > LIMITE_DRILL && (
                  <tr className="border-b border-border-subtle">
                    <td colSpan={10} className="py-1.5 pl-8">
                      <button
                        type="button"
                        onClick={() => atualizar({ gerenciasCompletas: alternarItem(completas, g.gerencia) })}
                        className="text-xs text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {completas.includes(g.gerencia) ? "Mostrar só os maiores" : `Ver todos os ${projetos.length} projetos com delta`}
                      </button>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="py-2 pr-2 text-left font-bold">Total</th>
            <CelulasValores v={total} modo={modo} />
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 text-[11px] text-text-faint">
        R$ milhões · contabilizado = pago + em pagamento · empenho = compromisso em aberto (com OC + sem OC), igual ao BI · sem emissão = parte do delta que nenhum empenho cobre.
        Severidade: alta com sem emissão a partir de R$ 100 mil · média quando só empenho sem OC cobre R$ 100 mil ou mais do delta · baixa abaixo disso.
        {total.excecao > 0 && ` O delta inclui ${mi(total.excecao)} de projetos tirados do risco por exceção.`}
      </p>
    </div>
  );
}
