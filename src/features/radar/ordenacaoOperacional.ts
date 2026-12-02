import type { OperationalRow } from "./operational";

/** Colunas ordenáveis da tabela da Classificação Risco Empenho. */
export type ChaveOrdemOperacional = "rc" | "projeto" | "valor" | "etapa" | "dias" | "entrega" | "proximaAcao" | "previsao";
export type DirecaoOrdem = "asc" | "desc";
export interface OrdemOperacional {
  chave: ChaveOrdemOperacional;
  direcao: DirecaoOrdem;
}

/** Primeiro clique: valores e dias do maior para o menor; textos e datas em ordem crescente. */
export const DIRECAO_INICIAL: Record<ChaveOrdemOperacional, DirecaoOrdem> = {
  rc: "asc", projeto: "asc", valor: "desc", etapa: "asc", dias: "desc", entrega: "asc", proximaAcao: "asc", previsao: "asc",
};

const ORDEM_ETAPA = ["E0", "E1", "E2", "E3", "E4", "E5", "E6", "E7"];
const ORDEM_PREVISAO = { CAIXA_26: 0, EM_RISCO: 1, CAIXA_27: 2, NAO_OCORRE: 3 } as const;

type Valor = string | number | null;

const ACESSORES: Record<ChaveOrdemOperacional, (r: OperationalRow) => Valor> = {
  rc: (r) => r.rc,
  projeto: (r) => r.projectName || null,
  valor: (r) => r.value,
  etapa: (r) => {
    const i = ORDEM_ETAPA.indexOf(r.stage);
    return i >= 0 ? i : null;
  },
  dias: (r) => r.daysInStage,
  // ISO (aaaa-mm-dd) ordena como texto
  entrega: (r) => (r.effectiveCuration?.estimatedDeliveryDate ?? r.tooltip.dataPrometida)?.slice(0, 10) || null,
  proximaAcao: (r) => r.nextAction?.trim() || null,
  previsao: (r) => ORDEM_PREVISAO[r.classification] ?? null,
};

function comparar(a: Valor, b: Valor): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "pt-BR", { sensitivity: "base", numeric: true });
}

/** Ordena sem alterar a lista; vazios sempre no fim, nas duas direções. */
export function ordenarLinhas<T extends OperationalRow>(linhas: T[], ordem: OrdemOperacional): T[] {
  const acessar = ACESSORES[ordem.chave];
  const sinal = ordem.direcao === "asc" ? 1 : -1;
  return [...linhas].sort((x, y) => {
    const a = acessar(x);
    const b = acessar(y);
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return sinal * comparar(a, b) || y.value - x.value;
  });
}

/** Próximo estado ao clicar no cabeçalho: inicial → invertida → sem ordenação (volta à padrão). */
export function proximaOrdem(atual: OrdemOperacional | null, chave: ChaveOrdemOperacional): OrdemOperacional | null {
  if (!atual || atual.chave !== chave) return { chave, direcao: DIRECAO_INICIAL[chave] };
  if (atual.direcao === DIRECAO_INICIAL[chave]) return { chave, direcao: DIRECAO_INICIAL[chave] === "asc" ? "desc" : "asc" };
  return null;
}
