/** R$ milhões com uma casa, sem prefixo (o cabeçalho diz a unidade). */
export const mi = (v: number) => (v / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
