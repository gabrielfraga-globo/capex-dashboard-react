import { describe, expect, it } from "vitest";
import { criarPoolDeTeste } from "./testDb";

function inserirComCaixa(
  pool: ReturnType<typeof criarPoolDeTeste>,
  key: string,
  cashForecast: string | null,
  nonOccurrenceReason: string | null = null,
  estimatedDeliveryDate: string | null = "2026-11-20"
) {
  return pool.query(
    `INSERT INTO commitment_curation (
       commitment_key, estimated_delivery_date, po_status, notes, source_value_at_curation,
       curation_level, inherited_from_key, updated_by, updated_at,
       cash_forecast, non_occurrence_reason
     ) VALUES ($1, $4, 'CONFIRMED', null, 1000,
       'RC', null, 'tester', '2026-09-26T00:00:00.000Z', $2, $3)`,
    [key, cashForecast, nonOccurrenceReason, estimatedDeliveryDate]
  );
}

describe("005_cash_forecast_declarado migration constraints", () => {
  it("aceita caixa do exercício e do próximo exercício declarados", async () => {
    const pool = criarPoolDeTeste();

    await expect(inserirComCaixa(pool, "RC:RC1|OC:OC1|PPM:1", "CAIXA_EXERCICIO")).resolves.toBeDefined();
    await expect(inserirComCaixa(pool, "RC:RC2|OC:OC2|PPM:2", "CAIXA_PROXIMO_EXERCICIO")).resolves.toBeDefined();
    await expect(inserirComCaixa(pool, "RC:RC3|OC:OC3|PPM:3", null)).resolves.toBeDefined();
  });

  it("rejeita valor de cash_forecast fora do conjunto declarado", async () => {
    const pool = criarPoolDeTeste();

    await expect(inserirComCaixa(pool, "RC:RC4|OC:OC4|PPM:4", "CAIXA_2028")).rejects.toThrow();
  });

  it("exige non_occurrence_reason para NAO_OCORRE", async () => {
    const pool = criarPoolDeTeste();

    await expect(inserirComCaixa(pool, "RC:RC5|OC:OC5|PPM:5", "NAO_OCORRE")).rejects.toThrow();
    await expect(inserirComCaixa(pool, "RC:RC6|OC:OC6|PPM:6", "NAO_OCORRE", "CANCELAR")).resolves.toBeDefined();
  });

  it("rejeita CONFIRMED sem data e sem cash_forecast", async () => {
    const pool = criarPoolDeTeste();

    await expect(inserirComCaixa(pool, "RC:RC7|OC:OC7|PPM:7", null, null, null)).rejects.toThrow();
  });

  it("aceita CONFIRMED sem data quando cash_forecast é CAIXA_EXERCICIO", async () => {
    const pool = criarPoolDeTeste();

    await expect(inserirComCaixa(pool, "RC:RC8|OC:OC8|PPM:8", "CAIXA_EXERCICIO", null, null)).resolves.toBeDefined();
  });
});
