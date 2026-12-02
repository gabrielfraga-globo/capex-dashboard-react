import { describe, it, expect } from "vitest";
import { mapearPlanilhaTimes, type LinhaPlanilhaTimes } from "./mapearPlanilhaTimes";

const c = (rc: string, oc: string, ppm: string, valor: number) => ({
  commitmentKey: `RC:${rc}|OC:${oc}|PPM:${ppm}`, rc, oc, projectId: ppm, projectName: "P", rubrica: "SOLUÇÃO", supplier: "F",
  systemStatus: "OPEN", systemPromisedDate: null, systemNeedDate: null, sourceValue: valor, lineCount: 1, details: [],
});
const bundle = {
  commitments: [c("RC1", "OC1", "1", 100), c("RC2", "OCGCP1", "1", 200), c("RC2", "OCGCP2", "1", 300)],
} as never;

const linha = (extra: Partial<LinhaPlanilhaTimes>): LinhaPlanilhaTimes => ({
  linha: 10, rc: "RC1", oc: null, po: "Ana", valor: 1, projeto: "P", escopo: "", status: "Aguardando Chegada",
  prioridade: "Alta", chegada: "2026-11-20", pagamento: "2026-12-15", ...extra,
});

describe("mapearPlanilhaTimes", () => {
  it("com as duas datas faz duas chamadas: decisão (pagamento) e depois a chegada informada", () => {
    const [it] = mapearPlanilhaTimes([linha({})], bundle, "01/12/2026");
    expect(it.chamadas).toHaveLength(2);
    const [decisao, operacional] = it.chamadas;
    expect(decisao.forecastPaymentDate).toBe("2026-12-15");
    expect(decisao.exerciseYear).toBe(2026);
    expect(operacional.estimatedDeliveryDate).toBe("2026-11-20");
    expect(operacional.forecastPaymentDate).toBeUndefined();
    expect("poStatus" in operacional).toBe(false);
    expect(operacional.priority).toBe("ALTA");
    expect(operacional.nextAction).toBe("Aguardando Chegada");
    expect(operacional.physicalArrival).toBeUndefined();
    expect(operacional.targets).toEqual([{ commitmentKey: "RC:RC1|OC:OC1|PPM:1", sourceValue: 100 }]);
  });

  it("sem data de pagamento faz só a chamada operacional, com status pela chegada", () => {
    const [it] = mapearPlanilhaTimes([linha({ pagamento: null, chegada: "2026-11-10" })], bundle, "x");
    expect(it.chamadas).toHaveLength(1);
    expect(it.chamadas[0].poStatus).toBe("CONFIRMED");
    expect(it.chamadas[0].forecastPaymentDate).toBeUndefined();
  });

  it("filtra as chaves pela OC citada na linha", () => {
    const [it] = mapearPlanilhaTimes([linha({ rc: "RC2", oc: " OCGCP2 " })], bundle, "x");
    expect(it.chaves).toEqual(["RC:RC2|OC:OCGCP2|PPM:1"]);
    expect(it.saldoBi).toBe(300);
  });

  it("aguardando pagamento marca chegada física; prioridade média com acento", () => {
    const [it] = mapearPlanilhaTimes([linha({ status: "Aguardando  pagamento ", prioridade: "Média" })], bundle, "x");
    expect(it.chamadas.every((c) => c.physicalArrival === true)).toBe(true);
    expect(it.chamadas[0].priority).toBe("MEDIA");
  });

  it("não grava data impossível e não grava RC fora do BI", () => {
    const [a, b] = mapearPlanilhaTimes([linha({ chegada: "3036-12-07", pagamento: null }), linha({ rc: "RC9" })], bundle, "x");
    expect(a.chamadas[0].estimatedDeliveryDate).toBeNull();
    expect(a.chamadas[0].poStatus).toBe("NO_VISIBILITY");
    expect(a.avisos.join()).toContain("inválida");
    expect(b.chamadas).toEqual([]);
  });
});
