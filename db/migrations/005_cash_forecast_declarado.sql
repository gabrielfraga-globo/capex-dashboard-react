-- ============================================================
-- 005: caixa declarado pelo gestor (CAIXA_EXERCICIO / CAIXA_PROXIMO_EXERCICIO)
-- ============================================================

ALTER TABLE commitment_curation
    DROP CONSTRAINT IF EXISTS commitment_curation_cash_forecast_chk;

-- CONFIRMED exige data, exceto quando o caixa é declarado como CAIXA_EXERCICIO (spec 4, teste 8).
ALTER TABLE commitment_curation
    DROP CONSTRAINT IF EXISTS confirmed_exige_data;

ALTER TABLE commitment_curation
    ADD CONSTRAINT confirmed_exige_data
    -- COALESCE: com cash_forecast NULL a comparação dá NULL, e CHECK aceita NULL.
    CHECK (po_status <> 'CONFIRMED' OR estimated_delivery_date IS NOT NULL OR COALESCE(cash_forecast = 'CAIXA_EXERCICIO', FALSE));

ALTER TABLE commitment_curation
    ADD CONSTRAINT commitment_curation_cash_forecast_chk
    CHECK (
        cash_forecast IS NULL
        OR cash_forecast IN ('CAIXA_EXERCICIO', 'CAIXA_PROXIMO_EXERCICIO')
        OR (cash_forecast = 'NAO_OCORRE' AND non_occurrence_reason IS NOT NULL)
    );
