import { useEffect, useState } from "react";

/**
 * Roteamento mínimo baseado em History API, sem dependências novas.
 * Suficiente para uma única rota adicional (/radar) ao lado do app existente.
 */
const NAVIGATE_EVENT = "capex:navigate";

/** Estado gravado em cada navegação: de onde veio e, opcionalmente, uma busca do recorte aplicada pelo atalho. */
export interface OrigemNavegacao {
  from?: string;
  /** Busca do recorte antes do atalho (para restaurar na volta). */
  buscaAnterior?: string;
  /** Busca aplicada pelo atalho. */
  buscaDefinida?: string;
}

export function navigate(path: string, estado: Omit<OrigemNavegacao, "from"> = {}): void {
  if (window.location.pathname === path) return;
  const origem: OrigemNavegacao = { from: window.location.pathname, ...estado };
  window.history.pushState(origem, "", path);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

/** Origem da página atual, quando ela foi aberta por `navigate` dentro do app. */
export function origemNavegacao(): OrigemNavegacao | null {
  const st = window.history.state as OrigemNavegacao | null;
  return st && typeof st.from === "string" ? st : null;
}

/** Volta para a tela de origem (histórico do navegador) ou, sem origem, para `fallback`. */
export function voltar(fallback = "/"): void {
  if (origemNavegacao()) window.history.back();
  else navigate(fallback);
}

export function useCurrentPath(): string {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const atualizar = () => setPath(window.location.pathname);
    window.addEventListener("popstate", atualizar);
    window.addEventListener(NAVIGATE_EVENT, atualizar);
    return () => {
      window.removeEventListener("popstate", atualizar);
      window.removeEventListener(NAVIGATE_EVENT, atualizar);
    };
  }, []);

  return path;
}
