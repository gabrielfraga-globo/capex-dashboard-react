import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useDiretoriaUi } from "../store/diretoriaUiStore";
import type { KPIEstrategicoCarteira, ProjetoMetricas } from "../types";
import { useRecorteStore } from "../store/recorteStore";
import { navigate } from "../lib/simpleRouter";
import { useCarteiraResumo } from "../features/executivo/useCarteiraResumo";
import { useMetricas } from "../domain/useMetricas";
import { Collapsible } from "../features/executivo/Collapsible";
import { FiltrosRecorte } from "../features/executivo/FiltrosRecorte";
import { RecorteAtivo } from "../components/RecorteAtivo";
import { ContextBar } from "../components/ContextBar";
import type { RelatorioParsing } from "../types";
import { fmtMilhoes } from "../lib/format";
import { buildFechamento, diasAteFechamento, projetosPorDelta, DATA_FECHAMENTO } from "../domain/fechamento";
import { FechamentoCard } from "../features/fechamento/FechamentoCard";
import { RiscoGerenciaTable } from "../features/fechamento/RiscoGerenciaTable";
import { OfensoresFechamento } from "../features/fechamento/OfensoresFechamento";
import { PainelFechamento } from "../features/fechamento/PainelFechamento";

interface Props {
  lista: ProjetoMetricas[];
  kpisEstrategicos: KPIEstrategicoCarteira[];
  onSelect: (p: ProjetoMetricas) => void;
  isLoadingCompromisso?: boolean;
  dataBase?: string | null;
  parsed: RelatorioParsing;
  periodoLabel: string;
}

const EXERCICIO = 2026;
/** Folga entre o fim da página e o fim da janela. */
const MARGEM_INFERIOR_PX = 12;

/** Altura da página = janela − topo do container − margem; recalcula ao redimensionar a janela ou ao mudar o layout acima. */
function useAlturaRestante(ref: RefObject<HTMLDivElement | null>): number | null {
  const [altura, setAltura] = useState<number | null>(null);

  useLayoutEffect(() => {
    const medir = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      setAltura(Math.max(0, window.innerHeight - top - MARGEM_INFERIOR_PX));
    };
    medir();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    observer?.observe(document.body);
    window.addEventListener("resize", medir);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", medir);
    };
  }, [ref]);

  return altura;
}

/**
 * Visão Diretoria com progressive disclosure: RESUMO → GERÊNCIA → OFENSOR → DETALHE.
 * Abre só o resumo do fechamento. "Risco por gerência" desce para os projetos da gerência;
 * "Ofensores do fechamento" lista todos os projetos com delta, do maior para o menor.
 * O projeto abre o detalhe no painel lateral.
 */
