// =========================================================================
// assistente-mcp — Conector do Claude (claude.ai) para a aba "Assistente"
//
// O que tem aqui:
//  1. Um "porteiro" OAuth próprio (com PKCE). O crachá (token) que ele entrega
//     só funciona AQUI DENTRO: não vale como login do Supabase nem abre nenhuma
//     outra parte do aplicativo. Os crachás ficam guardados só como "impressão
//     digital" (hash), nunca o valor de verdade.
//  2. O servidor MCP (Streamable HTTP, sem sessão), que fala tanto a versão
//     nova do protocolo (2026-07-28) quanto as anteriores (com "initialize").
//  3. As 11 ações combinadas — e NENHUMA outra. Sem apagar nada.
//
// Segurança:
//  - Só toca nas tabelas assistente_* (pendências, indicações, lembretes,
//    passagens e as tabelas internas do porteiro) e na portfolio_cronograma
//    (Atualização do portfólio, desde 2026-12). Nada de financeiro etc.
//  - O banco também bloqueia apagar nessas tabelas (ver assistente_setup.sql).
//  - Só o e-mail da dona consegue autorizar (com senha, na página
//    edilainesantos.com/conectar-claude/).
//  - O retorno do login só pode ir pro endereço oficial do Claude.
//
// Publicar: Supabase > Edge Functions > nome "assistente-mcp", com
// "Verify JWT" DESLIGADO (o porteiro daqui faz a própria checagem).
// Não precisa cadastrar nenhuma chave: SUPABASE_URL e
// SUPABASE_SERVICE_ROLE_KEY o Supabase já entrega sozinho.
// =========================================================================

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// ---------- Configuração ----------
const DONA_EMAIL = "edilainesantosugc@gmail.com";
const BASE = "https://dqtoxxngjqyoibdgmrjr.supabase.co/functions/v1/assistente-mcp";
const MCP_URL = `${BASE}/mcp`;
const PAGINA_AUTORIZACAO = "https://edilainesantos.com/conectar-claude/";

// Únicos endereços pra onde o código de autorização pode voltar (os do Claude)
const REDIRECTS_PERMITIDOS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
];
// Páginas que podem chamar /validar, /aprovar, /negar, /revogar-tudo pelo navegador
const ORIGENS_PAGINA = [
  "https://edilainesantos.com",
  "https://www.edilainesantos.com",
  "http://localhost:8765",
];
// Origens aceitas no endpoint MCP (o Claude chama de servidor, normalmente sem Origin)
const ORIGENS_MCP = ["https://claude.ai", "https://claude.com"];

const VALIDADE_CODIGO_MS = 10 * 60 * 1000;          // 10 minutos
const VALIDADE_ACESSO_S = 60 * 60;                  // 1 hora
const VALIDADE_RENOVACAO_MS = 30 * 24 * 3600 * 1000; // 30 dias
const MAX_CLIENTES = 100;

const VERSAO_MODERNA = "2026-07-28";
const VERSOES_LEGADAS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "assistente-edi", version: "1.0.0" };
const INSTRUCOES =
  "Conector da aba Assistente do painel da Edi: pendências, compras/indicações, lembretes e o prompt de passagem. " +
  "Não existe apagar: para tirar algo da lista, mude o status (ex.: Feito, Desisti). " +
  "Prioridade das pendências: 1 = traz dinheiro, 2 = destrava postagens, 3 = conteúdo novo, 4 = pessoal/sem prioridade. " +
  "As pendências ficam numa Matriz de Eisenhower (campo quadrante): " +
  "\"Faça na hora\" = importante e urgente; \"Programe-se\" = importante mas não urgente (use data_agendada pra marcar quando fazer); " +
  "\"Delegue\" = urgente mas não importante; \"Tempo livre ou elimine\" = não urgente e não importante. " +
  "Pendência sem quadrante fica na faixa \"Sem quadrante\" até ser classificada — não classifique sozinho sem a Edi pedir ou aprovar. " +
  "Para eliminar uma pendência, use o status Descartado (não existe apagar). " +
  "Também há o Cronograma de Conteúdos do Instagram (ações *_cronograma): veja a descrição de listar_cronograma. " +
  "E a Atualização do portfólio (ações *_portfolio): ideias de vídeos pro portfólio de UGC, com roteiro escrito em blocos; " +
  "quando a Edi criar um roteiro de portfólio (ex.: com a skill de roteiro) e pedir pra salvar, grave no campo roteiro da ideia certa " +
  "(confira o id com listar_atualizacao_portfolio; se não existir ideia, crie com adicionar_ideia_portfolio). Veja a descrição de listar_atualizacao_portfolio.";

