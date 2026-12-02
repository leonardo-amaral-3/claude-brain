import { z } from "zod";
import { readFileSync, realpathSync } from "node:fs";
import { SOMENTE_CONSULTA, loadConfig } from "./config.js";
import { descricoes } from "./descricoes.js";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { DatabaseSync } from "node:sqlite";
import type { Indexer } from "./indexer.js";
import type { GithubSyncer } from "./githubSync.js";
import type { Buscador, Diagnostico, Filtros } from "./search.js";
import { matchExpr, normalizar as normalize } from "./search.js";
import type { Grafo, Entidade } from "./grafo.js";
import { registrarDecisao, decisoesRelacionadas, type EntradaAlvo } from "./memoria.js";
import * as criterios from "./criterio.js";
import { execFileSync } from "node:child_process";
import { julgarContradicoes, formatarAviso } from "./contradicao.js";
import { obterJulgarPar } from "./juizJev.js";
import type { Lease } from "./lease.js";
import { rotear, roteadorLigado, escolherFonteJev, type EscolherFonte } from "./roteador.js";

// Exportada para a suíte do roteador conferir a lista que o servidor manda ao Jev, sem cópia.
export const SOURCES = ["planning", "docs", "diario", "memoria", "mapa", "notas", "code", "github", "decisao", "git"] as const;

/**
 * Toda resposta de tool sai por aqui. O segundo parâmetro é o canal de diagnóstico: quando vem,
 * o diagnóstico da busca viaja em `_meta.brain` ao lado do texto, e não dentro dele.
 *
 * Dois consumidores dependem disso, e é por isso que o canal existe em vez de uma regex no
 * rodapé: o wrapper `registerTool` abaixo, que grava a coluna `semantica` de `uso`, e o
 * `scripts/eval.mjs`, que lê a MESMA chave do resultado JSON-RPC para decidir se a rodada é
 * válida. O rodapé é prosa endereçada ao modelo — reescrevê-la para extrair o sinal faria a
 * telemetria mentir em silêncio, sem teste que acusasse.
 *
 * `_meta` sobrevive à ida e à volta porque o `ResultSchema` do SDK é `z.looseObject`.
 */
function text(t: string, diag?: Diagnostico) {
  const base = { content: [{ type: "text" as const, text: t }] };
  return diag ? { ...base, _meta: { brain: { ...diag } } } : base;
}

