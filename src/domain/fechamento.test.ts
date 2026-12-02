import { describe, it, expect } from "vitest";
import type { ProjetoBase } from "../types/index";
import type { OperationalRow } from "../features/radar/operational";
import { buildFechamento, diasAteFechamento, grupoDoEmpenho, ofensoresDe, ordenarGerencias, projetosPorDelta, severidadeDe, valoresDoProjeto } from "./fechamento";

const mkProjeto = (nome: string, n4Curta: string, gestor: string, orc26: number, real26: number, emPag: number): ProjetoBase => ({
  id: nome, nome, n4: n4Curta.toUpperCase(), n4Curta,
  orcamentoPlurianual: 0, orcamento2026: orc26, orcamento2027: 0, h1_2026: 0, h2_2026: 0,
  realizado2026: real26, emPagamento2026: emPag, realizado2027: 0, emPagamento2027: 0,
  compromisso: 0, origemOrcamento: true, origemRealizado: true,
  gestor, gestorEmail: null, aprovador: null, meses2026: null, meses2027: null,
  aEmitirFonte: null, deltaCaixaFonte: null, executadoMensal2026: null, porRubrica: {},
} as ProjetoBase);

const mkLinha = (valueByProject: Record<string, number>, stage: string, extra: Partial<OperationalRow> = {}): OperationalRow => {
  const value = Object.values(valueByProject).reduce((s, v) => s + v, 0);
  return {
    rc: `RC-${Object.keys(valueByProject)[0]}-${stage}-${value}`, rubricas: [], projectName: Object.keys(valueByProject)[0], n4: "",
    platformManager: null, supplier: "", priority: null, stage, value, valueByProject,
    lineCount: 1, ocCount: 0, daysInStage: null, subState: stage, owner: "", ownerArea: "",
    tooltip: { statusRc: "", statusCompromisso: "", oc: "", comprador: "", dataPrometida: "" },
    forecast: null, forecastPaymentDate: null, suggestedPaymentDate: null, isEarlyException: false,
    confidence: null, nextAction: null, isResidual: false,
    classification: "CAIXA_26", isClassificationConfirmed: false,
    ...extra,
  } as OperationalRow;
};

const projetos = [
  mkProjeto("Alfa", "Captação", "Marcelo", 1_000_000, 300_000, 100_000),
  mkProjeto("Beta", "Captação", "Marcelo", 500_000, 100_000, 0),
  mkProjeto("Gama", "Pós", "Wagner", 200_000, 230_000, 0),
  mkProjeto("Delta", "Pós", "Wagner", 300_000, 0, 0),
  mkProjeto("Epsilon", "Pós", "Wagner", 500_000, 0, 0),
];

const linhas: OperationalRow[] = [
  mkLinha({ Alfa: 200_000 }, "E2", { owner: "Comprador A", nextAction: "Cobrar cotação" }),
  mkLinha({ Alfa: 100_000 }, "E5"),
  mkLinha({ Beta: 350_000 }, "E4", { subState: "E4_ATRASADO" }),
  mkLinha({ Beta: 150_000 }, "E6"),
  mkLinha({ Beta: 80_000 }, "E1"),
  mkLinha({ Beta: 999_000 }, "E7"),
  mkLinha({ Delta: 50_000 }, "E2", { classification: "NAO_OCORRE", isClassificationConfirmed: true }),
  mkLinha({ Epsilon: 300_000 }, "E1", { owner: "Aprovador X" }),
  mkLinha({ Epsilon: 100_000 }, "E2"),
];

const f = buildFechamento(projetos, linhas, undefined, []);
const perto = (a: number, b: number) => expect(a).toBeCloseTo(b, 2);

describe("grupoDoEmpenho", () => {
  it("segue as etapas da Classificação: com OC = OC em aprovação e aguardando; sem OC = RC em aprovação e negociação", () => {
    const g = (stage: string, statusCompromisso = "") => grupoDoEmpenho({ stage, tooltip: { statusRc: "", statusCompromisso, oc: "", comprador: "", dataPrometida: "" } });
    expect(["E3", "E4", "E5", "E6"].map((s) => g(s))).toEqual(["COM_OC", "COM_OC", "COM_OC", "COM_OC"]);
    expect([g("E1"), g("E2"), g("E4", "INCOMPLETE")]).toEqual(["SEM_OC", "SEM_OC", "SEM_OC"]);
    expect([g("E7"), g("E4", "CANCELLED"), g("RESIDUAL", "CANCELLED")]).toEqual([null, null, null]);
    const comOc = (stage: string) => grupoDoEmpenho({ stage, tooltip: { statusRc: "", statusCompromisso: "CLOSED", oc: "OC1", comprador: "", dataPrometida: "" } });
    expect([g("RESIDUAL"), g("DESCONHECIDA"), comOc("RESIDUAL")]).toEqual(["SEM_OC", "SEM_OC", "COM_OC"]);
  });
});