// ---------- Utilitários ----------
function json(corpo: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

function aleatorio(bytes = 32) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Bytes(texto: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)));
}
async function hashHex(texto: string) {
  return [...await sha256Bytes(texto)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function s256(verifier: string) {
  const b = await sha256Bytes(verifier);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function corsPagina(req: Request): Record<string, string> {
  const origem = req.headers.get("Origin") ?? "";
  if (!ORIGENS_PAGINA.includes(origem)) return {};
  return {
    "Access-Control-Allow-Origin": origem,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
  };
}

function erroOAuth(error: string, descricao: string, status = 400, extra: Record<string, string> = {}) {
  return json({ error, error_description: descricao }, status, extra);
}

// ---------- Metadados (descoberta automática pelo Claude) ----------
function metadadosRecurso() {
  return {
    resource: MCP_URL,
    authorization_servers: [BASE],
    scopes_supported: ["assistente"],
    bearer_methods_supported: ["header"],
    resource_name: "Assistente da Edi",
  };
}

function metadadosPorteiro() {
  return {
    issuer: BASE,
    authorization_endpoint: PAGINA_AUTORIZACAO,
    token_endpoint: `${BASE}/token`,
    registration_endpoint: `${BASE}/register`,
    jwks_uri: `${BASE}/jwks`,
    scopes_supported: ["assistente"],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
  };
}

// ---------- Cadastro automático do Claude (Dynamic Client Registration) ----------
async function registrar(req: Request) {
  let corpo: any;
  try { corpo = await req.json(); } catch { return erroOAuth("invalid_client_metadata", "JSON inválido"); }
  const uris = Array.isArray(corpo?.redirect_uris) ? corpo.redirect_uris : [];
  if (!uris.length || !uris.every((u: unknown) => typeof u === "string" && REDIRECTS_PERMITIDOS.includes(u))) {
    return erroOAuth("invalid_redirect_uri", "Este conector só aceita o endereço de retorno oficial do Claude.");
  }
  const { count } = await db.from("assistente_oauth_clientes").select("client_id", { count: "exact", head: true });
  if ((count ?? 0) >= MAX_CLIENTES) return erroOAuth("invalid_client_metadata", "Limite de cadastros atingido.", 400);

  const clientId = "cli_" + aleatorio(18);
  const nome = typeof corpo?.client_name === "string" ? corpo.client_name.slice(0, 100) : "Claude";
  const { error } = await db.from("assistente_oauth_clientes").insert({ client_id: clientId, nome, redirect_uris: uris });
  if (error) { console.error("registrar:", error.message); return erroOAuth("server_error", "Falha ao cadastrar", 500); }

  return json({
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: nome,
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: "assistente",
  }, 201);
}

// Confere se o pedido de autorização é legítimo (antes de mostrar qualquer coisa)
async function conferirPedido(p: any) {
  if (p?.response_type !== "code") return "Tipo de resposta inválido.";
  if (typeof p?.client_id !== "string" || typeof p?.redirect_uri !== "string") return "Pedido incompleto.";
  if (typeof p?.code_challenge !== "string" || p.code_challenge.length < 43 || p.code_challenge.length > 128) return "Pedido sem proteção PKCE.";
  if (p?.code_challenge_method !== "S256") return "Método de proteção não suportado.";
  if (p?.resource && p.resource !== MCP_URL && p.resource !== BASE) return "Recurso desconhecido.";
  const { data: cliente } = await db.from("assistente_oauth_clientes").select("*").eq("client_id", p.client_id).maybeSingle();
  if (!cliente) return "Aplicativo não cadastrado.";
  if (!REDIRECTS_PERMITIDOS.includes(p.redirect_uri) || !cliente.redirect_uris.includes(p.redirect_uri)) return "Endereço de retorno não permitido.";
  return null;
}

async function emailDoLogin(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user?.email) return null;
  return data.user.email.toLowerCase();
}

function urlRetorno(redirectUri: string, params: Record<string, string | undefined>) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return u.toString();
}

async function validar(req: Request, cors: Record<string, string>) {
  const p = await req.json().catch(() => null);
  const problema = await conferirPedido(p);
  if (problema) return json({ ok: false, erro: problema }, 400, cors);
  return json({ ok: true }, 200, cors);
}

async function aprovar(req: Request, cors: Record<string, string>) {
  const p = await req.json().catch(() => null);
  const problema = await conferirPedido(p);
  if (problema) return json({ ok: false, erro: problema }, 400, cors);
  const email = await emailDoLogin(req);
  if (email !== DONA_EMAIL) return json({ ok: false, erro: "Só a dona do painel pode autorizar." }, 403, cors);

  const codigo = "cod_" + aleatorio(32);
  const { error } = await db.from("assistente_oauth_codigos").insert({
    codigo_hash: await hashHex(codigo),
    client_id: p.client_id,
    redirect_uri: p.redirect_uri,
    code_challenge: p.code_challenge,
    expira_em: new Date(Date.now() + VALIDADE_CODIGO_MS).toISOString(),
  });
  if (error) { console.error("aprovar:", error.message); return json({ ok: false, erro: "Falha ao gerar autorização." }, 500, cors); }
  return json({ ok: true, redirect: urlRetorno(p.redirect_uri, { code: codigo, state: p.state, iss: BASE }) }, 200, cors);
}

async function negar(req: Request, cors: Record<string, string>) {
  const p = await req.json().catch(() => null);
  const problema = await conferirPedido(p);
  if (problema) return json({ ok: false, erro: problema }, 400, cors);
  return json({ ok: true, redirect: urlRetorno(p.redirect_uri, { error: "access_denied", state: p.state, iss: BASE }) }, 200, cors);
}

async function revogarTudo(req: Request, cors: Record<string, string>) {
  const email = await emailDoLogin(req);
  if (email !== DONA_EMAIL) return json({ ok: false, erro: "Só a dona do painel pode fazer isso." }, 403, cors);
  const { error } = await db.from("assistente_oauth_tokens").update({ revogado: true }).eq("revogado", false);
  if (error) return json({ ok: false, erro: "Falha ao desconectar." }, 500, cors);
  return json({ ok: true }, 200, cors);
}

async function emitirTokens(clientId: string) {
  const acesso = "ast_" + aleatorio(32);
  const renovacao = "asr_" + aleatorio(32);
  const { error } = await db.from("assistente_oauth_tokens").insert([
    { token_hash: await hashHex(acesso), tipo: "access", client_id: clientId, expira_em: new Date(Date.now() + VALIDADE_ACESSO_S * 1000).toISOString() },
    { token_hash: await hashHex(renovacao), tipo: "refresh", client_id: clientId, expira_em: new Date(Date.now() + VALIDADE_RENOVACAO_MS).toISOString() },
  ]);
  if (error) throw error;
  return { access_token: acesso, token_type: "Bearer", expires_in: VALIDADE_ACESSO_S, refresh_token: renovacao, scope: "assistente" };
}

async function token(req: Request) {
  const tipo = req.headers.get("Content-Type") ?? "";
  let f: URLSearchParams;
  if (tipo.includes("application/json")) {
    const j = await req.json().catch(() => ({}));
    f = new URLSearchParams(Object.entries(j ?? {}).map(([k, v]) => [k, String(v)]));
  } else {
    f = new URLSearchParams(await req.text());
  }
  // limpeza oportunista do que já venceu há mais de 1 dia
  const ontem = new Date(Date.now() - 86400000).toISOString();
  db.from("assistente_oauth_codigos").delete().lt("expira_em", ontem).then(() => {});
  db.from("assistente_oauth_tokens").delete().lt("expira_em", ontem).then(() => {});

  const clientId = f.get("client_id") ?? "";
  const grant = f.get("grant_type");

  try {
    if (grant === "authorization_code") {
      const codigo = f.get("code") ?? "";
      const verifier = f.get("code_verifier") ?? "";
      if (!codigo || !verifier) return erroOAuth("invalid_request", "Faltou code ou code_verifier.");
      // Marca como usado de forma atômica: se já foi usado, não devolve linha nenhuma
      const { data: linhas } = await db.from("assistente_oauth_codigos")
        .update({ usado: true })
        .eq("codigo_hash", await hashHex(codigo)).eq("usado", false)
        .select();
      const c = linhas?.[0];
      if (!c) return erroOAuth("invalid_grant", "Código inválido ou já usado.");
      if (new Date(c.expira_em).getTime() < Date.now()) return erroOAuth("invalid_grant", "Código vencido.");
      if (clientId && c.client_id !== clientId) return erroOAuth("invalid_grant", "Código de outro aplicativo.");
      const redirect = f.get("redirect_uri");
      if (redirect && redirect !== c.redirect_uri) return erroOAuth("invalid_grant", "Endereço de retorno diferente.");
      if (await s256(verifier) !== c.code_challenge) return erroOAuth("invalid_grant", "PKCE não confere.");
      return json(await emitirTokens(c.client_id));
    }

    if (grant === "refresh_token") {
      const r = f.get("refresh_token") ?? "";
      const { data: linhas } = await db.from("assistente_oauth_tokens")
        .update({ revogado: true })
        .eq("token_hash", await hashHex(r)).eq("tipo", "refresh").eq("revogado", false)
        .select();
      const t = linhas?.[0];
      if (!t) return erroOAuth("invalid_grant", "Renovação inválida.");
      if (new Date(t.expira_em).getTime() < Date.now()) return erroOAuth("invalid_grant", "Renovação vencida.");
      if (clientId && t.client_id !== clientId) return erroOAuth("invalid_grant", "Renovação de outro aplicativo.");
      return json(await emitirTokens(t.client_id));
    }

    return erroOAuth("unsupported_grant_type", "Tipo de pedido não suportado.");
  } catch (e) {
    console.error("token:", (e as Error)?.message ?? e);
    return erroOAuth("server_error", "Falha interna.", 500);
  }
}

async function tokenValido(req: Request) {
  const t = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t.startsWith("ast_")) return false;
  const { data } = await db.from("assistente_oauth_tokens").select("expira_em, revogado")
    .eq("token_hash", await hashHex(t)).eq("tipo", "access").maybeSingle();
  return !!data && !data.revogado && new Date(data.expira_em).getTime() > Date.now();
}

// =========================================================================
// AS 11 AÇÕES
// =========================================================================
const CATEGORIAS = ["Roteiros", "Edição", "Estudos", "Projetos", "Pessoal", "Mudança", "Outros"];
const STATUS_PEND = ["Pendente", "Em andamento", "Feito", "Descartado"];
const STATUS_PEND_ESCONDIDOS = ["Feito", "Descartado"];
const QUADRANTES = ["Faça na hora", "Programe-se", "Delegue", "Tempo livre ou elimine"];
const SEM_QUADRANTE = "Sem quadrante";
const EXPLICA_QUADRANTES =
  "Quadrantes: \"Faça na hora\" = importante e urgente; \"Programe-se\" = importante mas não urgente; " +
  "\"Delegue\" = urgente mas não importante; \"Tempo livre ou elimine\" = não urgente e não importante.";

// Quadrante: texto vazio ou null = tirar do quadrante (volta pra "Sem quadrante")
function quadrante(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "" || v === SEM_QUADRANTE) return null;
  return opcao(v, "quadrante", QUADRANTES);
}
// ---------- Cronograma de Conteúdos (tabela assistente_cronograma) ----------
const CRON_DIAS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo", "Extra", "Stories", "A definir"];
const CRON_STATUS = ["Sugestão (aprovar)", "Ideia aprovada", "Roteiro pronto", "A gravar", "Em produção",
  "Gravado (falta editar)", "Em teste", "Postado", "A confirmar", "Descartado"];
