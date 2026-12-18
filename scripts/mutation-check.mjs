// mutation-check.mjs — elevação 18/12/2026 (piso A83): mutação
// dirigida nos módulos críticos. Cada mutant nomeado é aplicado numa cópia
// temporária do repo e a suíte alvo tem que matá-lo (falhar). Mutant vivo
// = teste fraco = exit 1. Score mínimo (break) = 100% dos mutantes
// dirigidos mortos; ampliar a lista é a próxima subida do ratchet
// (meta registrada na matriz). Sem tocar o repo de trabalho.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = {
  "thresholds": { "high": 100, "low": 100, "break": 100 },
  "pacote": ".",
  "testCmd": ["./node_modules/.bin/vitest", "run", "tests/money.test.ts", "tests/pix.test.ts", "tests/cart.test.ts", "tests/hours.test.ts", "tests/search.test.ts", "tests/fuzz.test.ts"],
  "mutants": [
    ["src/lib/money.ts", "Math.round(Number(normalized) * 100)", "Math.round(Number(normalized) * 10)", "reais viram dezenas de centavos"],
    ["src/lib/money.ts", "sum + it.preco_centavos * it.quantidade", "sum + it.preco_centavos + it.quantidade", "total do carrinho soma em vez de multiplicar"],
    ["src/lib/pix.ts", "let crc = 0xffff;", "let crc = 0x0000;", "CRC16 do Pix com init errado"],
    ["src/lib/pix.ts", "(input.amountCentavos / 100).toFixed(2)", "(input.amountCentavos / 10).toFixed(2)", "valor do Pix dez vezes maior"],
    ["src/lib/cart.ts", "quantidade: Math.min(99, i.quantidade + 1)", "quantidade: Math.min(99, i.quantidade + 2)", "adicionar ao carrinho põe 2 unidades"],
    ["src/lib/hours.ts", "nowMin >= open && nowMin < close", "nowMin > open && nowMin <= close", "fronteira de abertura/fechamento invertida"],
    ["src/lib/search.ts", "return words.every((w) => hay.includes(w));", "return words.some((w) => hay.includes(w));", "busca aceita qualquer palavra em vez de todas"]
  ]
};
let vivos = 0;
for (const [arquivo, original, mutado, descricao] of CONFIG.mutants) {
  const tmp = mkdtempSync(join(tmpdir(), "onda12-mut-"));
  try {
    cpSync(raiz, tmp, { recursive: true, filter: (s) => !s.includes("node_modules") && !s.includes("/.git") && !s.includes("/coverage") && !s.includes("/dist") });
    const pacoteRaiz = CONFIG.pacote === "." ? raiz : join(raiz, CONFIG.pacote);
    const pacoteTmp = CONFIG.pacote === "." ? tmp : join(tmp, CONFIG.pacote);
    if (existsSync(join(pacoteRaiz, "node_modules"))) spawnSync("ln", ["-s", join(pacoteRaiz, "node_modules"), join(pacoteTmp, "node_modules")]);
    const alvo = join(tmp, arquivo);
    const fonte = readFileSync(alvo, "utf8");
    if (!fonte.includes(original)) { console.error(`ERRO: trecho do mutant não encontrado em ${arquivo}: ${original}`); process.exit(2); }
    writeFileSync(alvo, fonte.replace(original, mutado));
    const proc = spawnSync(CONFIG.testCmd[0], CONFIG.testCmd.slice(1), { cwd: pacoteTmp, encoding: "utf8", timeout: 300000 });
    const morto = proc.status !== 0;
    console.log(`${morto ? "MORTO" : "VIVO "} — ${descricao}`);
    if (!morto) vivos += 1;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
const score = ((CONFIG.mutants.length - vivos) / CONFIG.mutants.length) * 100;
console.log(`mutation score dirigido: ${score.toFixed(1)}% (break ${CONFIG.thresholds.break}%)`);
if (score < CONFIG.thresholds.break) { console.error(`FALHA: ${vivos} mutant(s) vivo(s).`); process.exit(1); }
console.log(`OK: ${CONFIG.mutants.length}/${CONFIG.mutants.length} mutantes mortos.`);
