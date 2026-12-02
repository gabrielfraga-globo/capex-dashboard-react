import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { attachPaymentsSection, buildPaymentsSection, overlapReport, parsePaymentCsv, paymentReport, reconciliationVsAggregate } from "./payment";

const paymentFixture = readFileSync(new URL("./__fixtures__/realizado-detalhado-HEAD-7e3db7b.csv", import.meta.url), "utf8");
const bundleFixture = JSON.parse(
  readFileSync(new URL("./__fixtures__/radar-bundle-2026-09-25T16-51-32Z.json", import.meta.url), "utf8")
) as { commitments: Array<{ rc: string; sourceValue: number; systemStatus: string; oc: string; projectId: string }> };
const aggregateFixture = readFileSync(new URL("./__fixtures__/realizado-agregado-2026-09-26.csv", import.meta.url), "utf8");

describe("paymentReport", () => {
  it("oráculo do Realizado_Detalhado.csv em 2026", () => {
    const records = parsePaymentCsv(paymentFixture);
    const report = paymentReport(records);

    expect(report.lines).toBe(3986);
    expect(report.pending).toBeCloseTo(8210831.11, 2);
    expect(report.byStage.E7.lines).toBe(346);
    expect(report.byStage.E7.pending).toBeCloseTo(8210831.11, 2);
    expect(report.byStage.E8.lines).toBe(3510);
    expect(report.byStage.E8.paid).toBeCloseTo(72386783.47, 2);
    expect(report.e7DistinctRcCount).toBe(130);
    expect(report.withoutRcLines).toBe(64);
    expect(report.withoutRcValue).toBeCloseTo(-37131.87, 2);
    expect(report.ignoredLines).toBe(130);
    expect(report.paidAndPendingTogether).toBe(0);
  });

  it("parseia valores decimais e datas de emissão da nota fiscal de forma estável", () => {
    const records = parsePaymentCsv([
      "REQ_COMPRA;NOTA_FISCAL;NF_DTPAGAMENTO;Realizado_Pago;Realizado_Pendente",
      "RC-1;NF-20240615-001;2024-06-15;1234,56;0",
      "RC-2;NF-20240616-002;20240616;0;987,65",
      "RC-3;NF-20240615-999;2024-06-15;0;0",
      "RC-4;NF-SEM-DATA;2024-06-15;0;25,00",
      "RC-5;NF-20240617-001;2024-06-15;0;0",
      "RC-6;;2024-06-15;10,00;0",
    ].join("\n"));

    expect(records[0].nfIssueDate).toBe("2024-06-15");
    expect(records[0].paymentDate).toBe("2024-06-15");
    expect(records[0].paid).toBeCloseTo(1234.56, 2);
    expect(records[1].pending).toBeCloseTo(987.65, 2);
    expect(records[1].nfIssueDate).toBe("2024-06-16");
    expect(records[2].nfIssueDate).toBe("2024-06-15");
    expect(records[3].nfIssueDate).toBeNull();
    expect(records[4].paid).toBe(0);
    expect(records[4].pending).toBe(0);
    expect(records[5].rc).toBe("RC-6");
    expect(records[5].paid).toBeCloseTo(10, 2);
  });
});

describe("buildPaymentsSection", () => {
  it("soma o já pago por RC (paidByRc), ignorando linhas sem RC e só pendentes", () => {
    const section = buildPaymentsSection(parsePaymentCsv([
      "REQ_COMPRA;NOTA_FISCAL;NF_DTPAGAMENTO;Realizado_Pago;Realizado_Pendente",
      "RC-1;NF-1;2026-09-08;100,10;0",
      "RC-1;NF-2;2026-10-26;200,20;0",
      "RC-1;NF-3;2026-11-24;0;50",
      "RC-2;NF-4;2026-11-24;0;70",
      ";NF-5;2026-11-24;30;0",
    ].join("\n")));
    expect(section.paidByRc).toEqual({ "RC-1": 300.3 });
  });

  it("usa o oráculo de pagamentos do Realizado_Detalhado.csv em 2026", () => {
    const records = parsePaymentCsv(paymentFixture);
    const section = buildPaymentsSection(records);

    expect(section.generatedFrom).toBe("Realizado_Detalhado.csv");
    expect(section.totals.pending).toBeCloseTo(8210831.11, 2);
    expect(section.totals.inPaymentLines).toBe(346);
    expect(section.totals.inPaymentRcs).toBe(130);
    expect(section.totals.paid).toBeCloseTo(72386783.47, 2);
    expect(section.totals.withoutRcLines).toBe(64);
    expect(section.totals.withoutRcValue).toBeCloseTo(-37131.87, 2);
    expect(section.inPayment.every((record) => record.pending !== 0)).toBe(true);
  });

  it("contem somente registros com pending diferente de zero", () => {
    const records = parsePaymentCsv(paymentFixture);
    const section = buildPaymentsSection(records);

    expect(section.inPayment.length).toBe(section.totals.inPaymentLines);
    expect(section.inPayment.every((record) => record.pending !== 0)).toBe(true);
    expect(section.inPayment.some((record) => record.pending === 0)).toBe(false);
  });

  it("falha em CSV vazio ou inválido e o chamador não define payments", () => {
    const invalidCases = [null, "", "REQ_COMPRA;NOTA_FISCAL\n", "REQ_COMPRA;NOTA_FISCAL\nRC-1;NF-1\n", "REQ_COMPRA;NOTA_FISCAL\nRC-1;NaN\n"] as const;

    for (const value of invalidCases) {
      const bundle = { generatedAt: "2026-09-25T00:00:00.000Z" };
      const result = attachPaymentsSection(bundle, value === null ? null : value);
      expect(result.status).toBe("skipped");
      expect("payments" in result.bundle).toBe(false);
    }

    expect(() => buildPaymentsSection([])).toThrow(/sem linhas de pagamento/i);
  });
});