const CRON_METRICAS_INT = ["visualizacoes", "alcance", "curtidas", "comentarios", "compartilhamentos", "salvamentos", "seguidores_ganhos"];
const CRON_METRICAS_PCT = ["nao_seguidores_pct", "taxa_pulo_pct"];
const CRON_METRICAS = [...CRON_METRICAS_INT, ...CRON_METRICAS_PCT, "tempo_medio_seg"];
const CRON_EXPLICA =
  "Cronograma de Conteúdos do Instagram da Edi. Duas listas: Grade (ideias em andamento, na ORDEM MANUAL que a Edi deixa — " +
  "ela sobe pro topo o que escolheu pra semana seguinte) e Postados (o que já foi postado, mais recente primeiro). " +
  "Colunas: dia (" + CRON_DIAS.join(", ") + "), tema, ideia (título), formato, status, observacoes (texto longo: roteiro, legenda, decisões, o que falta — sempre salvo INTEIRO), " +
  "link_roteiro (opcional: link do documento do roteiro, sempre começando com https://), " +
  "data_prevista (opcional, AAAA-MM-DD: a data exata planejada; ao gravar uma data, o dia vira o dia da semana dela, exceto se o dia for Extra ou Stories). " +
  "Avisos devolvidos: atrasada (data prevista já passou e não foi postado) e dia_diferente_da_data. " +
  "Status: " + CRON_STATUS.join(", ") + ". Regras automáticas: status Postado move pra Postados guardando data_postagem (hoje se não informada); " +
  "sair do Postado volta pra Grade no fim do bloco do dia; ideia nova entra no fim do bloco do dia dela; a ordem NUNCA muda fora isso " +
  "(não existe ação de reordenar: a Edi arrasta no painel). Não existe apagar: pra tirar uma ideia, status Descartado (fica escondida). " +
  "Em Postados há métricas preenchidas 48h depois de postar: visualizacoes, alcance, nao_seguidores_pct (%), tempo_medio_seg (segundos), " +
  "taxa_pulo_pct (%), curtidas, comentarios, compartilhamentos, salvamentos, seguidores_ganhos e anotacao_metricas. " +
  "Quando o post do Instagram está ligado (ig_media_id), a maioria das métricas vem SOZINHA do Instagram (48h e 7 dias depois de postar); " +
  "metricas_origem diz de onde veio cada número (\"instagram\" ou \"manual\" = digitado) e metricas_atualizadas_em é a última busca. " +
  "O Instagram NÃO entrega nao_seguidores_pct (nunca) nem seguidores_ganhos de Reels: esses são digitados. " +
  "metricas_pendentes = true quando falta ligar o post ou falta um desses números digitados.";

// Link do roteiro: opcional, só https:// (vazio/null limpa)
function linkRoteiro(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string") throw new ErroUso(`"link_roteiro" precisa ser texto.`);
  const u = v.trim();
  let ok = /^https:\/\//i.test(u) && u.length <= 2000;
  if (ok) { try { new URL(u); } catch { ok = false; } }
  if (!ok) throw new ErroUso(`"link_roteiro" precisa ser um endereço completo que começa com https://`);
  return u;
}

function numeroMetrica(v: unknown, campo: string) {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new ErroUso(`"${campo}" precisa ser um número sem sinal negativo.`);
  if (CRON_METRICAS_INT.includes(campo) && !Number.isInteger(n)) throw new ErroUso(`"${campo}" precisa ser número inteiro.`);
  if (CRON_METRICAS_PCT.includes(campo) && n > 100) throw new ErroUso(`"${campo}" é porcentagem: de 0 a 100.`);
  return n;
}
// ---------- Data prevista ----------
const CRON_DIAS_FIXOS = ["Extra", "Stories"];   // não mudam quando grava a data
const NOMES_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
function diaDaData(iso: string) {
  const [a, m, d] = iso.split("-").map(Number);
  return NOMES_SEMANA[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}
function hojeSP() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });   // AAAA-MM-DD
}
function avisosDataCron(it: any) {
  const atrasada = it.lista === "Grade" && !!it.data_prevista && it.data_prevista < hojeSP() && !["Postado", "Descartado"].includes(it.status);
  const dia_diferente_da_data = it.lista === "Grade" && !!it.data_prevista && !CRON_DIAS_FIXOS.includes(it.dia) && it.dia !== diaDaData(it.data_prevista);
  return { atrasada, dia_diferente_da_data };
}

// O que o Instagram NÃO entrega por tipo de post (fica manual e conta como pendente)
const CRON_MANUAIS: Record<string, string[]> = { REELS: ["nao_seguidores_pct", "seguidores_ganhos"], FEED: ["nao_seguidores_pct"] };
function metricasPendentesCron(it: any) {
  if (it.lista !== "Postados" || !it.data_postagem) return false;
  const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  hoje.setHours(0, 0, 0, 0);
  const [a, m, d] = String(it.data_postagem).split("-").map(Number);
  const dias = Math.round((hoje.getTime() - new Date(a, m - 1, d).getTime()) / 86400000);
  if (dias < 2) return false;
  if (!it.ig_media_id) return true;                       // falta ligar o post do Instagram
  return (CRON_MANUAIS[it.ig_tipo || "REELS"] ?? []).some((c) => it[c] === null || it[c] === undefined);
}
function itemCronParaSaida(it: any, ordem?: number) {
  const { posicao: _p, ...resto } = it;
  return { ...(ordem ? { ordem } : {}), ...resto, metricas_pendentes: metricasPendentesCron(it), ...avisosDataCron(it) };
}

function dataMaisProxima(p: any) {
  return [p.data_limite, p.data_agendada].filter(Boolean).sort()[0] ?? "9999-12-31";
}
// Mesma ordem do painel (js/assistente.js > pendenciasVisiveis), agrupando por quadrante:
// dentro de cada quadrante, COM data primeiro (mais próxima antes; empate pela prioridade),
// SEM data depois (por prioridade); por fim, a mais nova primeiro.
function ordemPendencias(x: any, y: any) {
  const iq = (p: any) => { const i = QUADRANTES.indexOf(p.quadrante); return i < 0 ? QUADRANTES.length : i; };
  return (iq(x) - iq(y)) ||
    dataMaisProxima(x).localeCompare(dataMaisProxima(y)) ||
    (x.prioridade - y.prioridade) ||
    String(y.created_at).localeCompare(String(x.created_at));
}
const STATUS_IND = ["Quero comprar", "Comprado", "Desisti"];
const STATUS_LEMB = ["Pendente", "Feito"];
const LIMITE_LISTA = 300;

class ErroUso extends Error {}

function texto(v: unknown, campo: string, max: number, obrigatorio = false): string | null | undefined {
  if (v === undefined) { if (obrigatorio) throw new ErroUso(`Campo "${campo}" é obrigatório.`); return undefined; }
  if (v === null || v === "") { if (obrigatorio) throw new ErroUso(`Campo "${campo}" é obrigatório.`); return null; }
  if (typeof v !== "string") throw new ErroUso(`Campo "${campo}" precisa ser texto.`);
  if (obrigatorio && !v.trim()) throw new ErroUso(`Campo "${campo}" é obrigatório.`);
  if (v.length > max) throw new ErroUso(`Campo "${campo}" passou de ${max} caracteres.`);
  return v;
}
function opcao(v: unknown, campo: string, lista: string[]) {
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !lista.includes(v)) throw new ErroUso(`Campo "${campo}" precisa ser um destes: ${lista.join(", ")}.`);
  return v;
}
function data(v: unknown, campo: string, obrigatorio = false): string | null | undefined {
  if (v === undefined) { if (obrigatorio) throw new ErroUso(`Campo "${campo}" é obrigatório.`); return undefined; }
  if (v === null || v === "") { if (obrigatorio) throw new ErroUso(`Campo "${campo}" é obrigatório.`); return null; }
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) throw new ErroUso(`Campo "${campo}" precisa ser uma data AAAA-MM-DD.`);
  return v;
}
function prioridade(v: unknown) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 4) throw new ErroUso(`"prioridade" precisa ser 1, 2, 3 ou 4.`);
  return n;
}
function idObrigatorio(v: unknown) {
  if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw new ErroUso(`"id" inválido.`);
  return v;
}
function semIndefinidos(o: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}
function falha(error: { message: string } | null) {
  if (error) { console.error("db:", error.message); throw new Error("Erro no banco de dados."); }
}

async function atualizar(tabela: string, id: string, campos: Record<string, unknown>) {
  const limpos = semIndefinidos(campos);
  if (!Object.keys(limpos).length) throw new ErroUso("Informe pelo menos um campo para atualizar.");
  const { data: linhas, error } = await db.from(tabela).update(limpos).eq("id", id).select();
  falha(error);
  if (!linhas?.length) throw new ErroUso("Nenhum item com esse id.");
  return linhas[0];
}

