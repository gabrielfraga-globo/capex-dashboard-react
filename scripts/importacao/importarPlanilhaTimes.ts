/**
 * Carga da planilha dos times na curadoria (PUT /api/curation/rc/:rc).
 *
 * Uso (PowerShell, na raiz do projeto):
 *   npx tsx scripts/importacao/importarPlanilhaTimes.ts                       # só mostra o plano (não grava)
 *   npx tsx scripts/importacao/importarPlanilhaTimes.ts --aplicar --url https://<preview>.vercel.app --email voce@empresa
 *
 * Por padrão não sobrescreve RC que já tem curadoria; use --sobrescrever para gravar mesmo assim.
 * Se o site exigir login da Vercel, defina VERCEL_AUTOMATION_BYPASS_SECRET antes de rodar.
 * --linhas 10,18,47 restringe a carga a essas linhas da planilha.
 * Entrada: scripts/importacao/planilha-times-q4.json (gerado da planilha) e public/data/radar-bundle.json.
 */
import { readFileSync } from "node:fs";
import { mapearPlanilhaTimes, type LinhaPlanilhaTimes } from "./mapearPlanilhaTimes";
import type { CommitmentSourceBundle } from "../../src/features/radar/types";

const args = process.argv.slice(2);
const opcao = (nome: string) => {
  const i = args.indexOf(nome);
  return i >= 0 ? args[i + 1] : undefined;
};
const aplicar = args.includes("--aplicar");
const sobrescrever = args.includes("--sobrescrever");
const url = opcao("--url")?.replace(/\/$/, "");
const email = opcao("--email");
const arquivo = opcao("--planilha") ?? "scripts/importacao/planilha-times-q4.json";
const dataPlanilha = opcao("--data") ?? "01/12/2026";

const linhas = JSON.parse(readFileSync(arquivo, "utf8")) as LinhaPlanilhaTimes[];
const bundle = JSON.parse(readFileSync("public/data/radar-bundle.json", "utf8")) as CommitmentSourceBundle;
const soLinhas = opcao("--linhas")
  ?.split(",")
  .map((x) => Number(x.trim()))
  .filter((n) => Number.isFinite(n));
const itens = mapearPlanilhaTimes(linhas, bundle, dataPlanilha).filter(
  (i) => !soLinhas || soLinhas.includes(i.linha)
);

const mi = (v: number) => (v / 1e6).toFixed(2).replace(".", ",");
console.log(`\n${itens.length} linhas na planilha`);
for (const it of itens) {
  const resumo = it.chamadas.length
    ? `${it.chaves.length} chave(s) · saldo BI R$ ${mi(it.saldoBi)}M · chegada ${it.chegada ?? "—"} · pgto ${it.pagamento ?? "—"}`
    : "não grava";
  console.log(`L${String(it.linha).padStart(3)} ${it.rc.padEnd(14)} ${resumo}${it.avisos.length ? "  ⚠ " + it.avisos.join("; ") : ""}`);
}
const gravaveis = itens.filter((i) => i.chamadas.length > 0);
console.log(`\n${gravaveis.length} RCs com o que gravar · ${itens.length - gravaveis.length} fora do BI`);

async function main() {
  if (!aplicar) {
    console.log("\nModo prévia: nada foi gravado. Para gravar: --aplicar --url <endereço> --email <seu e-mail>");
    return;
  }
  if (!url || !email) throw new Error("--aplicar exige --url e --email");

  const headers: Record<string, string> = { "Content-Type": "application/json", "x-user-email": email };
  // Site protegido pela Vercel Authentication: use o segredo de "Protection Bypass for Automation"
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (bypass) headers["x-vercel-protection-bypass"] = bypass;
  const atual = await fetch(`${url}/api/curation`, { headers });
  if (!atual.ok) throw new Error(`GET /api/curation falhou: ${atual.status} (site protegido? veja VERCEL_AUTOMATION_BYPASS_SECRET)`);
  const { data } = (await atual.json()) as { data: Record<string, unknown> };
  const curadas = new Set(Object.keys(data ?? {}));

  let gravadas = 0;
  for (const it of gravaveis) {
    const jaCurada = it.chaves.some((k) => curadas.has(k));
    if (jaCurada && !sobrescrever) {
      console.log(`- ${it.rc}: já tem curadoria, mantida (use --sobrescrever)`);
      continue;
    }
    let ok = true;
    for (const corpo of it.chamadas) {
      const r = await fetch(`${url}/api/curation/rc/${encodeURIComponent(it.rc)}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(corpo),
      });
      if (!r.ok) {
        console.log(`✗ ${it.rc}: ${r.status} ${await r.text()}`);
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    gravadas += 1;
    console.log(`✓ ${it.rc}`);
  }
  console.log(`\n${gravadas} RCs gravadas.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
