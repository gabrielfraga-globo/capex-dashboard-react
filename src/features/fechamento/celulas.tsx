import type { FechamentoValores } from "../../domain/fechamento";
import type { ModoDelta } from "./FechamentoCard";
import { mi } from "./formato";

const deltaDe = (v: FechamentoValores, modo: ModoDelta) => (modo === "liquido" ? v.deltaLiquido : v.deltaBruto);

/** As sete colunas de valores, iguais na gerência, no drill de projetos e na lista de projetos. */
export function CelulasValores({ v, modo, apagado = false }: { v: FechamentoValores; modo: ModoDelta; apagado?: boolean }) {
  const tom = apagado ? "text-text-faint" : "";
  return (
    <>
      <td className={`px-2 text-right tabular-nums ${tom || "text-text-muted"}`}>{mi(v.bg)}</td>
      <td className={`px-2 text-right tabular-nums ${tom || "text-text-muted"}`}>{mi(v.contabilizado)}</td>
      <td className={`px-2 text-right font-bold tabular-nums ${tom}`}>{mi(deltaDe(v, modo))}</td>
      <td className={`border-l border-border-subtle px-2 text-right font-semibold tabular-nums ${tom}`}>{mi(v.compromisso)}</td>
      <td className={`px-2 text-right tabular-nums ${tom || "text-text-muted"}`}>{mi(v.comOc)}</td>
      <td className={`px-2 text-right tabular-nums ${tom || "text-warn"}`}>{mi(v.semOc)}</td>
      <td className={`px-2 text-right font-semibold tabular-nums ${tom || "text-crit"}`}>{mi(v.semEmissao)}</td>
    </>
  );
}

const TH = "px-2 py-2 text-right font-semibold";

/** Cabeçalho comum: primeira coluna (nome), valores, empenho agrupado e colunas finais. */
export function CabecalhoValores({ primeira, modo, extras = 2 }: { primeira: string; modo: ModoDelta; extras?: number }) {
  return (
    <thead>
      <tr className="text-[10px] uppercase tracking-wide text-text-faint">
        <th colSpan={4} />
        <th colSpan={4} className="border-l border-border-subtle px-2 pt-1 text-center font-semibold">Gestão do empenho</th>
        <th colSpan={extras} />
      </tr>
      <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-muted">
        <th scope="col" className="py-2 pr-2 text-left font-semibold">{primeira}</th>
        <th scope="col" className={TH}>Orçamento</th>
        <th scope="col" className={TH} title="Pago + em pagamento">Contabilizado</th>
        <th scope="col" className={TH}>{modo === "liquido" ? "Delta caixa" : "Delta bruto"}</th>
        <th scope="col" className={`${TH} border-l border-border-subtle`} title="Empenho total = compromisso em aberto (mesmo valor do BI)">Empenho</th>
        <th scope="col" className={TH} title="Empenho com OC: OC em aprovação ou aguardando entrega / pagamento">Com OC</th>
        <th scope="col" className={TH} title="Empenho sem OC: RC em aprovação ou negociação / emissão de OC">Sem OC</th>
        <th scope="col" className={TH} title="Parte do delta que nenhum empenho cobre">Sem emissão</th>
        <th scope="col" className="w-28 py-2 text-center font-semibold">Severidade</th>
        {extras > 1 && <th scope="col" className="w-6"><span className="sr-only">Abrir</span></th>}
      </tr>
    </thead>
  );
}