const S = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra });
const ANOT_LEITURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ANOT_CRIAR = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const ANOT_EDITAR = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const FERRAMENTAS: { def: any; executar: (a: any) => Promise<unknown> }[] = [
  {
    def: {
      name: "listar_pendencias", title: "Listar pendências", annotations: ANOT_LEITURA,
      description: "Lista as pendências (com quadrante e data_agendada) na MESMA ORDEM do painel: agrupadas por quadrante " +
        "(Faça na hora, Programe-se, Delegue, Tempo livre ou elimine, e por último as sem quadrante); dentro de cada quadrante, primeiro as COM data " +
        "(da mais próxima pra mais distante, usando a mais próxima entre data limite e data agendada; empate: prioridade), depois as SEM data, por prioridade (1 primeiro). " +
        "Sem filtro de status, devolve só as que NÃO estão Feito nem Descartado. Filtre por quadrante \"Sem quadrante\" pra ver as que ainda não foram classificadas. " + EXPLICA_QUADRANTES,
      inputSchema: { type: "object", additionalProperties: false, properties: {
        status: S("Filtrar por status", { enum: STATUS_PEND }),
        categoria: S("Filtrar por categoria", { enum: CATEGORIAS }),
        prioridade: { type: "integer", minimum: 1, maximum: 4, description: "1 traz dinheiro, 2 destrava postagens, 3 conteúdo novo, 4 pessoal/sem prioridade" },
        quadrante: S("Filtrar por quadrante (ou \"Sem quadrante\")", { enum: [...QUADRANTES, SEM_QUADRANTE] }),
      } },
    },
    executar: async (a) => {
      let q = db.from("assistente_pendencias").select("*");
      const st = opcao(a.status, "status", STATUS_PEND);
      q = st ? q.eq("status", st) : q.not("status", "in", `(${STATUS_PEND_ESCONDIDOS.join(",")})`);
      const cat = opcao(a.categoria, "categoria", CATEGORIAS); if (cat) q = q.eq("categoria", cat);
      const pr = prioridade(a.prioridade); if (pr) q = q.eq("prioridade", pr);
      if (a.quadrante !== undefined) {
        const qd = opcao(a.quadrante, "quadrante", [...QUADRANTES, SEM_QUADRANTE]);
        q = qd === SEM_QUADRANTE ? q.is("quadrante", null) : q.eq("quadrante", qd!);
      }
      const { data: linhas, error } = await q.limit(LIMITE_LISTA);
      falha(error);
      linhas!.sort(ordemPendencias);
      return { total: linhas!.length, pendencias: linhas };
    },
  },
  {
    def: {
      name: "adicionar_pendencia", title: "Adicionar pendência", annotations: ANOT_CRIAR,
      description: "Cria uma pendência nova. Status começa como Pendente se não for informado. Sem quadrante, ela vai pra faixa \"Sem quadrante\". " + EXPLICA_QUADRANTES,
      inputSchema: { type: "object", additionalProperties: false, required: ["titulo"], properties: {
        titulo: S("Título curto"),
        descricao: S("Descrição livre (pode ser longa)"),
        categoria: S("Categoria (padrão: Outros)", { enum: CATEGORIAS }),
        prioridade: { type: "integer", minimum: 1, maximum: 4, description: "1 traz dinheiro, 2 destrava postagens, 3 conteúdo novo, 4 pessoal/sem prioridade (padrão 4)" },
        quadrante: S("Quadrante da matriz (opcional)", { enum: QUADRANTES }),
        status: S("Status inicial", { enum: STATUS_PEND }),
        data_limite: S("Data limite AAAA-MM-DD (opcional)"),
        data_agendada: S("Data agendada AAAA-MM-DD (opcional; usada principalmente no Programe-se)"),
      } },
    },
    executar: async (a) => {
      const linha = semIndefinidos({
        titulo: texto(a.titulo, "titulo", 300, true),
        descricao: texto(a.descricao, "descricao", 20000),
        categoria: opcao(a.categoria, "categoria", CATEGORIAS),
        prioridade: prioridade(a.prioridade),
        quadrante: quadrante(a.quadrante),
        status: opcao(a.status, "status", STATUS_PEND),
        data_limite: data(a.data_limite, "data_limite"),
        data_agendada: data(a.data_agendada, "data_agendada"),
      });
      const { data: d, error } = await db.from("assistente_pendencias").insert(linha).select().single();
      falha(error);
      return { criada: d };
    },
  },
  {
    def: {
      name: "atualizar_pendencia", title: "Atualizar pendência", annotations: ANOT_EDITAR,
      description: "Muda status, quadrante, prioridade, texto, categoria ou datas de uma pendência. Para tirar da lista, mude o status para Feito ou Descartado (não existe apagar). " +
        "Para limpar data_limite ou data_agendada, envie vazio. Para tirar do quadrante (voltar pra \"Sem quadrante\"), envie quadrante vazio. " + EXPLICA_QUADRANTES,
      inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: {
        id: S("id da pendência"),
        titulo: S("Novo título"),
        descricao: S("Nova descrição"),
        categoria: S("Nova categoria", { enum: CATEGORIAS }),
        prioridade: { type: "integer", minimum: 1, maximum: 4 },
        quadrante: S("Novo quadrante, ou vazio para voltar pra \"Sem quadrante\"", { enum: [...QUADRANTES, ""] }),
        status: S("Novo status", { enum: STATUS_PEND }),
        data_limite: S("Nova data limite AAAA-MM-DD, ou vazio para remover"),
        data_agendada: S("Nova data agendada AAAA-MM-DD, ou vazio para remover"),
      } },
    },
    executar: async (a) => ({ atualizada: await atualizar("assistente_pendencias", idObrigatorio(a.id), {
      titulo: a.titulo === undefined ? undefined : texto(a.titulo, "titulo", 300, true),
      descricao: texto(a.descricao, "descricao", 20000),
      categoria: opcao(a.categoria, "categoria", CATEGORIAS),
      prioridade: prioridade(a.prioridade),
      quadrante: quadrante(a.quadrante),
      status: opcao(a.status, "status", STATUS_PEND),
      data_limite: data(a.data_limite, "data_limite"),
      data_agendada: data(a.data_agendada, "data_agendada"),
    }) }),
  },
  {
    def: {
      name: "listar_indicacoes", title: "Listar compras e indicações", annotations: ANOT_LEITURA,
      description: "Lista as indicações de compra, com quem indicou cada uma. Pode filtrar por status.",
      inputSchema: { type: "object", additionalProperties: false, properties: {
        status: S("Filtrar por status", { enum: STATUS_IND }),
      } },
    },
    executar: async (a) => {
      let q = db.from("assistente_indicacoes").select("*");
      const st = opcao(a.status, "status", STATUS_IND); if (st) q = q.eq("status", st);
      const { data: linhas, error } = await q.order("quem_indicou").order("created_at", { ascending: false }).limit(LIMITE_LISTA);
      falha(error);
      return { total: linhas!.length, indicacoes: linhas };
    },
  },
  {
    def: {
      name: "adicionar_indicacao", title: "Adicionar indicação", annotations: ANOT_CRIAR,
      description: "Cria uma indicação de compra. Status começa como Quero comprar se não for informado.",
      inputSchema: { type: "object", additionalProperties: false, required: ["produto"], properties: {
        produto: S("Produto"),
        marca_modelo: S("Marca e modelo"),
        detalhes: S("Detalhes livres"),
        quem_indicou: S("Quem indicou (ex.: Júlia Pazza, Rangel)"),
        link: S("Link (opcional)"),
        status: S("Status inicial", { enum: STATUS_IND }),
      } },
    },
    executar: async (a) => {
      const linha = semIndefinidos({
        produto: texto(a.produto, "produto", 300, true),
        marca_modelo: texto(a.marca_modelo, "marca_modelo", 300),
        detalhes: texto(a.detalhes, "detalhes", 20000),
        quem_indicou: texto(a.quem_indicou, "quem_indicou", 200),
        link: texto(a.link, "link", 2000),
        status: opcao(a.status, "status", STATUS_IND),
      });
      const { data: d, error } = await db.from("assistente_indicacoes").insert(linha).select().single();
      falha(error);
      return { criada: d };
    },
  },
  {
    def: {
      name: "atualizar_indicacao", title: "Atualizar indicação", annotations: ANOT_EDITAR,
      description: "Muda campos ou o status de uma indicação (Quero comprar, Comprado, Desisti). Não existe apagar.",
      inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: {
        id: S("id da indicação"),
        produto: S("Produto"),
        marca_modelo: S("Marca e modelo"),
        detalhes: S("Detalhes"),
        quem_indicou: S("Quem indicou"),
        link: S("Link"),
        status: S("Novo status", { enum: STATUS_IND }),
      } },
    },
    executar: async (a) => ({ atualizada: await atualizar("assistente_indicacoes", idObrigatorio(a.id), {
      produto: a.produto === undefined ? undefined : texto(a.produto, "produto", 300, true),
      marca_modelo: texto(a.marca_modelo, "marca_modelo", 300),
      detalhes: texto(a.detalhes, "detalhes", 20000),
      quem_indicou: texto(a.quem_indicou, "quem_indicou", 200),
      link: texto(a.link, "link", 2000),
      status: opcao(a.status, "status", STATUS_IND),
    }) }),
  },
  {
    def: {
      name: "listar_lembretes", title: "Listar lembretes", annotations: ANOT_LEITURA,
      description: "Lista os lembretes por data (mais próximos primeiro). Sem filtro de status, devolve só os Pendentes.",
      inputSchema: { type: "object", additionalProperties: false, properties: {
        status: S("Filtrar por status", { enum: STATUS_LEMB }),
      } },
    },
    executar: async (a) => {
      const st = opcao(a.status, "status", STATUS_LEMB) ?? "Pendente";
      const { data: linhas, error } = await db.from("assistente_lembretes").select("*").eq("status", st)
        .order("data", { ascending: st === "Pendente" }).limit(LIMITE_LISTA);
      falha(error);
      return { total: linhas!.length, lembretes: linhas };
    },
  },
  {
    def: {
      name: "adicionar_lembrete", title: "Adicionar lembrete", annotations: ANOT_CRIAR,
      description: "Cria um lembrete para uma data.",
      inputSchema: { type: "object", additionalProperties: false, required: ["texto", "data"], properties: {
        texto: S("Texto do lembrete"),
        data: S("Data AAAA-MM-DD"),
      } },
    },
    executar: async (a) => {
      const { data: d, error } = await db.from("assistente_lembretes").insert({
        texto: texto(a.texto, "texto", 2000, true),
        data: data(a.data, "data", true),
      }).select().single();
      falha(error);
      return { criado: d };
    },
  },
  {
    def: {
      name: "atualizar_lembrete", title: "Atualizar lembrete", annotations: ANOT_EDITAR,
      description: "Muda o texto, a data ou o status (Pendente/Feito) de um lembrete. Não existe apagar.",
      inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: {
        id: S("id do lembrete"),
        texto: S("Novo texto"),
        data: S("Nova data AAAA-MM-DD"),
        status: S("Novo status", { enum: STATUS_LEMB }),
      } },
    },
    executar: async (a) => ({ atualizado: await atualizar("assistente_lembretes", idObrigatorio(a.id), {
      texto: a.texto === undefined ? undefined : texto(a.texto, "texto", 2000, true),
      data: a.data === undefined ? undefined : data(a.data, "data", true),
      status: opcao(a.status, "status", STATUS_LEMB),
    }) }),
  },
  {
    def: {
      name: "ler_passagem", title: "Ler passagem atual", annotations: ANOT_LEITURA,
      description: "Devolve o prompt de passagem ATUAL (o histórico não é devolvido).",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
    },
    executar: async () => {
      const { data: d, error } = await db.from("assistente_passagens").select("texto, created_at").eq("atual", true).maybeSingle();
      falha(error);
      return d ? { passagem: d.texto, salva_em: d.created_at } : { passagem: null, aviso: "Ainda não existe passagem salva." };
    },
  },
  {
    def: {
      name: "salvar_passagem", title: "Salvar passagem nova", annotations: ANOT_CRIAR,
      description: "Salva uma nova versão do prompt de passagem. A versão anterior vai automaticamente para o histórico. Envie o texto COMPLETO (substitui a atual).",
      inputSchema: { type: "object", additionalProperties: false, required: ["texto"], properties: {
        texto: S("Texto completo da nova passagem"),
      } },
    },
    executar: async (a) => {
      const t = texto(a.texto, "texto", 200000, true);
      const { data: d, error } = await db.rpc("assistente_salvar_passagem", { p_texto: t });
      falha(error);
      return { salva: true, salva_em: (d as any)?.created_at ?? null };
    },
  },
];