describe("overlapReport", () => {
  it("sobrepõe os pagamentos por RC com o bundle e ordena por valor em pagamento", () => {
    const records = parsePaymentCsv(paymentFixture);
    const overlap = overlapReport(bundleFixture as any, records, { referenceDate: "2026-09-25" });

    expect(overlap.rcCount).toBe(38);
    expect(overlap.totalPaymentValue).toBeCloseTo(3777304.10, 2);
    expect(overlap.totalCommitmentValue).toBeCloseTo(7620825.25, 2);
    expect(overlap.rows.length).toBe(38);
    expect(overlap.rows[0].paymentValue).toBeGreaterThanOrEqual(overlap.rows[1]?.paymentValue ?? 0);
    expect(overlap.byDominantStage.E5?.lines ?? 0).toBe(21);
    expect(overlap.byDominantStage.E5?.paymentValue ?? 0).toBeCloseTo(3183902.90, 2);
    expect(overlap.byDominantStage.RESIDUAL?.lines ?? 0).toBe(6);
    expect(overlap.byDominantStage.RESIDUAL?.paymentValue ?? 0).toBeCloseTo(431827.65, 2);
    expect(overlap.byDominantStage.E4?.lines ?? 0).toBe(10);
    expect(overlap.byDominantStage.E4?.paymentValue ?? 0).toBeCloseTo(158559.01, 2);
    expect(overlap.byDominantStage.E3?.lines ?? 0).toBe(1);
    expect(overlap.byDominantStage.E3?.paymentValue ?? 0).toBeCloseTo(3014.54, 2);

    const totalDominantRc = (overlap.byDominantStage.E5?.lines ?? 0)
      + (overlap.byDominantStage.RESIDUAL?.lines ?? 0)
      + (overlap.byDominantStage.E4?.lines ?? 0)
      + (overlap.byDominantStage.E3?.lines ?? 0);
    expect(totalDominantRc).toBe(38);

    const values = Object.values(overlap.byDominantStage).map((item) => item.paymentValue);
    const totalValue = values.reduce((sum, value) => sum + value, 0);
    expect(totalValue).toBeCloseTo(overlap.totalPaymentValue, 2);
    for (const row of overlap.rows) {
      expect(row.dominantStageValue).toBeLessThanOrEqual(Math.max(row.commitmentValue, 0) + 0.01);
      const stageSum = Object.values(row.stages).reduce((sum, count) => sum + count, 0);
      expect(stageSum).toBeGreaterThanOrEqual(1);
    }
  });

  it("aplica a regra residual quando CLOSED FOR RECEIVING está vencido pela data prometida", () => {
    const bundle = {
      commitments: [
        {
          rc: "RCGRJ10485649",
          oc: "OC-1",
          projectId: "PPM-1",
          projectName: "Projeto Residual",
          rubrica: "RUBRICA",
          supplier: "Fornecedor",
          systemStatus: "CLOSED FOR RECEIVING",
          systemNeedDate: "2025-01-01",
          systemPromisedDate: "2025-04-11",
          sourceValue: 1000,
          lineCount: 1,
          details: [
            {
              idPpm: "PPM-1",
              nomeLb: "Projeto Residual",
              rubrica: "RUBRICA",
              reqCompra: "RCGRJ10485649",
              ordemCompra: "OC-1",
              fornecedor: "Fornecedor",
              comprador: "Comprador",
              statusCompromisso: "CLOSED FOR RECEIVING",
              statusRc: "APPROVED",
              dataNecessidade: "2025-01-01",
              dataPrometida: "2025-04-11",
              valorCompromisso: 1000,
            },
          ],
        },
      ],
    } as any;

    const payments = [{
      rc: "RCGRJ10485649",
      nf: "NF-001",
      nfIssueDate: "2026-01-01",
      paymentDate: "2026-01-01",
      paid: 0,
      pending: 900,
      projectName: "Projeto Residual",
      n4: null,
      rubrica: null,
      approver: null,
      withoutRc: false,
    }];

    const overlap = overlapReport(bundle, payments, { referenceDate: "2026-09-25" });
    expect(overlap.rows[0].dominantStage).toBe("RESIDUAL");
    expect(overlap.rows[0].dominantStageValue).toBeCloseTo(1000, 2);
  });
});

describe("reconciliationVsAggregate", () => {
  it("compara detalhado com agregado e mostra a contribuição das linhas sem RC", () => {
    const records = parsePaymentCsv(paymentFixture);
    const reconciliation = reconciliationVsAggregate(records, aggregateFixture);

    expect(reconciliation.detailed.paid).toBeCloseTo(72386783.47, 2);
    expect(reconciliation.detailed.pending).toBeCloseTo(8210831.11, 2);
    expect(reconciliation.aggregate.paid).toBeCloseTo(72423915.30, 2);
    expect(reconciliation.aggregate.pending).toBeCloseTo(8210831.12, 2);
    expect(reconciliation.totalDifference.paid).toBeCloseTo(-37131.83, 2);
    expect(reconciliation.residual.paid).toBeCloseTo(0, 2);
    expect(reconciliation.withoutRc.paid).toBeCloseTo(-37131.83, 2);
    expect(reconciliation.remainingAfterWithoutRc.paid).toBeCloseTo(0, 2);
  });
});
