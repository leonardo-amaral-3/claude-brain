import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { Exemplos } from "./descricoes.js";

export interface RootConfig {
  path: string;
  source: "planning" | "docs" | "diario" | "memoria" | "mapa" | "notas" | "code" | "github" | "decisao" | "git";
  repo: string | null;
  recursive?: boolean;
  kind?: "docs" | "code";
  excludeFiles?: string[];
}

export interface GithubSection {
  repos: string[];
  syncIntervalMin: number;
  commentsSinceDays: number;
  maxItems: number;
}

export interface GitSection {
  repos: { path: string; repo: string }[];
  desde: string;
  maximo: number;
}

/** O que o MCP usa da config efetiva; o resto do objeto viaja sem tipo. */
export interface ConfigEfetiva {
  produto: string;
  sinonimos: Record<string, string[]>;
  exemplos: Exemplos;
  /** Diretorio dos espelhos (github/git), ja expandido; `null` sem a chave `dados`. */
  dados: string | null;
  [chave: string]: unknown;
}

export interface BrainConfig {
  /** Variaveis do usuario usadas como ${NOME} nos caminhos. Ex.: { "WS": "${HOME}/meu-workspace" } */
  vars?: Record<string, string>;
  /** Nome do produto, citado na descricao das tools. Ajuda o modelo a saber de que indice se trata. */
  produto: string;
  /** Sinonimos do SEU dominio, somados aos do padrao, do preset e do pack. Ex.: { "nfe": ["nota", "fiscal"] } */
  sinonimos?: Record<string, string[]>;
  schemaVersion?: number;
  /** Pasta (ou arquivo) de um pack de dominio; veja docs/pack.md. */
  pack?: string;
  /** Preset de politica; `null` desliga. Padrao: "gm-github". */
  preset?: string | null;
  exemplos?: Partial<Exemplos>;
  escrita?: unknown;
  dados?: string;
  /** A config efetiva (padrao -> preset -> pack -> config), montada por config-efetiva.cjs. */
  efetiva: ConfigEfetiva;
  roots: RootConfig[];
  codeExtensions: string[];
  excludeDirs: string[];
  excludeFiles: string[];
  maxCodeFileBytes: number;
  github: GithubSection;
  git: GitSection;
}

const here = dirname(fileURLToPath(import.meta.url));
// dist/config.js -> raiz do pacote é um nível acima
export const packageRoot = join(here, "..");

const barras = (p: string) => p.split("\\").join("/");

/**
 * Leitura do brain.config.json, expansao de ${VAR} e mescla de pack/preset moram em
 * config-efetiva.cjs: o MCP, os hooks e os scripts obtem a mesma config efetiva porque chamam o
 * mesmo modulo (o tsc com allowJs o emite ao lado deste arquivo em dist/).
 */
const resolvedor = createRequire(import.meta.url)("./config-efetiva.cjs") as {
  ErroConfig: new (...a: never[]) => Error;
  resolverMcp(a: {
    arquivo: string;
    builtins: Record<string, string>;
  }): { bruto: Omit<BrainConfig, "efetiva" | "produto"> & { produto?: string }; efetiva: ConfigEfetiva };
};

/**
 * Diretorio dos espelhos locais (`github/`, `git/`): $BRAIN_DATA, ou `dados` da config, ou
 * `data/` ao lado do pacote (o padrao de sempre, entao nenhuma instalacao percebe). Nao ha
 * ${BRAIN_DATA} nos caminhos do config: as raizes `github`/`git` continuam com
 * ${BRAIN_ROOT}/data/... e quem muda `dados` muda essas duas raizes junto (docs/pack.md).
 */
export function dataDir(cfg?: BrainConfig): string {
  return process.env.BRAIN_DATA || cfg?.efetiva.dados || join(packageRoot, "data");
}

/** Caminho do config: $BRAIN_CONFIG, ou brain.config.json ao lado do pacote. */
export const configPath = process.env.BRAIN_CONFIG || join(packageRoot, "brain.config.json");