// ---------- Cronograma: 3 ações ----------
const CAMPOS_TEXTO_CRON: Record<string, number> = { tema: 500, ideia: 5000, formato: 500, observacoes: 500000, anotacao_metricas: 20000 };
const propsMetricas = Object.fromEntries(CRON_METRICAS.map((c) => [c, {
  type: ["number", "null"], minimum: 0, ...(CRON_METRICAS_PCT.includes(c) ? { maximum: 100 } : {}),
  description: c.endsWith("_pct") ? "porcentagem (0 a 100)" : c === "tempo_medio_seg" ? "segundos" : "número inteiro",
}]));

FERRAMENTAS.push(
  {
    def: {
      name: "listar_cronograma", title: "Listar cronograma de conteúdos", annotations: ANOT_LEITURA,
      description: "Lista o cronograma. Por padrão traz a Grade, sem Descartado, na mesma ordem do painel (campo ordem: 1 = topo): " +
        "primeiro as ideias COM data prevista, em ordem de data; depois as SEM data, na ordem manual que a Edi deixou. " +
        "Com lista Postados, traz do mais recente pro mais antigo, com métricas e o aviso metricas_pendentes (48h passadas e métricas vazias). " + CRON_EXPLICA,
      inputSchema: { type: "object", additionalProperties: false, properties: {
        lista: S("Grade (padrão) ou Postados", { enum: ["Grade", "Postados"] }),
        dia: S("Filtrar por dia", { enum: CRON_DIAS }),
        status: S("Filtrar por status (inclusive Descartado)", { enum: CRON_STATUS }),
        data_inicio: S("Período: data prevista a partir de (AAAA-MM-DD)"),
        data_fim: S("Período: data prevista até (AAAA-MM-DD)"),
        sem_data: { type: "boolean", description: "true = só as ideias sem data prevista" },
      } },
    },
    executar: async (a) => {
      const lista = opcao(a.lista, "lista", ["Grade", "Postados"]) ?? "Grade";
      let q = db.from("assistente_cronograma").select("*").eq("lista", lista);
      const dia = opcao(a.dia, "dia", CRON_DIAS); if (dia) q = q.eq("dia", dia);
      const ini = data(a.data_inicio, "data_inicio"); if (ini) q = q.gte("data_prevista", ini);
      const fimP = data(a.data_fim, "data_fim"); if (fimP) q = q.lte("data_prevista", fimP);
      if (a.sem_data === true) {
        if (ini || fimP) throw new ErroUso("Use sem_data OU o período (data_inicio/data_fim), não os dois.");
        q = q.is("data_prevista", null);
      } else if (a.sem_data !== undefined && a.sem_data !== false) {
        throw new ErroUso(`"sem_data" precisa ser true ou false.`);
      }
      const st = opcao(a.status, "status", CRON_STATUS);
      q = st ? q.eq("status", st) : q.neq("status", "Descartado");
      q = lista === "Grade" ? q.order("posicao", { ascending: true })
        : q.order("data_postagem", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
      const { data: linhas, error } = await q.limit(1000);
      falha(error);
      // Mesma ordem do painel: ideias COM data no topo, por data; SEM data embaixo, na ordem manual
      if (lista === "Grade") linhas!.sort((x: any, y: any) => {
        if (!!x.data_prevista !== !!y.data_prevista) return x.data_prevista ? -1 : 1;
        if (x.data_prevista) return x.data_prevista.localeCompare(y.data_prevista) || x.posicao - y.posicao;
        return x.posicao - y.posicao;
      });
      return { lista, total: linhas!.length, itens: linhas!.map((it, i) => itemCronParaSaida(it, lista === "Grade" ? i + 1 : undefined)) };
    },
  },
  {
    def: {
      name: "adicionar_ideia_cronograma", title: "Adicionar ideia ao cronograma", annotations: ANOT_CRIAR,
      description: "Cria uma ideia no cronograma. Ela entra no fim do bloco do dia dela na Grade (depois a Edi arrasta se quiser). " +
        "Status padrão: Sugestão (aprovar). Observações são salvas inteiras. " + CRON_EXPLICA,
      inputSchema: { type: "object", additionalProperties: false, required: ["ideia"], properties: {
        dia: S("Dia (padrão: A definir)", { enum: CRON_DIAS }),
        tema: S("Tema curto (ex.: Organização, Finanças)"),
        ideia: S("Título da ideia"),
        formato: S("Formato (ex.: Falado, Carrossel com fotos reais, Dublagem)"),
        status: S("Status inicial", { enum: CRON_STATUS }),
        observacoes: S("Texto longo, com quebras de linha se precisar (roteiro, legenda, decisões, o que falta)"),
        link_roteiro: S("Link do documento do roteiro (opcional; precisa começar com https://)"),
        data_prevista: S("Data prevista AAAA-MM-DD (opcional). O dia passa a ser o dia da semana dessa data, exceto Extra/Stories"),
        data_postagem: S("Só se o status já for Postado: data AAAA-MM-DD (padrão hoje)"),
      } },
    },
    executar: async (a) => {
      const prevista = data(a.data_prevista, "data_prevista");
      let diaNovo = opcao(a.dia, "dia", CRON_DIAS);
      if (prevista && !CRON_DIAS_FIXOS.includes(diaNovo ?? "")) diaNovo = diaDaData(prevista);
      const linha = semIndefinidos({
        data_prevista: prevista,
        dia: diaNovo,
        tema: texto(a.tema, "tema", CAMPOS_TEXTO_CRON.tema),
        ideia: texto(a.ideia, "ideia", CAMPOS_TEXTO_CRON.ideia, true),
        formato: texto(a.formato, "formato", CAMPOS_TEXTO_CRON.formato),
        status: opcao(a.status, "status", CRON_STATUS),
        observacoes: texto(a.observacoes, "observacoes", CAMPOS_TEXTO_CRON.observacoes),
        link_roteiro: linkRoteiro(a.link_roteiro),
        data_postagem: data(a.data_postagem, "data_postagem"),
      });
      const { data: d, error } = await db.from("assistente_cronograma").insert(linha).select().single();
      falha(error);
      return { criada: itemCronParaSaida(d) };
    },
  },
  {
    def: {
      name: "atualizar_ideia_cronograma", title: "Atualizar ideia do cronograma", annotations: ANOT_EDITAR,
      description: "Muda qualquer campo de uma ideia (dia, tema, ideia, formato, status, observações, data de postagem e métricas). " +
        "NUNCA muda a ordem — a única exceção é o status entrar/sair de Postado, que move entre Grade e Postados. " +
        "Envie só os campos que quer mudar; texto ou métrica vazio/null limpa o campo. Observações: envie o texto COMPLETO (substitui o anterior). " + CRON_EXPLICA,
      inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: {
        id: S("id da ideia"),
        dia: S("Novo dia", { enum: CRON_DIAS }),
        tema: S("Novo tema"),
        ideia: S("Novo título"),
        formato: S("Novo formato"),
        status: S("Novo status", { enum: CRON_STATUS }),
        observacoes: S("Observações completas (substitui o texto anterior)"),
        link_roteiro: S("Link do documento do roteiro (https://...), ou vazio para remover"),
        data_prevista: S("Data prevista AAAA-MM-DD, ou vazio para remover. Ao gravar uma data, o dia acompanha (exceto Extra/Stories)"),
        data_postagem: S("Data de postagem AAAA-MM-DD"),
        ...propsMetricas,
        anotacao_metricas: S("Anotação sobre as métricas"),
      } },
    },
    executar: async (a) => {
      const id = idObrigatorio(a.id);
      const prevista = data(a.data_prevista, "data_prevista");
      let diaNovo = opcao(a.dia, "dia", CRON_DIAS);
      if (prevista) {
        // O dia acompanha a data (igual ao painel), a não ser que o dia efetivo seja Extra/Stories
        let diaEfetivo = diaNovo;
        if (diaEfetivo === undefined) {
          const { data: atual, error } = await db.from("assistente_cronograma").select("dia").eq("id", id).maybeSingle();
          falha(error);
          if (!atual) throw new ErroUso("Nenhum item com esse id.");
          diaEfetivo = atual.dia;
        }
        if (!CRON_DIAS_FIXOS.includes(diaEfetivo!)) diaNovo = diaDaData(prevista);
      }
      const campos: Record<string, unknown> = {
        data_prevista: prevista,
        dia: diaNovo,
        tema: texto(a.tema, "tema", CAMPOS_TEXTO_CRON.tema),
        ideia: a.ideia === undefined ? undefined : texto(a.ideia, "ideia", CAMPOS_TEXTO_CRON.ideia, true),
        formato: texto(a.formato, "formato", CAMPOS_TEXTO_CRON.formato),
        status: opcao(a.status, "status", CRON_STATUS),
        observacoes: texto(a.observacoes, "observacoes", CAMPOS_TEXTO_CRON.observacoes),
        link_roteiro: linkRoteiro(a.link_roteiro),
        data_postagem: data(a.data_postagem, "data_postagem"),
        anotacao_metricas: texto(a.anotacao_metricas, "anotacao_metricas", CAMPOS_TEXTO_CRON.anotacao_metricas),
      };
      for (const c of CRON_METRICAS) campos[c] = numeroMetrica(a[c], c);
      // Métrica gravada por aqui conta como digitada (a busca do Instagram não escreve por cima)
      const mexidas = CRON_METRICAS.filter((c) => campos[c] !== undefined);
      if (mexidas.length) {
        const { data: atual, error } = await db.from("assistente_cronograma").select("metricas_origem").eq("id", id).maybeSingle();
        falha(error);
        if (!atual) throw new ErroUso("Nenhum item com esse id.");
        const origem: Record<string, string> = { ...(atual.metricas_origem ?? {}) };
        for (const c of mexidas) { if (campos[c] === null) delete origem[c]; else origem[c] = "manual"; }
        campos.metricas_origem = origem;
      }
      return { atualizada: itemCronParaSaida(await atualizar("assistente_cronograma", id, campos)) };
    },
  },
);

