import { create } from "zustand";

/**
 * Estado de tela da Visão Diretoria, guardado fora da página para sobreviver à navegação:
 * ao ir para a Classificação ("Ver RCs") e voltar, a tela reabre como estava.
 * Só memória: um F5 volta ao padrão (seções fechadas, delta líquido).
 */
interface DiretoriaUiState {
  modo: "liquido" | "bruto";
  riscoAberto: boolean;
  ofensoresAberto: boolean;
  /** Gerências com o drill de projetos aberto. */
  gerenciasAbertas: string[];
  /** Gerências com "Ver todos os projetos" ligado. */
  gerenciasCompletas: string[];
  ofensoresTodos: boolean;
  /** Gravado ao sair por um atalho (Ver RCs): reabre o painel do projeto e a rolagem na volta. */
  retorno: { projeto: string | null; scrollTop: number } | null;
  atualizar: (parcial: Partial<Omit<DiretoriaUiState, "atualizar">>) => void;
}

export const useDiretoriaUi = create<DiretoriaUiState>((set) => ({
  modo: "liquido",
  riscoAberto: false,
  ofensoresAberto: false,
  gerenciasAbertas: [],
  gerenciasCompletas: [],
  ofensoresTodos: false,
  retorno: null,
  atualizar: (parcial) => set(parcial),
}));

/** Liga/desliga um item numa lista sem repetição. */
export const alternarItem = (lista: string[], item: string): string[] =>
  lista.includes(item) ? lista.filter((x) => x !== item) : [...lista, item];