describe("buildFechamento: identidades", () => {
  it("empenho = com OC + sem OC (inteiro); delta bruto = coberto com OC + coberto só sem OC + sem emissão", () => {
    for (const p of [...f.porProjeto, f.total]) perto(p.compromisso, p.comOc + p.semOc);
    for (const p of f.porProjeto) perto(p.deltaBruto, Math.min(Math.max(0, p.comOc), p.deltaBruto) + p.semOcNoDelta + p.semEmissao + p.excecao);
    perto(f.total.deltaBruto, 1_800_000);
    perto(f.total.comOc, 600_000);
    perto(f.total.semOc, 730_000);
    perto(f.total.compromisso, 1_330_000);
    perto(f.total.semOcNoDelta, 650_000);
    perto(f.total.semEmissao, 650_000);
  });

  it("delta líquido = orçamento − contabilizado = bruto − caixa acima do BG", () => {
    perto(f.total.deltaLiquido, f.total.bg - f.total.contabilizado);
    perto(f.total.deltaLiquido, f.total.deltaBruto - f.total.caixaAcimaBg);
    perto(f.total.caixaAcimaBg, 30_000);
    expect(f.total.projetosAcimaBg).toBe(1);
    expect(f.total.projetosAbaixoBg).toBe(4);
  });

  it("Σ gerências = total", () => {
    perto(f.porGerencia.reduce((s, g) => s + g.semEmissao, 0), f.total.semEmissao);
    perto(f.porGerencia.reduce((s, g) => s + g.semOc, 0), f.total.semOc);
    expect(f.porGerencia.reduce((s, g) => s + g.projetos, 0)).toBe(projetos.length);
  });
});

describe("buildFechamento: alocação por projeto", () => {
  it("com OC cobre primeiro, depois sem OC; o resto é sem emissão", () => {
    const a = f.porProjeto[0];
    perto(a.deltaBruto, 600_000);
    perto(a.comOc, 100_000);
    perto(a.semOc, 200_000);
    perto(a.semEmissao, 300_000);
    expect(a.motivo).toBe("SEM_EMISSAO");
    expect(a.responsavel).toBe("Marcelo");
    expect(a.proximaAcao).toBe("Cobrar cotação");
  });

  it("empenho acima do delta vira excedente; em pagamento não conta", () => {
    const b = f.porProjeto[1];
    perto(b.comOc, 500_000);
    perto(b.semOc, 80_000);
    perto(b.semOcNoDelta, 0);
    perto(b.excedente, 180_000);
    perto(b.compromisso, 580_000);
    expect(b.motivo).toBeNull();
  });

  it("compromisso residual conta no empenho, como o Compromisso do BI", () => {
    const r = buildFechamento([mkProjeto("Zeta", "Pós", "Wagner", 300_000, 0, 0)], [
      mkLinha({ Zeta: 120_000 }, "RESIDUAL", { isResidual: true, tooltip: { statusRc: "", statusCompromisso: "CLOSED FOR RECEIVING", oc: "OC9", comprador: "", dataPrometida: "" } }),
      mkLinha({ Zeta: 500_000 }, "E2"),
    ], 100_000, []);
    const z = r.porProjeto[0];
    perto(z.compromisso, 620_000);
    perto(z.comOc, 120_000);
    perto(z.semOc, 500_000);
    perto(z.semOcNoDelta, 180_000);
    perto(z.semEmissao, 0);
    perto(z.excedente, 320_000);
  });

  it("ignora a curadoria: RC marcada Não ocorre continua contando pela etapa", () => {
    const d = f.porProjeto[3];
    perto(d.semOc, 50_000);
    perto(d.semEmissao, 250_000);
  });

  it("motivo pela etapa de maior valor sem OC e responsável da etapa", () => {
    const e = f.porProjeto[4];
    perto(e.semOc, 400_000);
    perto(e.semEmissao, 100_000);
    expect(e.motivo).toBe("RC_APROVACAO");
    expect(e.responsavel).toBe("Aprovador X");
  });

  it("projeto acima do BG não tem delta bruto nem motivo", () => {
    const g = f.porProjeto[2];
    perto(g.deltaBruto, 0);
    expect(g.motivo).toBeNull();
  });

  it("valoresDoProjeto mostra o empenho negativo como veio, mas ele não reduz a cobertura", () => {
    const v = valoresDoProjeto({ orcamento2026: 100, realizado2026: 0, emPagamento2026: 0 }, -50, 30);
    perto(v.comOc, -50);
    perto(v.compromisso, -20);
    perto(v.semOcNoDelta, 30);
    perto(v.semEmissao, 70);
  });
});