// ---------- Atualização do portfólio (tabela portfolio_cronograma) ----------
// Planejador dos vídeos do portfólio de UGC (aba Portfólio > "Atualização do portfólio").
// Mesmas regras do painel (js/cronograma-portfolio.js) e do banco (portfolio_cronograma.sql).
const PORT_LISTAS = ["Grade", "No portfólio"];
const PORT_STATUS = ["Ideia", "Produto pendente", "Roteiro pronto", "A gravar", "Gravado (falta editar)", "Editado", "No portfólio", "Descartado"];
const PORT_DATAS = ["Carnaval", "Dia do Consumidor", "Páscoa", "Dia das Mães", "Festa Junina", "Dia dos Namorados", "Dia dos Pais", "Dia do Cliente", "Halloween", "Black Friday", "Natal", "Réveillon"];
const PORT_FORMATOS = ["Falado pra câmera", "Narração por cima dos takes", "Unboxing", "Tutorial/Passo a passo", "Review/Depoimento", "Antes e depois", "Novelinha/Esquete", "ASMR", "Outro"];
const PORT_TEM_PRODUTO = ["Sim", "Preciso comprar", "Preciso pedir pra marca"];
const PORT_NICHOS_PADRAO = ["Pet", "Fitness", "Casa e Decoração", "Beleza e Autocuidado", "Tech", "Moda", "Alimentos e Bebidas", "Serviços", "Outro"];
const PORT_EXPLICA =
  "Atualização do portfólio: planejador dos vídeos que a Edi vai gravar pra reestruturar o portfólio de UGC (NÃO são vídeos de marcas contratadas; " +
  "esses ficam na aba Roteiros). Duas listas: Grade (ideias em andamento, na ORDEM MANUAL que a Edi arrasta no painel; ideia nova entra no fim) " +
  "e No portfólio (vídeos que já entraram, mais recente primeiro, com data_portfolio). Campos: titulo (obrigatório), nicho (lista editável pela Edi: " +
  "use listar_atualizacao_portfolio pra ver os nichos válidos), produto, marca (opcional), data_comemorativa (" + PORT_DATAS.join(", ") + "), " +
  "formato (" + PORT_FORMATOS.join(", ") + "), tem_produto (" + PORT_TEM_PRODUTO.join(", ") + "), status (" + PORT_STATUS.join(", ") + "), " +
  "data_prevista (AAAA-MM-DD, quando quer o vídeo pronto), link_roteiro e link_video (opcionais, sempre https://), observacoes (texto longo, salvo INTEIRO) " +
  "e roteiro (o roteiro ESCRITO, em blocos: {titulo, texto_tela_inicial, blocos:[{titulo, cena, fala, tela}], legenda}; " +
  "é o mesmo formato do botão Colar roteiro: cada bloco tem fala obrigatória e cena/tela opcionais). " +
  "Regras automáticas: status No portfólio move pra lista No portfólio (data de hoje); sair desse status volta pro fim da Grade. " +
  "A ordem NUNCA muda fora isso. Não existe apagar: pra tirar uma ideia, status Descartado. Aviso devolvido: atrasada (data prevista passou e não entrou no portfólio). " +
  "NADA disso publica no portfólio público do site: No portfólio é só controle da Edi.";

