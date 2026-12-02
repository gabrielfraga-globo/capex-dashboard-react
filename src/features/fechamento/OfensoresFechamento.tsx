import { useDiretoriaUi } from "../../store/diretoriaUiStore";
import type { FechamentoProjeto } from "../../domain/fechamento";
import type { ModoDelta } from "./FechamentoCard";
import { CabecalhoValores } from "./celulas";
import { LinhaProjeto } from "./RiscoGerenciaTable";

const LIMITE = 10;

/** Todos os projetos com delta, do maior delta para o menor; clique abre o detalhe. */
export function OfensoresFechamento({
  projetos,
  modo,
  onAbrir,
}: {
  projetos: FechamentoProjeto[];
  modo: ModoDelta;
  onAbrir: (p: FechamentoProjeto) => void;
}) {
  const todos = useDiretoriaUi((s) => s.ofensoresTodos);
  const atualizar = useDiretoriaUi((s) => s.atualizar);
  const visiveis = todos ? projetos : projetos.slice(0, LIMITE);
  if (projetos.length === 0) return <p className="text-sm text-text-muted">Nenhum projeto com delta no recorte.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] border-collapse text-sm">
        <caption className="sr-only">Projetos por delta caixa, em R$ milhões</caption>
        <CabecalhoValores primeira="Projeto" modo={modo} />
        <tbody>
          {visiveis.map((p) => <LinhaProjeto key={p.indice} p={p} modo={modo} onAbrir={onAbrir} mostrarGerencia />)}
        </tbody>
      </table>
      {projetos.length > LIMITE && (
        <button
          type="button"
          onClick={() => atualizar({ ofensoresTodos: !todos })}
          className="mt-2 text-xs text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {todos ? "Mostrar só os maiores" : `Ver todos os ${projetos.length} projetos com delta`}
        </button>
      )}
    </div>
  );
}
