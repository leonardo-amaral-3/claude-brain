// O `claude` do ensaio (scripts/esteira-ensaio.mjs): o `claude-falso.mjs` do repo, com uma sessão que PARA
// se comportando como a sessão real: quando a última linha do resultado é `PARADA caso=<x>: <motivo>`, ela
// pergunta ao humano no card, num comentário com o marcador `<!-- gm:parada caso=<x> -->` (o que os passos
// da esteira mandam fazer). Roda no mesmo processo do falso (o PID que o condutor grava é o do falso).
//
// ENSAIO_DEFEITO=pergunta-sem-marcador tira o marcador desse comentário: é o defeito proposital com que se
// prova que o ensaio sai 1 quando a R1 é violada.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const prompt = process.argv[process.argv.indexOf("-p") + 1] || "";
const cab = /^\[esteira passo=([a-z-]+) card=(\S+?)#(\d+)/.exec(prompt.split("\n")[0]);
const escrever = process.stdout.write.bind(process.stdout);
process.stdout.write = (texto, ...resto) => {
  try {
    const r = JSON.parse(String(texto)).result || "";
    const parada = /^PARADA caso=([a-e]): (.+)$/m.exec(r.trim().split("\n").pop());
    if (cab && parada) {
      const marcador = process.env.ENSAIO_DEFEITO === "pergunta-sem-marcador" ? "" : `<!-- gm:parada caso=${parada[1]} -->\n`;
      const corpo = `${marcador}**Preciso de uma decisão sua** (passo ${cab[1]}): ${parada[2]}\n\nComo você quer seguir?\n`;
      const pasta = mkdtempSync(join(tmpdir(), "ensaio-parada-"));
      const arq = join(pasta, "corpo.md");
      writeFileSync(arq, corpo);
      spawnSync("gh", ["api", "-X", "POST", `repos/${cab[2]}/issues/${cab[3]}/comments`, "-F", `body=@${arq}`], { encoding: "utf8" });
      rmSync(pasta, { recursive: true, force: true });
    }
  } catch {}
  return escrever(texto, ...resto);
};
await import(pathToFileURL(join(aqui, "..", "..", "claude-falso.mjs")).href);