async function nichosPortfolio(): Promise<string[]> {
  const { data: d } = await db.from("assistente_config").select("valor").eq("chave", "portfolio_cron_nichos").maybeSingle();
  return Array.isArray(d?.valor) && d!.valor.length ? d!.valor.map(String) : PORT_NICHOS_PADRAO;
}
function linkHttps(v: unknown, campo: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string") throw new ErroUso(`"${campo}" precisa ser texto.`);
  const u = v.trim();
  let ok = /^https:\/\//i.test(u) && u.length <= 2000;
  if (ok) { try { new URL(u); } catch { ok = false; } }
  if (!ok) throw new ErroUso(`"${campo}" precisa ser um endereço completo que começa com https://`);
  return u;
}
// Roteiro escrito em blocos (mesmo formato do "Colar roteiro" do painel)
function roteiroBlocos(v: unknown): Record<string, unknown> | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) throw new ErroUso(`"roteiro" precisa ser um objeto {titulo, texto_tela_inicial, blocos, legenda}.`);
  const r = v as any;
  const t = (x: unknown, campo: string, max: number) => {
    if (x === undefined || x === null) return "";
    if (typeof x !== "string") throw new ErroUso(`"${campo}" do roteiro precisa ser texto.`);
    if (x.length > max) throw new ErroUso(`"${campo}" do roteiro passou de ${max} caracteres.`);
    return x;
  };
  if (!Array.isArray(r.blocos) || !r.blocos.length) throw new ErroUso(`"roteiro.blocos" precisa ter pelo menos 1 bloco.`);
  if (r.blocos.length > 60) throw new ErroUso(`"roteiro.blocos" passou de 60 blocos.`);
  const blocos = r.blocos.map((b: any, i: number) => {
    if (!b || typeof b !== "object") throw new ErroUso(`O bloco ${i + 1} do roteiro precisa ser um objeto {titulo, cena, fala, tela}.`);
    return { titulo: t(b.titulo, `blocos[${i}].titulo`, 300), cena: t(b.cena, `blocos[${i}].cena`, 5000), fala: t(b.fala, `blocos[${i}].fala`, 10000), tela: t(b.tela, `blocos[${i}].tela`, 3000) };
  });
  return { titulo: t(r.titulo, "titulo", 500), texto_tela_inicial: t(r.texto_tela_inicial, "texto_tela_inicial", 3000), blocos, legenda: t(r.legenda, "legenda", 10000) };
}
function itemPortParaSaida(it: any, ordem?: number) {
  const { posicao: _p, ...resto } = it;
  const atrasada = it.lista === "Grade" && !!it.data_prevista && it.data_prevista < hojeSP() && it.status !== "Descartado";
  return { ...(ordem ? { ordem } : {}), ...resto, atrasada };
}
async function camposPort(a: any, criar: boolean) {
  const nichos = a.nicho ? await nichosPortfolio() : [];
  return {
    titulo: criar || a.titulo !== undefined ? texto(a.titulo, "titulo", 500, true) : undefined,
    nicho: a.nicho === null || a.nicho === "" ? null : opcao(a.nicho, "nicho", nichos),
    produto: texto(a.produto, "produto", 500),
    marca: texto(a.marca, "marca", 300),
    data_comemorativa: a.data_comemorativa === null || a.data_comemorativa === "" ? null : opcao(a.data_comemorativa, "data_comemorativa", PORT_DATAS),
    formato: a.formato === null || a.formato === "" ? null : opcao(a.formato, "formato", PORT_FORMATOS),
    tem_produto: a.tem_produto === null || a.tem_produto === "" ? null : opcao(a.tem_produto, "tem_produto", PORT_TEM_PRODUTO),
    status: opcao(a.status, "status", PORT_STATUS),
    data_prevista: data(a.data_prevista, "data_prevista"),
    link_roteiro: linkHttps(a.link_roteiro, "link_roteiro"),
    link_video: linkHttps(a.link_video, "link_video"),
    observacoes: texto(a.observacoes, "observacoes", 500000),
    roteiro: roteiroBlocos(a.roteiro),
  };
}
const propRoteiro = {
  type: "object", additionalProperties: false,
  description: "Roteiro escrito em blocos (substitui o anterior inteiro). Mesmo formato do Colar roteiro do painel.",
  required: ["blocos"],
  properties: {
    titulo: S("Título do roteiro"),
    texto_tela_inicial: S("Texto na tela do começo (opcional)"),
    blocos: { type: "array", minItems: 1, maxItems: 60, items: { type: "object", additionalProperties: false, required: ["fala"], properties: {
      titulo: S("Nome do bloco (ex.: Gancho, Problema, Solução, CTA)"),
      cena: S("O que aparece / como gravar (opcional)"),
      fala: S("O que ela fala"),
      tela: S("Texto na tela desse bloco (opcional)"),
    } } },
    legenda: S("Legenda do post (opcional)"),
  },
};
const propsPortCampos = {
  nicho: S("Nicho (um dos nichos da lista da Edi; veja em listar_atualizacao_portfolio)"),
  produto: S("Produto mostrado no vídeo (ex.: depiladora recarregável)"),
  marca: S("Marca (opcional; vídeo de produto genérico ou de marca que ainda não contratou)"),
  data_comemorativa: S("Data comemorativa (opcional)", { enum: PORT_DATAS }),
  formato: S("Formato", { enum: PORT_FORMATOS }),
  tem_produto: S("Tenho o produto?", { enum: PORT_TEM_PRODUTO }),
  status: S("Status", { enum: PORT_STATUS }),
  data_prevista: S("Data prevista AAAA-MM-DD (quando quer o vídeo pronto), ou vazio pra remover"),
  link_roteiro: S("Link do documento do roteiro (https://...), ou vazio pra remover"),
  link_video: S("Link do vídeo final (https://..., ex.: Drive), ou vazio pra remover"),
  observacoes: S("Observações completas (substitui o texto anterior)"),
  roteiro: propRoteiro,
};