export function registerTools(
  server: McpServer,
  db: DatabaseSync,
  indexer: Indexer,
  syncer: GithubSyncer,
  buscador: Buscador,
  grafo: Grafo,
  vigia: { agendar(motivo: string): void },
  lease: Lease,
  /**
   * Chamado quando o `reindex` PROMOVE este processo a líder. Sem isto ele viraria líder de nome:
   * em `index.ts` o trabalho pesado só arranca no boot ou no `aoAssumir` do tique, e o tique só
   * chama `aoAssumir` para quem era seguidor — um promovido por aqui cairia para sempre no ramo
   * que apenas renova o lease, sem vigia e sem backfill (emenda 2026-09-09 da spec).
   */
  aoAssumirLideranca: () => void,
  produto: string,
  /**
   * O padrão é o de produção: `ligado` pergunta ao cliente do Jev a cada chamada (o uso
   * `roteador`, que lê `BRAIN_JEV` na hora) e o escolhedor é o adaptador do cliente. Só o teste
   * (`scripts/roteador.mjs`) passa outro.
   */
  roteador: { ligado: () => boolean; escolher: EscolherFonte } = {
    ligado: () => roteadorLigado(),
    escolher: escolherFonteJev,
  }
): void {
  // A config do boot (cache de `loadConfig`): um pack movido depois do boot não derruba o servidor.
  const textos = descricoes(produto, loadConfig().efetiva.exemplos);
  // Toda chamada vira uma linha em `uso` — é o que transforma "acho que o Claude
  // não usa o cérebro" em número. Ver: npm run uso
  const registerTool = (name: string, cfg: unknown, handler: (args: any) => Promise<any>): void => {
    (server as any).registerTool(name, cfg, async (args: any, extra?: any) => {
      const t0 = Date.now();
      let resp: any;
      try {
        resp = await handler(args);
        return resp;
      } finally {
        try {
          const txt: string = resp?.content?.[0]?.text ?? "";
          // Lido do valor de retorno, nunca de variável de módulo: os handlers são `async`, e
          // duas buscas simultâneas gravariam o sinal de uma na linha da outra. Ausente — toda
          // tool que não é `search_context`, e o `Query vazia` que retorna antes de buscar — vira
          // NULL, que é o que mantém essas linhas fora do denominador em `scripts/uso.mjs`.
          const sem: unknown = resp?._meta?.brain?.semantica;
          // Sessão e tool_use_id ligam a linha ao transcript (painel Ganho). Ambos anuláveis.
          const sessaoEnv = process.env.CLAUDE_CODE_SESSION_ID;
          const sessao = typeof sessaoEnv === "string" && sessaoEnv !== "" ? sessaoEnv : null;
          const tuid: unknown = extra?._meta?.["claudecode/toolUseId"];
          db.prepare(
            "INSERT INTO uso (ts, tool, args, ms, resp_chars, vazio, semantica, sessao, tool_use_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
          ).run(
            Date.now(),
            name,
            JSON.stringify(args ?? {}).slice(0, 500),
            Date.now() - t0,
            txt.length,
            /^Nenhum resultado|^Query vazia|^Nenhuma/.test(txt) ? 1 : 0,
            typeof sem === "boolean" ? (sem ? 1 : 0) : null,
            sessao,
            typeof tuid === "string" ? tuid : null
          );
        } catch {
          /* log de uso nunca pode derrubar a tool */
        }
      }
    });
  };

  registerTool(
    "search_context",
    {
      title: "Buscar no cérebro do produto",
      description:
        textos.search,
      inputSchema: {
        query: z.string().describe("Termos de busca (pt-BR; acentos são ignorados)"),
        source: z.enum(SOURCES).optional().describe("Filtrar por fonte"),
        repo: z.string().optional().describe(textos.repo),
        feature: z.string().optional().describe("slug da pasta da feature em planning/docs"),
        doc_type: z
          .string()
          .optional()
          .describe("prd | tech-spec | spec | task | handoff | changelog | readme | diario | memoria | mapa | code | doc"),
        incluir_arquivadas: z.boolean().optional().describe("incluir features em _arquivo/ (default false)"),
        limit: z.number().int().min(1).max(30).optional().describe("máx. de resultados (default 8)"),
      },
    },
    async (args) => {
      if (!args.query || !args.query.trim()) return text("Query vazia — informe ao menos um termo.");
      // Objeto novo, nunca `args`: o wrapper grava `args` em `uso` depois do handler, e o `colher`
      // lê dali o `source` do caso. Se o roteador escrevesse o filtro dele em `args`, ele vazaria
      // para a telemetria e para o golden como se o chamador o tivesse pedido.
      const filtros: Filtros = {
        source: args.source,
        repo: args.repo,
        feature: args.feature,
        doc_type: args.doc_type,
        incluirArquivadas: args.incluir_arquivadas,
      };
      const { resultados: rows, diag, roteado } = await rotear(args.query, filtros, args.limit ?? 8, {
        ligado: roteador.ligado(),
        fontes: SOURCES,
        escolher: roteador.escolher,
        buscar: (q, f, l) => buscador.buscar(q, f, l),
      });
      if (rows.length === 0) {
        // O `diag` vai junto de propósito: os casos negativos do golden set são, por
        // definição, os que voltam vazios. Sem ele o eval veria `_meta.brain === undefined`, não
        // conseguiria distinguir de `semantica === false`, e a coluna ficaria NULL justamente nas
        // linhas `vazio = 1` — que são parte da população cuja fração o relatório mede.
        return text(
          `Nenhum resultado para "${args.query}". Tente termos mais curtos/sinônimos, ou remova filtros. ` +
            `Para visão geral use list_features ou busque source="mapa".`,
          diag
        );
      }
      const out = rows
        .map((r, i) => {
          const metaBits = [r.source, r.repo, r.feature, r.doc_type !== "doc" ? r.doc_type : null, r.status, r.data]
            .filter(Boolean)
            .join(" · ");
          const eco = r.tambemEm.length ? ` (mesmo conteúdo em: ${r.tambemEm.join(", ")})` : "";
          return `${i + 1}. ${r.breadcrumb}${eco}\n   [${metaBits}]\n   ${r.path}\n   ${r.snip.replace(/\s+/g, " ").trim()}`;
        })
        .join("\n\n");
      const rodape = diag.semantica ? "" : "\n(busca semântica indisponível nesta consulta — só léxico)";
      // Sem o aviso, quem chamou acharia que "só há isto" no índice sem saber que a busca foi
      // restrita. Com `roteado === null` o texto é byte a byte o de antes.
      const aviso = roteado
        ? `\n(roteador: busca restrita a source="${roteado}" nesta consulta — para outra fonte, passe source)`
        : "";
      return text(out + rodape + aviso + "\n\nUse read_doc(path) para ler o documento inteiro ou uma seção.", diag);
    }
  );

  registerTool(
    "read_doc",
    {
      title: "Ler documento indexado",
      description:
        "Lê um documento do índice direto do disco (sempre fresco). Passe o path retornado por search_context. " +
        "Opcionalmente passe heading para ler só uma seção (match parcial, sem acentos). Documentos muito grandes são truncados com a lista de headings disponíveis.",
      inputSchema: {
        path: z.string().describe("Caminho absoluto do arquivo (como retornado por search_context)"),
        heading: z.string().optional().describe("Ler apenas a seção cujo heading contém este texto"),
      },
    },
    async (args) => {
      const target = isAbsolute(args.path) ? resolve(args.path) : null;
      if (!target) return text("Passe um caminho absoluto (use o path retornado por search_context).");
      const norm = (p: string) => resolve(p).replace(/\\/g, "/").toLowerCase();
      // R3.7: compara o caminho CANONICO. Um link simbolico dentro de uma raiz que aponta para fora
      // passaria por `resolve` (que so normaliza o texto); `realpathSync` o segue. Alvo inexistente
      // (ENOENT) canoniza o ancestral mais proximo que existe e reanexa o resto: assim uma raiz que
      // e link simbolico continua dando a resposta de sempre, e um inexistente sob pasta que aponta
      // para fora e recusado como o existente (sem oraculo de existencia fora das raizes). Raiz que
      // nao resolve e ignorada, como uma raiz inexistente nunca casou.
      const canonico = (p: string): string => {
        try {
          return realpathSync(p);
        } catch {
          const pai = dirname(p);
          return pai === p ? p : join(canonico(pai), basename(p));
        }
      };
      const real = canonico(target);
      const raizesReais: string[] = [];
      for (const r of indexer.roots) {
        try {
          raizesReais.push(realpathSync(r.path));
        } catch {
          /* raiz que nao resolve nunca casa */
        }
      }
      const allowed = raizesReais.some((r) => norm(real).startsWith(norm(r) + "/") || norm(real) === norm(r));
      if (!allowed) return text("Caminho fora das raízes indexadas pelo cérebro — use as tools de arquivo normais para lê-lo.");
      let content: string;
      try {
        content = readFileSync(real, "utf8");
      } catch (err) {
        return text(`Não consegui ler ${args.path}: ${(err as Error).message}`);
      }

      if (args.heading) {
        const lines = content.split("\n");
        const want = normalize(args.heading);
        let start = -1;
        let level = 0;
        for (let i = 0; i < lines.length; i++) {
          const m = lines[i].match(/^(#{1,6})\s+(.+)/);
          if (m && normalize(m[2]).includes(want)) {
            start = i;
            level = m[1].length;
            break;
          }
        }
        if (start === -1) {
          const headings = lines
            .filter((l) => /^#{1,6}\s/.test(l))
            .slice(0, 60)
            .join("\n");
          return text(`Heading contendo "${args.heading}" não encontrado. Headings do documento:\n${headings}`);
        }
        let end = lines.length;
        for (let i = start + 1; i < lines.length; i++) {
          const m = lines[i].match(/^(#{1,6})\s/);
          if (m && m[1].length <= level) {
            end = i;
            break;
          }
        }
        content = lines.slice(start, end).join("\n");
      }

      const LIMIT = 60000;
      if (content.length > LIMIT) {
        const headings = content
          .split("\n")
          .filter((l) => /^#{1,6}\s/.test(l))
          .slice(0, 80)
          .join("\n");
        content =
          content.slice(0, LIMIT) +
          `\n\n[... truncado em ${LIMIT} caracteres. Use o parâmetro heading para ler uma seção específica. Headings:\n${headings}\n]`;
      }
      return text(content);
    }
  );

  registerTool(
    "list_features",
    {
      title: "Catálogo de features",
      description:
        "Lista as features documentadas em planning/docs (ativas e arquivadas), com repo, tipos de docs disponíveis e datas. " +
        "Bom ponto de partida para entender o que já existe antes de propor algo novo.",
      inputSchema: {
        repo: z.string().optional().describe("filtrar por repo"),
        apenas_ativas: z.boolean().optional().describe("omitir features arquivadas (default false)"),
      },
    },
    async (args) => {
      const conds: string[] = ["feature IS NOT NULL"];
      const params: string[] = [];
      if (args.repo) {
        conds.push("repo = ?");
        params.push(args.repo);
      }
      const rows = db
        .prepare(
          `SELECT feature, repo,
                  MAX(CASE WHEN status = 'arquivado' THEN 1 ELSE 0 END) AS arquivado,
                  GROUP_CONCAT(DISTINCT doc_type) AS tipos,
                  COUNT(*) AS n_docs,
                  MAX(data) AS ultima_data
           FROM docs WHERE ${conds.join(" AND ")}
           GROUP BY feature, repo
           ORDER BY arquivado ASC, ultima_data DESC`
        )
        .all(...params) as {
        feature: string;
        repo: string | null;
        arquivado: number;
        tipos: string;
        n_docs: number;
        ultima_data: string | null;
      }[];
      const filtered = args.apenas_ativas ? rows.filter((r) => !r.arquivado) : rows;
      if (filtered.length === 0) return text("Nenhuma feature encontrada com esses filtros.");
      const out = filtered
        .map(
          (r) =>
            `- ${r.feature} [${r.repo ?? "?"}]${r.arquivado ? " (arquivada)" : ""} — ${r.n_docs} docs (${r.tipos}) · última: ${r.ultima_data ?? "?"}`
        )
        .join("\n");
      return text(out + "\n\nUse feature_timeline(feature) para ver a evolução de uma delas.");
    }
  );

  registerTool(
    "feature_timeline",
    {
      title: "Linha do tempo de uma feature",
      description:
        "Mostra a evolução de uma feature: PRD → tech-spec → tasks (com status individual) e, na sequência, entradas do diário, notas de memória e cards/PRs do GitHub que mencionam a feature. " +
        "Use para entender em que pé a feature está e o que já foi decidido, antes de mexer nela.",
      inputSchema: {
        feature: z.string().describe("slug da feature (ver list_features)"),
      },
    },
    async (args) => {
      const docs = db
        .prepare(
          `SELECT path, title, doc_type, status, data FROM docs WHERE feature = ?
           ORDER BY CASE doc_type
             WHEN 'prd' THEN 0 WHEN 'spec' THEN 1 WHEN 'tech-spec' THEN 2
             WHEN 'handoff' THEN 3 WHEN 'task' THEN 4 ELSE 5 END, path`
        )
        .all(args.feature) as { path: string; title: string; doc_type: string; status: string | null; data: string | null }[];
      if (docs.length === 0) {
        return text(`Nenhum doc com feature="${args.feature}". Confira o slug com list_features.`);
      }
      const docsOut = docs
        .map((d) => `- [${d.doc_type}] ${d.title}${d.status ? ` — ${d.status}` : ""} (${d.data ?? "?"})\n  ${d.path}`)
        .join("\n");

      // menções no diário, na memória e no GitHub (o número da feature costuma ser o card)
      const terms = args.feature
        .split(/[-_]/)
        .filter((t: string) => t.length >= 3 && !/^\d+$/.test(t));
      const cardNum = args.feature.match(/^(\d{3,5})-/)?.[1];
      if (cardNum) terms.push(cardNum);
      let related: { path: string; title: string; source: string; data: string | null }[] = [];
      if (terms.length > 0) {
        const stmt = db.prepare(
          `SELECT DISTINCT d.path, d.title, d.source, d.data
           FROM chunks_fts JOIN chunks c ON c.id = chunks_fts.rowid JOIN docs d ON d.id = c.doc_id
           WHERE chunks_fts MATCH ? AND d.source IN ('diario','memoria','github')
           ORDER BY d.data DESC LIMIT 15`
        );
        related = stmt.all(matchExpr(terms, "AND")) as typeof related;
        if (related.length === 0 && terms.length > 1) {
          related = stmt.all(matchExpr(terms, "OR")) as typeof related;
        }
      }
      const relatedOut = related.length
        ? "\n\nMenções no diário/memória/GitHub:\n" +
          related.map((r) => `- [${r.source}] ${r.title} (${r.data ?? "?"})\n  ${r.path}`).join("\n")
        : "\n\n(sem menções no diário/memória/GitHub)";

      return text(`Feature: ${args.feature}\n\nDocumentos:\n${docsOut}${relatedOut}`);
    }
  );

  registerTool(
    "recent_activity",
    {
      title: "O que mudou recentemente",
      description:
        "Briefing do que aconteceu nos últimos N dias em todo o workspace: PRs e cards movimentados no GitHub, sessões registradas no diário, notas de memória novas, specs/docs/mapas editados e volume de código alterado por repo. " +
        "Ótimo primeiro comando de uma sessão para se situar ('o que rolou desde a última vez?'). Se o sync do GitHub estiver velho, ele dispara em segundo plano — rode de novo em ~1 min para incluir as novidades.",
      inputSchema: {
        dias: z.number().int().min(1).max(90).optional().describe("janela em dias (default 7)"),
        incluir_codigo: z.boolean().optional().describe("incluir resumo de arquivos de código alterados (default true)"),
      },
    },
    async (args) => {
      const kicked = syncer.kickIfStale();
      const dias = args.dias ?? 7;
      const cutoff = new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);
      const rows = db
        .prepare(
          `SELECT source, repo, doc_type, title, status, data, path FROM docs
           WHERE data >= ? ORDER BY data DESC, source`
        )
        .all(cutoff) as {
        source: string;
        repo: string | null;
        doc_type: string;
        title: string;
        status: string | null;
        data: string | null;
        path: string;
      }[];

      const fmt = (r: (typeof rows)[number]) =>
        `- [${r.doc_type}${r.status ? " " + r.status : ""}] ${r.title}${r.repo ? ` — ${r.repo}` : ""} (${r.data})`;
      const section = (label: string, items: typeof rows, cap: number) => {
        if (!items.length) return "";
        const shown = items.slice(0, cap).map(fmt).join("\n");
        const more = items.length > cap ? `\n  (+${items.length - cap} mais — use search_context com filtros)` : "";
        return `\n## ${label} (${items.length})\n${shown}${more}\n`;
      };

      const github = rows.filter((r) => r.source === "github");
      const decisoes = rows.filter((r) => r.source === "decisao");
      const diario = rows.filter((r) => r.source === "diario");
      const memoria = rows.filter((r) => r.source === "memoria");
      const docsRows = rows.filter((r) => ["planning", "docs", "mapa", "notas"].includes(r.source));
      const code = rows.filter((r) => r.source === "code");

      let out = `Atividade dos últimos ${dias} dias (desde ${cutoff}):\n`;
      // Decisões vêm primeiro: é o que muda o que se pode fazer, não só o que mudou.
      out += section("Decisões registradas", decisoes, 15);
      out += section("GitHub — cards e PRs movimentados", github, 25);
      out += section("Diário de sessões", diario, 10);
      out += section("Memória", memoria, 10);
      out += section("Specs, docs, mapas e notas", docsRows, 15);
      if (args.incluir_codigo !== false && code.length) {
        const byRepo = new Map<string, number>();
        for (const r of code) byRepo.set(r.repo ?? "?", (byRepo.get(r.repo ?? "?") ?? 0) + 1);
        out += `\n## Código alterado\n`;
        for (const [repo, n] of [...byRepo.entries()].sort((a, b) => b[1] - a[1])) {
          out += `- ${repo}: ${n} arquivos\n`;
        }
      }
      if (rows.length === 0) out += "\n(nenhuma atividade indexada na janela)\n";

      const st = syncer.readState();
      out += `\nÚltimo sync GitHub: ${st.lastSyncIso ? st.lastSyncIso.replace("T", " ").slice(0, 16) + " UTC" : "nunca"}`;
      if (st.lastError) out += ` (último erro: ${st.lastError})`;
      if (kicked === "started" || kicked === "running") {
        out += "\n(sync do GitHub rodando em segundo plano — repita a chamada em ~1 min para dados frescos)";
      }
      return text(out);
    }
  );

  registerTool(
    "reindex",
    {
      title: "Reindexar o cérebro",
      description:
        "Re-varre as fontes locais e atualiza o índice. Incremental por padrão (só arquivos alterados); full=true refaz tudo do zero; github=true também sincroniza cards/PRs do GitHub antes (pode levar ~1 min). " +
        "Normalmente desnecessário — o índice se atualiza sozinho no boot e a cada consulta quando está velho. Use após criar mapas novos, mudar a config ou quando quiser GitHub fresco na hora.",
      inputSchema: {
        full: z.boolean().optional().describe("true = reindexação completa"),
        github: z.boolean().optional().describe("true = sincronizar GitHub agora (síncrono)"),
        forcar: z
          .boolean()
          .optional()
          .describe("tomar a liderança do índice de outro processo que já o mantém"),
      },
    },
    async (args) => {
      // Antes de tudo, inclusive do `forcar`: em modo somente-consulta não existe reindexação
      // que se possa forçar. A escapatória do TD-5 é para DISPUTAR a liderança com outro
      // processo; aqui a questão não é de quem é o índice, é que este servidor foi subido para
      // não escrever nele. Um `forcar: true` que passasse daqui varreria o snapshot que o
      // `--base` do eval congelou e faria a comparação medir outra coisa.
      if (SOMENTE_CONSULTA) {
        return text(
          "Não reindexei: este servidor está em modo somente-consulta (BRAIN_SOMENTE_CONSULTA=1) — ele " +
            "responde consulta e não escreve no índice, nem com forcar: true. É o modo que o " +
            "`npm run eval --base` usa para comparar dois servidores contra um snapshot congelado " +
            "do índice, e indexar aqui invalidaria a \"queda\" que ele fosse medir depois.\n" +
            "Para reindexar de verdade, use um servidor sem a variável (o do dia a dia) ou a CLI."
        );
      }
      // Reindexar é escrita pesada, logo exige a liderança (TD-5). `tentarAdquirir` devolve true
      // também para quem JÁ era o dono, então o caso comum — processo único, que é o líder —
      // passa direto por aqui e de quebra renova o lease.
      //
      // Recusar é RESPOSTA, não erro de protocolo: quem chamou precisa LER o motivo e escolher, e
      // um erro viraria só "a tool falhou" no cliente. Nada foi escrito até este ponto, e a
      // tentativa que fracassa não muda uma linha da tabela — a recusa vem antes do 1º write.
      if (!lease.tentarAdquirir(args.forcar === true)) {
        const d = lease.dono();
        return text(
          `Não reindexei: o índice está sob outro processo (pid ${d?.pid ?? "?"} em ${d?.host ?? "?"}), ` +
            `que é quem varre e mantém tudo atualizado — normalmente não há nada a fazer aqui.\n` +
            `Se quiser reindexar assim mesmo, repita com forcar: true para tomar a liderança dele.`
        );
      }
      // Ganhou o lease. Se isto foi uma PROMOÇÃO, é agora que o processo assume o trabalho de
      // líder (vigia, grafo, backfill); se já era líder, a chamada é idempotente e não faz nada.
      aoAssumirLideranca();

      let ghLine = "";
      if (args.github) {
        const gs = await syncer.syncNow();
        ghLine = `Sync GitHub: ${gs.repos} repos, ${gs.itemsWritten} itens atualizados, ${gs.newComments} comentários novos em ${gs.ms} ms.` +
          (gs.errors.length ? ` Erros: ${gs.errors.join("; ")}` : "") + "\n";
      }
      const stats = args.full ? indexer.fullReindex() : indexer.scan();
      const bySource = db
        .prepare("SELECT source, COUNT(*) AS docs FROM docs GROUP BY source ORDER BY docs DESC")
        .all() as { source: string; docs: number }[];
      const chunks = (db.prepare("SELECT COUNT(*) AS n FROM chunks").get() as { n: number }).n;
      const g = grafo.reconstruir();
      const lines = bySource.map((r) => `  ${r.source}: ${r.docs} docs`).join("\n");
      return text(
        ghLine +
          `Varridos ${stats.scanned} arquivos, ${stats.indexed} (re)indexados, ${stats.removed} removidos em ${stats.ms} ms.\n` +
          `Índice atual (${chunks} chunks):\n${lines}\n` +
          `Grafo: ${g.entidades} entidades, ${g.arestas} arestas (${g.ms} ms).`
      );
    }
  );

  registerTool(
    "vizinhanca",
    {
      title: "O que está ligado a isto",
      description:
        textos.vizinhanca,
      inputSchema: {
        alvo: z.string().describe(textos.alvo),
        limite: z.number().int().min(1).max(60).optional().describe("máx. de vizinhos por entidade (default 20)"),
      },
    },
    async (args) => {
      const alvos = grafo.resolver(args.alvo);
      if (alvos.length === 0) {
        return text(
          `Nada no grafo para "${args.alvo}". Tente o número do card, o slug da feature ou o nome exato do arquivo. ` +
            `Se o grafo estiver vazio, rode reindex.`
        );
      }
      const limite = args.limite ?? 20;
      const blocos = alvos.slice(0, 4).map((e: Entidade) => {
        const vs = grafo.vizinhos(e.id);
        if (vs.length === 0) return `## ${e.tipo} — ${e.titulo ?? e.chave}\n(sem ligações)`;
        const porRel = new Map<string, string[]>();
        for (const v of vs.slice(0, limite)) {
          const seta = v.direcao === "saindo" ? "→" : "←";
          const rot = `${seta} [${v.entidade.tipo}] ${v.entidade.titulo ?? v.entidade.chave}` +
            (v.entidade.status ? ` (${v.entidade.status})` : "") +
            (v.entidade.doc_path ? `\n     ${v.entidade.doc_path}` : "");
          const chave = v.rel;
          if (!porRel.has(chave)) porRel.set(chave, []);
          porRel.get(chave)!.push(rot);
        }
        const corpo = [...porRel.entries()]
          .map(([rel, itens]) => `  ${rel}:\n` + itens.map((i) => "   " + i).join("\n"))
          .join("\n");
        const sobra = vs.length > limite ? `\n  (+${vs.length - limite} ligações não mostradas)` : "";
        return `## ${e.tipo} — ${e.titulo ?? e.chave}${e.status ? ` [${e.status}]` : ""}\n` +
          (e.doc_path ? `${e.doc_path}\n` : "") + corpo + sobra;
      });
      return text(blocos.join("\n\n"));
    }
  );

  registerTool(
    "lembrar",
    {
      title: "Registrar uma decisão no cérebro",
      description:
        "Grava uma decisão, descoberta ou restrição no cofre (<workspace>/claude/decisoes/) e no grafo, NA HORA. " +
        "Use assim que algo for decidido durante a sessão — não espere o /diario do fim: se a sessão morrer antes, " +
        "o conhecimento se perde. Registre o que foi decidido, POR QUÊ, e o que foi descartado (o descartado é a " +
        "parte que mais se perde e a que mais evita retrabalho depois). " +
        "A tool devolve decisões anteriores do mesmo escopo que falam do mesmo assunto — leia antes de confirmar: " +
        "se alguma contradiz esta, passe o id dela em 'supersede'.",
      inputSchema: {
        fato: z.string().min(10).describe("O que foi decidido/descoberto, em uma ou duas frases"),
        tipo: z
          .enum(["decisao", "descoberta", "restricao", "pendencia"])
          .optional()
          .describe("default: decisao"),
        escopo: z
          .string()
          .optional()
          .describe("a que se refere: owner/repo#n (card ou PR — é o único que publica no GitHub), repo#n, slug da feature ou arquivo (liga no grafo)"),
        porque: z.string().optional().describe("a razão — é isto que evita refazer a discussão depois"),
        alternativas: z.string().optional().describe("o que foi considerado e descartado, e por quê"),
        refs: z.array(z.string()).optional().describe("links, paths, PRs relacionados"),
        supersede: z.number().int().optional().describe("id de uma decisão anterior que esta substitui"),
      },
    },
    async (args) => {
      const relacionadas = await decisoesRelacionadas(db, args.fato, args.escopo);
      const r = await registrarDecisao(db, grafo, {
        fato: args.fato,
        tipo: args.tipo ?? "decisao",
        escopo: args.escopo,
        porque: args.porque,
        alternativas: args.alternativas,
        refs: args.refs,
        supersede: args.supersede,
      });
      indexer.scan();
      vigia.agendar("decisao");
      // O julgamento roda DEPOIS da gravação: a decisão nunca espera o Jev, e nada daqui pode virar
      // erro da tool — a linha já está no banco, e um erro faria quem chamou gravar de novo.
      // A vizinha que esta chamada já substitui sai dos pares (não da lista do aviso): marcá-la
      // mandaria quem chamou gravar de novo com o mesmo `supersede`, e o `fato` dela iria ao Jev à toa.
      let marcas: Map<number, number> | null = null;
      try {
        const aJulgar = relacionadas.filter((v) => v.id !== args.supersede);
        const julgar = aJulgar.length ? await obterJulgarPar() : null;
        marcas = await julgarContradicoes(args.fato, aJulgar, julgar);
      } catch (err) {
        console.error("[brain] contradicao: aviso sem marca:", (err as Error).message);
      }
      const aviso = formatarAviso(relacionadas, marcas);
      // R3.4: diz onde foi (ou por que nao foi) o comentario no card. Escopo que nao e card tem
      // motivo vazio e nao ganha linha.
      const pub = r.publicacao.onde
        ? `\nPublicada em ${r.publicacao.onde}`
        : r.publicacao.motivo
          ? `\nNão publicada: ${r.publicacao.motivo}`
          : "";
      return text(`Registrado como #${r.id} em ${r.path}` + (args.supersede ? ` (substitui #${args.supersede})` : "") + pub + aviso);
    }
  );

  registerTool(
    "criterio",
    {
      title: "Critérios de aceite de um card",
      description:
        "Guarda os critérios de aceite de um card e o veredito de cada um, no grafo: cada critério vira uma entidade ligada ao card (vizinhanca a mostra). " +
        "Ações: 'registrar' (lista de critérios do card; texto novo para um k existente invalida a evidência), 'listar' (estado e histórico), " +
        "'transicionar' (aberto → verificado | reprovado | inconclusivo | pulado) e 'novo_head' (um push novo na PR devolve os verificados a aberto, porque a evidência ficou velha). " +
        "A tool RECUSA, com o motivo, a transição sem o que o estado exige: 'verificado' pede evidência (arquivos, um sha256 por arquivo, head e executor) e o head do card; " +
        "'pulado' pede fala_id, o id da fala humana que mandou não testar; reabrir pede motivo. O histórico só cresce. " +
        "O comentário público no card só sai se escrita.comentarioNoCard da config incluir o repo, e leva estado e hashes, nunca print nem log.",
      inputSchema: {
        acao: z.enum(["registrar", "listar", "transicionar", "novo_head"]),
        alvo: z.string().describe("o card: owner/repo#n ou repo#n; o comentário só sai se o repo estiver em escrita.comentarioNoCard (repo#n, só se um único repo do opt-in tiver esse nome)"),
        criterios: z
          .array(z.object({ texto: z.string(), k: z.number().int().min(1).optional() }))
          .optional()
          .describe("registrar: os critérios; sem k, entram como novos, na ordem"),
        k: z.number().int().min(1).optional().describe("transicionar: o critério"),
        estado: z.enum(criterios.ESTADOS).optional().describe("transicionar: o estado de destino"),
        evidencia: z
          .object({ arquivos: z.array(z.string()), sha256: z.array(z.string()), head: z.string(), executor: z.string() })
          .optional()
          .describe("transicionar: obrigatória em verificado"),
        fala_id: z.string().optional().describe("transicionar: obrigatório em pulado"),
        motivo: z.string().optional().describe("transicionar: obrigatório ao reabrir; útil em reprovado e inconclusivo"),
        head: z.string().optional().describe("novo_head: o sha da ponta da PR"),
        publicar: z.boolean().optional().describe("comentar no card depois de gravar algo novo (padrão: sim, se o opt-in deixar; sem mudança, não comenta)"),
      },
    },
    async (args) => {
      const m = /^(?:[\w.-]+\/)?([\w.-]+)#(\d+)$/.exec(args.alvo.trim());
      if (!m) return { ...text("Recusado: o alvo tem de ser owner/repo#n ou repo#n (o card)."), isError: true };
      const alvo = { repo: m[1], card: Number(m[2]) };
      const recusado = (motivo: string) => ({ ...text(`Recusado: ${motivo}`), isError: true });
      const mostrar = (cs: criterios.Criterio[]) =>
        cs.map((c) => `${c.k}. [${c.estado}] ${c.texto}` + (c.evidencia ? ` (head ${c.evidencia.head.slice(0, 7)})` : "") + (c.fala_id ? ` (fala ${c.fala_id})` : "")).join("\n");

      if (args.acao === "listar") {
        const cs = criterios.listar(db, alvo);
        if (cs.length === 0) return text(`Nenhum critério registrado para ${alvo.repo}#${alvo.card}.`);
        return text(
          mostrar(cs) +
            "\n\n" +
            JSON.stringify(cs.map((c) => ({ k: c.k, estado: c.estado, texto_sha256: c.texto_sha256, evidencia: c.evidencia, fala_id: c.fala_id, historico: c.historico.length })))
        );
      }
      // Só comenta quando a chamada gravou algo: `registrar` idempotente e `novo_head` repetido não
      // geram comentário público.
      const eventos = () => criterios.listar(db, alvo).reduce((n, c) => n + c.historico.length, 0);
      const antes = eventos();
      if (args.acao === "registrar") {
        if (!args.criterios?.length) return recusado("registrar pede a lista `criterios`");
        const r = criterios.registrar(db, alvo, args.criterios);
        if (!r.ok) return recusado(r.motivo);
      } else if (args.acao === "transicionar") {
        if (args.k === undefined || !args.estado) return recusado("transicionar pede `k` e `estado`");
        const r = criterios.transicionar(db, alvo, { k: args.k, estado: args.estado, evidencia: args.evidencia, fala_id: args.fala_id, motivo: args.motivo });
        if (!r.ok) return recusado(r.motivo);
      } else {
        if (!args.head) return recusado("novo_head pede `head`");
        const r = criterios.novoHead(db, alvo, args.head);
        if (!r.ok) return recusado(r.motivo);
      }
      grafo.sincronizarCriterios();
      const cs = criterios.listar(db, alvo);
      const alterou = eventos() > antes;

      // Comentário público: o mesmo opt-in e a mesma resolução de alvo do `lembrar`.
      let pub = "";
      if (alterou && args.publicar !== false) {
        const cfg = loadConfig();
        const repos = cfg.github?.repos ?? [];
        const escrita = cfg.efetiva.escrita;
        const legado = escrita === null || escrita === undefined;
        const lista = !legado && Array.isArray((escrita as { comentarioNoCard?: unknown }).comentarioNoCard)
          ? ((escrita as { comentarioNoCard: unknown[] }).comentarioNoCard.filter((r) => typeof r === "string") as string[])
          : [];
        const entrada: EntradaAlvo = { repos, permitidos: legado ? repos : lista, legado, temCard: () => false };
        const p = criterios.publicarComentario(cs, args.alvo.trim(), entrada, (repoFull, numero, corpo) => {
          execFileSync("gh", ["issue", "comment", numero, "--repo", repoFull, "--body", corpo], { encoding: "utf8", windowsHide: true, timeout: 30_000 });
        });
        pub = p.onde ? `\nPublicado em ${p.onde}` : `\nNão publicado: ${p.motivo}`;
      }
      return text(mostrar(cs) + pub);
    }
  );
}