/** Os campos que uma config mínima pode omitir (mesmos valores do brain.config.example.json). */
const PADROES_DA_CONFIG = {
  codeExtensions: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".sql", ".prisma", ".zmodel", ".sh", ".ps1", ".yml", ".yaml", ".toml"],
  excludeDirs: ["node_modules", ".git", "cdk.out", "dist", "coverage", ".obsidian", ".pytest_cache", "__pycache__", ".venv", "build", ".next", ".serverless", ".turbo", "out", ".worktrees", ".agents", ".claude"],
  excludeFiles: [] as string[],
  maxCodeFileBytes: 400000,
  github: { repos: [] as string[], syncIntervalMin: 30, commentsSinceDays: 180, maxItems: 2000 },
  git: { repos: [] as { path: string; repo: string }[], desde: "24 months ago", maximo: 4000 },
};

let emCache: BrainConfig | null = null;

/**
 * A config do boot: o primeiro resultado bem-sucedido fica em cache e e devolvido nas chamadas
 * seguintes (`memoria.ts` e `tools.ts` leem daqui sem revalidar o pack: um pack movido depois do
 * boot nao derruba o `lembrar`). Pack invalido ou variavel indefinida: o servidor nem sobe.
 */
export function loadConfig(): BrainConfig {
  if (emCache) return emCache;
  try {
    const { bruto, efetiva } = resolvedor.resolverMcp({
      arquivo: configPath,
      builtins: {
        HOME: barras(homedir()),
        CLAUDE_HOME: barras(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude")),
        BRAIN_ROOT: barras(packageRoot),
      },
    });
    // Uma config mínima (produto + roots) basta: o que faltar entra com o padrão do brain.config.example.json.
    emCache = {
      ...PADROES_DA_CONFIG,
      ...bruto,
      github: { ...PADROES_DA_CONFIG.github, ...(bruto.github ?? {}) },
      git: { ...PADROES_DA_CONFIG.git, ...(bruto.git ?? {}) },
      produto: efetiva.produto,
      sinonimos: efetiva.sinonimos,
      efetiva,
    };
    return emCache;
  } catch (e) {
    if (e instanceof resolvedor.ErroConfig) throw new Error(`brain.config.json: ${e.message}`);
    throw e;
  }
}

/** So para teste: esquece a config do boot. */
export function recarregarConfig(): void {
  emCache = null;
}

/**
 * Caminho do banco: $BRAIN_DB, ou data/brain.db ao lado do pacote — mesmo padrão de BRAIN_CONFIG
 * acima, e o padrão é o valor de sempre, então nenhuma instalação percebe. Existe porque sem ele
 * o teste de concorrência seria impossível ou destrutivo: só há um banco, e é o índice vivo.
 */
export const dbPath = process.env.BRAIN_DB || join(packageRoot, "data", "brain.db");

/**
 * Modo somente-consulta: o processo responde busca e NÃO escreve no índice — não disputa o
 * lease, não varre, não reconstrói grafo, não gera embedding e não tique.
 *
 * Existe para o `--base` do `npm run eval` (card #18), que sobe DOIS servidores contra um
 * SNAPSHOT congelado do índice. Se qualquer um dos dois indexasse, base e head passariam a medir
 * corpora diferentes e a comparação devolveria deriva de índice vestida de regressão de ranking
 * — e um servidor compilado do ref ANTIGO escrevendo no índice é o risco que a decisão #467
 * recusa de saída.
 *
 * `BRAIN_LEASE_TTL_MS=0` NÃO serve para isto: faz o OPOSTO — todo lease nasce vencido e TODO
 * processo se elege líder (`lease.ts:24-29`, provado pelo caso `ttl-zero-desliga-o-lease`).
 *
 * Vale exatamente "1". O valor é escrito por script, nunca adivinhado, e o boot anuncia o modo
 * no stderr: um valor errado aparece como "boot (líder)" na primeira linha de log, e não como
 * silêncio. `aquecer()` continua rodando neste modo — o eval precisa da metade semântica; é só o
 * trabalho pesado que some.
 */
export const SOMENTE_CONSULTA = process.env.BRAIN_SOMENTE_CONSULTA === "1";