FERRAMENTAS.push(
  {
    def: {
      name: "listar_atualizacao_portfolio", title: "Listar Atualização do portfólio", annotations: ANOT_LEITURA,
      description: "Lista as ideias da Atualização do portfólio. Por padrão traz a Grade, sem Descartado, na ordem manual do painel (campo ordem: 1 = topo). " +
        "Com lista No portfólio, traz do mais recente pro mais antigo. Também devolve os nichos válidos e quantos vídeos de cada nicho já estão No portfólio. " + PORT_EXPLICA,
      inputSchema: { type: "object", additionalProperties: false, properties: {
        lista: S("Grade (padrão) ou No portfólio", { enum: PORT_LISTAS }),
        status: S("Filtrar por status (inclusive Descartado)", { enum: PORT_STATUS }),
        nicho: S("Filtrar por nicho"),
        data_comemorativa: S("Filtrar por data comemorativa", { enum: PORT_DATAS }),
      } },
    },
    executar: async (a) => {
      const lista = opcao(a.lista, "lista", PORT_LISTAS) ?? "Grade";
      let q = db.from("portfolio_cronograma").select("*").eq("lista", lista);
      const st = opcao(a.status, "status", PORT_STATUS);
      q = st ? q.eq("status", st) : q.neq("status", "Descartado");
      if (a.nicho !== undefined) q = q.eq("nicho", texto(a.nicho, "nicho", 100, true)!);
      const dc = opcao(a.data_comemorativa, "data_comemorativa", PORT_DATAS); if (dc) q = q.eq("data_comemorativa", dc);
      q = lista === "Grade" ? q.order("posicao", { ascending: true })
        : q.order("data_portfolio", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
      const { data: linhas, error } = await q.limit(1000);
      falha(error);
      const nichos = await nichosPortfolio();
      const { data: noPort, error: e2 } = await db.from("portfolio_cronograma").select("nicho").eq("lista", "No portfólio");
      falha(e2);
      const por_nicho: Record<string, number> = Object.fromEntries(nichos.map((n) => [n, 0]));
      for (const x of noPort ?? []) { const k = x.nicho || "Sem nicho"; por_nicho[k] = (por_nicho[k] ?? 0) + 1; }
      return { lista, total: linhas!.length, nichos_validos: nichos, no_portfolio_por_nicho: por_nicho,
        itens: linhas!.map((it, i) => itemPortParaSaida(it, lista === "Grade" ? i + 1 : undefined)) };
    },
  },
  {
    def: {
      name: "adicionar_ideia_portfolio", title: "Adicionar ideia na Atualização do portfólio", annotations: ANOT_CRIAR,
      description: "Cria uma ideia de vídeo pro portfólio (entra no fim da Grade). Pode já vir com o roteiro escrito em blocos (campo roteiro). " +
        "Status padrão: Ideia. " + PORT_EXPLICA,
      inputSchema: { type: "object", additionalProperties: false, required: ["titulo"], properties: {
        titulo: S("Título da ideia"),
        ...propsPortCampos,
      } },
    },
    executar: async (a) => {
      const linha = semIndefinidos(await camposPort(a, true));
      const { data: d, error } = await db.from("portfolio_cronograma").insert(linha).select().single();
      falha(error);
      return { criada: itemPortParaSaida(d) };
    },
  },
  {
    def: {
      name: "atualizar_ideia_portfolio", title: "Atualizar ideia da Atualização do portfólio", annotations: ANOT_EDITAR,
      description: "Muda qualquer campo de uma ideia do portfólio, inclusive salvar/substituir o roteiro escrito em blocos (campo roteiro). " +
        "NUNCA muda a ordem — a única exceção é o status entrar/sair de No portfólio. Envie só os campos que quer mudar; texto vazio/null limpa o campo. " + PORT_EXPLICA,
      inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: {
        id: S("id da ideia"),
        titulo: S("Novo título"),
        ...propsPortCampos,
      } },
    },
    executar: async (a) => {
      const id = idObrigatorio(a.id);
      return { atualizada: itemPortParaSaida(await atualizar("portfolio_cronograma", id, await camposPort(a, false))) };
    },
  },
);

async function chamarFerramenta(params: any) {
  const f = FERRAMENTAS.find((x) => x.def.name === params?.name);
  if (!f) return null;
  try {
    const resultado = await f.executar(params?.arguments ?? {});
    return { content: [{ type: "text", text: JSON.stringify(resultado, null, 2) }], isError: false };
  } catch (e) {
    const msg = e instanceof ErroUso ? e.message : "Não deu pra concluir agora. Tente de novo.";
    return { content: [{ type: "text", text: msg }], isError: true };
  }
}

// =========================================================================
// SERVIDOR MCP (JSON-RPC)
// =========================================================================
const rpcErro = (id: unknown, code: number, message: string, data?: unknown) =>
  ({ jsonrpc: "2.0", id: id ?? null, error: data === undefined ? { code, message } : { code, message, data } });

function decodificarCabecalho(v: string | null) {
  if (v === null) return null;
  const m = v.match(/^=\?base64\?(.*)\?=$/);
  if (!m) return v;
  try { return new TextDecoder().decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0))); } catch { return "\u0000"; }
}

async function mcp(req: Request) {
  if (req.method === "GET" || req.method === "DELETE") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  const origem = req.headers.get("Origin");
  if (origem && !ORIGENS_MCP.includes(origem)) return json(rpcErro(null, -32600, "Origin não permitida"), 403);

  if (!(await tokenValido(req))) {
    return json({ error: "invalid_token", error_description: "Autorização necessária." }, 401, {
      "WWW-Authenticate": `Bearer realm="assistente", resource_metadata="${BASE}/.well-known/oauth-protected-resource", scope="assistente"`,
    });
  }

  let msg: any;
  try { msg = await req.json(); } catch { return json(rpcErro(null, -32700, "JSON inválido"), 400); }
  if (Array.isArray(msg) || !msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return json(rpcErro(msg?.id, -32600, "Pedido inválido"), 400);
  }

  // Notificação (sem id): só confirma
  if (msg.id === undefined) return new Response(null, { status: 202 });

  const id = msg.id;
  const params = msg.params ?? {};
  const versaoMeta = params?._meta?.["io.modelcontextprotocol/protocolVersion"];

  // ---------- Era antiga: aperto de mão "initialize" ----------
  if (msg.method === "initialize") {
    const pedida = params?.protocolVersion;
    const versao = VERSOES_LEGADAS.includes(pedida) ? pedida : VERSOES_LEGADAS[0];
    return json({ jsonrpc: "2.0", id, result: {
      protocolVersion: versao,
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: INSTRUCOES,
    } });
  }

  // ---------- Era nova: versão e cabeçalhos em todo pedido ----------
  const moderno = typeof versaoMeta === "string";
  if (moderno) {
    if (versaoMeta !== VERSAO_MODERNA) {
      return json(rpcErro(id, -32022, "Unsupported protocol version", { supported: [VERSAO_MODERNA, ...VERSOES_LEGADAS], requested: versaoMeta }), 400);
    }
    const hVersao = req.headers.get("MCP-Protocol-Version");
    const hMetodo = req.headers.get("Mcp-Method");
    if (hVersao !== versaoMeta) return json(rpcErro(id, -32020, "Header mismatch: MCP-Protocol-Version"), 400);
    if (hMetodo !== msg.method) return json(rpcErro(id, -32020, "Header mismatch: Mcp-Method"), 400);
    if (msg.method === "tools/call" && decodificarCabecalho(req.headers.get("Mcp-Name")) !== params?.name) {
      return json(rpcErro(id, -32020, "Header mismatch: Mcp-Name"), 400);
    }
  }
  const completar = (r: Record<string, unknown>) => moderno ? { resultType: "complete", ...r } : r;

  switch (msg.method) {
    case "server/discover":
      return json({ jsonrpc: "2.0", id, result: {
        resultType: "complete",
        supportedVersions: [VERSAO_MODERNA, ...VERSOES_LEGADAS],
        capabilities: { tools: {} },
        _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
        instructions: INSTRUCOES,
      } });
    case "ping":
      return json({ jsonrpc: "2.0", id, result: completar({}) });
    case "tools/list":
      return json({ jsonrpc: "2.0", id, result: completar({ tools: FERRAMENTAS.map((f) => f.def) }) });
    case "tools/call": {
      const r = await chamarFerramenta(params);
      if (!r) return json(rpcErro(id, -32602, `Ação desconhecida: ${params?.name}`));
      return json({ jsonrpc: "2.0", id, result: completar(r) });
    }
    default:
      return json(rpcErro(id, -32601, "Method not found"), moderno ? 404 : 200);
  }
}

// =========================================================================
// ROTEAMENTO
// =========================================================================
Deno.serve(async (req) => {
  const url = new URL(req.url);
  // O caminho chega como "/assistente-mcp/..." — fica só o que vem depois
  const caminho = url.pathname.replace(/^.*?\/assistente-mcp/, "").replace(/\/+$/, "") || "/";
  const cors = corsPagina(req);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  try {
    if (req.method === "GET") {
      if (caminho.startsWith("/.well-known/oauth-protected-resource")) return json(metadadosRecurso());
      if (caminho === "/.well-known/oauth-authorization-server" || caminho === "/.well-known/openid-configuration") return json(metadadosPorteiro());
      if (caminho === "/jwks") return json({ keys: [] });
    }
    if (caminho === "/mcp" || caminho === "/") return await mcp(req);
    if (req.method === "POST") {
      if (caminho === "/register") return await registrar(req);
      if (caminho === "/token") return await token(req);
      if (caminho === "/validar") return await validar(req, cors);
      if (caminho === "/aprovar") return await aprovar(req, cors);
      if (caminho === "/negar") return await negar(req, cors);
      if (caminho === "/revogar-tudo") return await revogarTudo(req, cors);
    }
    return json({ error: "not_found" }, 404);
  } catch (e) {
    console.error("erro geral:", (e as Error)?.message ?? e);
    return json({ error: "server_error" }, 500, cors);
  }
});
