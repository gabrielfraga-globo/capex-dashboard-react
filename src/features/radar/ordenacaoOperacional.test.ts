import { describe, it, expect } from "vitest";
import type { OperationalRow } from "./operational";
import { ordenarLinhas, proximaOrdem } from "./ordenacaoOperacional";

const linha = (rc: string, extra: Partial<OperationalRow>): OperationalRow =>
  ({
    rc, rubricas: [], projectName: "", n4: "", platformManager: null, supplier: "", priority: null, stage: "E4", value: 0,
    lineCount: 1, ocCount: 0, daysInStage: null, subState: "E4", owner: "", ownerArea: "",
    tooltip: { statusRc: "", statusCompromisso: "", oc: "", comprador: "", dataPrometida: "" },
    forecast: null, forecastPaymentDate: null, suggestedPaymentDate: null, isEarlyException: false,
    confidence: null, nextAction: null, isResidual: false, classification: "CAIXA_26", isClassificationConfirmed: false,
    ...extra,
  }) as OperationalRow;

const linhas = [
  linha("RC2", { value: 300, stage: "E2", daysInStage: 5, projectName: "Beta", tooltip: { statusRc: "", statusCompromisso: "", oc: "", comprador: "", dataPrometida: "2026-12-10" } }),
  linha("RC1", { value: 900, stage: "E5", daysInStage: null, projectName: "alfa", classification: "CAIXA_27" }),
  linha("RC10", { value: 100, stage: "E1", daysInStage: 30, projectName: "Gama", tooltip: { statusRc: "", statusCompromisso: "", oc: "", comprador: "", dataPrometida: "2026-12-01" } }),
];
const rcs = (xs: OperationalRow[]) => xs.map((x) => x.rc);

describe("ordenarLinhas", () => {
  it("ordena por valor, etapa, projeto (sem diferenciar maiúsculas) e RC (numérico)", () => {
    expect(rcs(ordenarLinhas(linhas, { chave: "valor", direcao: "desc" }))).toEqual(["RC1", "RC2", "RC10"]);
    expect(rcs(ordenarLinhas(linhas, { chave: "etapa", direcao: "asc" }))).toEqual(["RC10", "RC2", "RC1"]);
    expect(rcs(ordenarLinhas(linhas, { chave: "projeto", direcao: "asc" }))).toEqual(["RC1", "RC2", "RC10"]);
    expect(rcs(ordenarLinhas(linhas, { chave: "rc", direcao: "asc" }))).toEqual(["RC1", "RC2", "RC10"]);
  });

  it("vazios ficam no fim nas duas direções", () => {
    expect(rcs(ordenarLinhas(linhas, { chave: "dias", direcao: "desc" }))).toEqual(["RC10", "RC2", "RC1"]);
    expect(rcs(ordenarLinhas(linhas, { chave: "dias", direcao: "asc" }))).toEqual(["RC2", "RC10", "RC1"]);
    expect(rcs(ordenarLinhas(linhas, { chave: "entrega", direcao: "asc" }))).toEqual(["RC10", "RC2", "RC1"]);
  });

  it("não altera a lista original", () => {
    const copia = [...linhas];
    ordenarLinhas(linhas, { chave: "valor", direcao: "asc" });
    expect(linhas).toEqual(copia);
  });
});

describe("proximaOrdem", () => {
  it("cicla entre direção inicial, invertida e sem ordenação", () => {
    const a = proximaOrdem(null, "valor");
    expect(a).toEqual({ chave: "valor", direcao: "desc" });
    const b = proximaOrdem(a, "valor");
    expect(b).toEqual({ chave: "valor", direcao: "asc" });
    expect(proximaOrdem(b, "valor")).toBeNull();
    expect(proximaOrdem(b, "rc")).toEqual({ chave: "rc", direcao: "asc" });
  });
});