describe("ordem e ofensores", () => {
  it("gerências por sem emissão, depois sem OC, depois delta", () => {
    const base = valoresDoProjeto({ orcamento2026: 0, realizado2026: 0, emPagamento2026: 0 }, 0, 0);
    const xs = ordenarGerencias([
      { ...base, semEmissao: 1, semOcNoDelta: 9, deltaBruto: 1, nome: "a" },
      { ...base, semEmissao: 2, semOcNoDelta: 0, deltaBruto: 0, nome: "b" },
      { ...base, semEmissao: 1, semOcNoDelta: 9, deltaBruto: 5, nome: "c" },
    ]);
    expect(xs.map((x) => x.nome)).toEqual(["b", "c", "a"]);
    expect(f.porGerencia[0].gerencia).toBe("Pós");
  });

  it("ofensores filtram pela gerência e respeitam o limiar", () => {
    expect(ofensoresDe(f, null).map((p) => p.projeto)).toEqual(["Alfa", "Epsilon", "Delta"]);
    expect(ofensoresDe(f, "Captação").map((p) => p.projeto)).toEqual(["Alfa"]);
    expect(ofensoresDe(f, null, 400_000).map((p) => p.projeto)).toEqual(["Alfa", "Epsilon"]);
  });
});

describe("diasAteFechamento", () => {
  it("conta dias corridos até 14/12 e não fica negativo", () => {
    expect(diasAteFechamento(new Date(2026, 11, 1, 17, 13))).toBe(13);
    expect(diasAteFechamento(new Date(2026, 11, 14))).toBe(0);
    expect(diasAteFechamento(new Date(2026, 11, 20))).toBe(0);
  });
});

describe("severidadeDe", () => {
  it("alta com sem emissão a partir de 100 mil, média só com sem OC, baixa abaixo", () => {
    expect(severidadeDe({ semEmissao: 100_000, semOcNoDelta: 0 })).toBe("ALTA");
    expect(severidadeDe({ semEmissao: 99_999, semOcNoDelta: 100_000 })).toBe("MEDIA");
    expect(severidadeDe({ semEmissao: 90_000, semOcNoDelta: 5_000 })).toBe("BAIXA");
    expect(f.porGerencia.map((g) => severidadeDe(g))).toEqual(["ALTA", "ALTA"]);
  });
});

describe("exceções", () => {
  it("projeto em exceção sai do risco e o delta vira exceção, mantendo as identidades", () => {
    const fx = buildFechamento(projetos, linhas, undefined, [{ projeto: "alfa", motivo: "pago fora do sistema" }]);
    const a = fx.porProjeto[0];
    perto(a.excecao, 600_000);
    perto(a.emRisco, 0);
    perto(a.semOcNoDelta + a.semEmissao, 0);
    perto(a.compromisso, 300_000);
    expect(a.motivo).toBeNull();
    expect(a.excecaoMotivo).toBe("pago fora do sistema");
    perto(fx.total.compromisso, f.total.compromisso);
    perto(fx.total.deltaLiquido, f.total.deltaLiquido);
    expect(ofensoresDe(fx, null).map((p) => p.projeto)).toEqual(["Epsilon", "Delta"]);
  });
});

describe("projetosPorDelta", () => {
  it("ordena pelo maior delta; o líquido põe por último quem já passou do BG", () => {
    expect(projetosPorDelta(f, null).map((p) => p.projeto)).toEqual(["Alfa", "Epsilon", "Beta", "Delta", "Gama"]);
    expect(projetosPorDelta(f, "Pós").map((p) => p.projeto)).toEqual(["Epsilon", "Delta", "Gama"]);
    expect(projetosPorDelta(f, null, "bruto").at(-1)?.projeto).toBe("Gama");
  });
});
