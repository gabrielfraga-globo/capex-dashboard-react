/**
 * Projetos tirados do risco do fechamento por decisão de negócio.
 * O delta continua aparecendo (é o que o BI mostra), mas sai de "sem OC" e "sem emissão".
 * Para incluir ou tirar um projeto, edite esta lista (nome igual ao do BI).
 */
export interface ExcecaoFechamento {
  projeto: string;
  motivo: string;
}

export const EXCECOES_FECHAMENTO: ExcecaoFechamento[] = [
  {
    projeto: "Escritório Londres",
    motivo: "Caixa já cumprido: pagamento feito em Londres, sem registro no sistema Brasil (gap sistêmico).",
  },
];