export function VisaoDiretoriaPage({
  lista,
  onSelect,
  dataBase,
  parsed,
  periodoLabel,
}: Props) {
  // Seções, modo do delta e drills ficam no store da tela; o painel e a rolagem voltam pelo `retorno`
  const modoDelta = useDiretoriaUi((s) => s.modo);
  const riscoAberto = useDiretoriaUi((s) => s.riscoAberto);
  const ofensoresAberto = useDiretoriaUi((s) => s.ofensoresAberto);
  const atualizarUi = useDiretoriaUi((s) => s.atualizar);
  const [projetoAberto, setProjetoAberto] = useState<string | null>(() => useDiretoriaUi.getState().retorno?.projeto ?? null);
  const setBusca = useRecorteStore((s) => s.setBusca);
  const containerRef = useRef<HTMLDivElement>(null);
  const altura = useAlturaRestante(containerRef);

  const { data, rubricasOptions } = useCarteiraResumo(EXERCICIO, { lista, dataBase });
  const metricas = useMetricas({ lista, dataBase });

  /** Fechamento pela etapa do empenho, sem decisões da curadoria; mesmo recorte das outras métricas. */
  const fechamento = useMemo(
    () => (metricas ? buildFechamento(metricas.projetos, metricas.linhas) : null),
    [metricas],
  );
  const projetosComDelta = useMemo(
    () => (fechamento ? projetosPorDelta(fechamento, null, modoDelta) : []),
    [fechamento, modoDelta],
  );

  // Volta de um atalho: com a tela já montada (seções abertas), devolve a rolagem de antes e limpa o retorno
  // espera também a altura da página: antes dela o container ainda não rola e o scrollTop se perderia
  const prontoParaRestaurar = fechamento !== null && !!data && altura !== null;
  useLayoutEffect(() => {
    if (!prontoParaRestaurar) return;
    const retorno = useDiretoriaUi.getState().retorno;
    if (!retorno) return;
    if (containerRef.current) containerRef.current.scrollTop = retorno.scrollTop;
    useDiretoriaUi.getState().atualizar({ retorno: null });
  }, [prontoParaRestaurar]);

  if (!data || !metricas || !fechamento) {
    return (
      <div ref={containerRef} style={altura !== null ? { height: altura } : undefined} className="flex flex-col gap-3 overflow-hidden">
        <ContextBar parsed={parsed} periodoLabel={periodoLabel} className="shrink-0" />
        <div className="min-h-0 flex-1 rounded-card border border-border bg-card-alt animate-pulse" aria-label="Carregando…" />
      </div>
    );
  }

  const [, mes, dia] = DATA_FECHAMENTO.split("-");
  const total = fechamento.total;
  const qtdGerencias = fechamento.porGerencia.length;
  const projetoSelecionado = projetoAberto !== null ? fechamento.porProjeto.find((p) => p.projeto === projetoAberto) ?? null : null;

  const abrirProjeto = (indice: number) => {
    const projeto = metricas.projetos[indice];
    setProjetoAberto(null);
    if (projeto) onSelect(projeto);
  };
  const verRcs = (projeto: string) => {
    // guarda o painel aberto e a rolagem para a volta
    atualizarUi({ retorno: { projeto, scrollTop: containerRef.current?.scrollTop ?? 0 } });
    setProjetoAberto(null);
    const buscaAnterior = useRecorteStore.getState().busca;
    setBusca(projeto);
    navigate("/radar", { buscaAnterior, buscaDefinida: projeto });
  };

  return (
    <div
      ref={containerRef}
      style={altura !== null ? { height: altura } : undefined}
      className="flex flex-col gap-3 overflow-y-auto pb-2"
    >
      <ContextBar
        parsed={parsed}
        periodoLabel={periodoLabel}
        className="shrink-0"
        acoes={<FiltrosRecorte lista={lista} rubricasOptions={rubricasOptions} />}
      />

      <RecorteAtivo />

      {/* ── RESUMO ─────────────────────────────────────────── */}
      <FechamentoCard
        total={total}
        modo={modoDelta}
        onModo={(modo) => atualizarUi({ modo })}
        dias={diasAteFechamento(data.dbDate)}
        dataFechamento={`${dia}/${mes}`}
      />

      {/* ── GERÊNCIA → PROJETOS ────────────────────────────── */}
      <Collapsible
        title="Risco por gerência"
        open={riscoAberto}
        onOpenChange={(aberto) => atualizarUi({ riscoAberto: aberto })}
        resumo={
          <>
            {qtdGerencias} {qtdGerencias === 1 ? "gerência" : "gerências"} ·{" "}
            <b className="tabular-nums text-text">{fmtMilhoes(total.emRisco)}</b> em atenção
          </>
        }
      >
        <RiscoGerenciaTable
          gerencias={fechamento.porGerencia}
          total={total}
          modo={modoDelta}
          projetosDe={(gerencia) => projetosPorDelta(fechamento, gerencia, modoDelta)}
          onAbrirProjeto={(p) => setProjetoAberto(p.projeto)}
        />
      </Collapsible>

      {/* ── PROJETOS POR DELTA ─────────────────────────────── */}
      <Collapsible
        title="Ofensores do fechamento"
        open={ofensoresAberto}
        onOpenChange={(aberto) => atualizarUi({ ofensoresAberto: aberto })}
        resumo={
          <>
            {projetosComDelta.length} projetos com delta · maior delta primeiro
          </>
        }
      >
        <OfensoresFechamento
          projetos={projetosComDelta}
          modo={modoDelta}
          onAbrir={(p) => setProjetoAberto(p.projeto)}
        />
      </Collapsible>

      <PainelFechamento
        projeto={projetoSelecionado}
        onFechar={() => setProjetoAberto(null)}
        onAbrirProjeto={abrirProjeto}
        onVerRcs={verRcs}
      />
    </div>
  );
}
