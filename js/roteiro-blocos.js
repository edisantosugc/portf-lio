/* =========================================================================
   js/roteiro-blocos.js — Roteiros de MARCA em blocos (aba Roteiros do painel)

   Carregado ANTES do script principal do painel.html (script comum): as
   funções daqui ficam globais e o painel chama rbAoAbrirNovo, rbAoEditar,
   rbCamposParaSalvar etc. As variáveis do painel (roteirosCache, ugcCache,
   roteirosRespostasCache...) só são lidas DENTRO das funções.
   Nomes novos começam com "rb"/"RB_" pra nunca bater com nomes do painel.

   Um roteiro, 3 formas de ver:
   - Edição (aqui): título, texto na tela inicial, blocos (título, cena, fala,
     tela), legenda e "mostrar legenda pra marca". Botão "Colar roteiro".
   - Link da marca (roteiro.html): aprova, pede ajuste, comenta cada bloco.
   - Link de gravação (gravar.html): só depois da aprovação; mostra sempre a
     última versão APROVADA (aprovado_snapshot) + aviso vermelho se mudou.

   Versões: editar depois de "Ajustes pedidos" (ou depois de aprovado, com
   confirmação) vira Versão 2, 3... e volta pra "Enviado pra aprovação". As
   observações por bloco ficam guardadas com o número da versão (histórico).
   Roteiros antigos (texto corrido / Word) continuam no editor antigo, com o
   botão "Converter para blocos".
   ========================================================================= */

let roteirosObservacoesCache = []; // painel_roteiros_observacoes_bloco
const rbEstado = { modo: "blocos", blocos: [], item: null, colado: null, verHistorico: false, ganchosEscolhe: null, refs: [] };
// Tipo de take de cada bloco (aparece pra marca e no roteiro)
const RB_TAKES = { camera: "Fala direto pra câmera", narracao: "Narração por cima dos takes", solto: "Take solto" };
// O tipo de take não conta como "mudou o texto": preencher só ele não apaga a escolha de gancho
// da marca nem pede nova aprovação.
function rbSemTake(blocos){ return (blocos || []).map(b => ({ titulo: b.titulo || "", cena: b.cena || "", fala: b.fala || "", tela: b.tela || "" })); }
// Preço sugerido do gancho adicional (teste A/B). Em 01/01/2027 passa pra 69.
const RB_VALOR_AB_PADRAO = "49";
const RB_TRAD_CAMPOS =["briefing_obs", "palavras_pode", "palavras_nao_pode"];

/* ---------------------------- utilitários ---------------------------- */
const rbEsc = (t) => escaparHtmlMarcas(t);
// Na prévia (localhost) os links apontam pra própria prévia; no ar, pro site.
function rbBase(){ return /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? `${location.origin}/` : "https://edilainesantos.com/"; }
function rbLinkMarca(r){ return r && r.link_token ? `${rbBase()}roteiro.html?t=${r.link_token}` : ""; }
function rbLinkGravacao(r){ return r && r.gravacao_token && r.aprovado_snapshot ? `${rbBase()}gravar.html?t=${r.gravacao_token}` : ""; }
function rbDdmm(ts){ if (!ts) return ""; const d = new Date(ts); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`; }
function rbEhBlocos(item){ return !item || Array.isArray(item.blocos) || !(item.roteiro_html || (Array.isArray(item.cenas) && item.cenas.length)); }
function rbObs(roteiroId, versao){ return roteirosObservacoesCache.filter(o => o.roteiro_id === roteiroId && (versao == null || o.versao === versao)); }

// Tema do roteiro pra listas: o título sem repetir a marca do começo
// ("Kora Natural · Vídeo 2 · O Théo na casa nova" → "Vídeo 2 · O Théo na casa nova").
function rbTemaRoteiro(r, nomeMarca){
  const titulo = String((r && r.titulo) || "").trim();
  if (!titulo) return "";
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const nomes = [nomeMarca, r.marca].filter(Boolean);
  for (const nome of nomes){
    const m = titulo.match(/^(.+?)\s*[·|\-–—:]\s*(.+)$/);
    if (m && norm(m[1]) === norm(nome)) return m[2].trim();
  }
  return titulo;
}

// Marca escolhe o gancho: blocos com "Gancho" no nome
// Nome do bloco como aparece pra marca (mesma regra do resumo do aviso — roteiro_nome_bloco
// em roteiros_etapa1_aprovacao.sql): ganchos (2+) = "Gancho 1, 2..."; nome repetido = nome + número
// da vez ("Cena 1", "Cena 2"); sem nome = "Bloco N".
function rbNomeBloco(blocos, i){
  const lista = Array.isArray(blocos) ? blocos : [];
  const titulo = ((lista[i] && lista[i].titulo) || "").trim();
  if (!titulo) return `Bloco ${i + 1}`;
  const iguais = /gancho/i.test(titulo)
    ? lista.map((b, k) => k).filter(k => /gancho/i.test((lista[k] && lista[k].titulo) || ""))
    : lista.map((b, k) => k).filter(k => ((lista[k] && lista[k].titulo) || "").trim().toLowerCase() === titulo.toLowerCase());
  if (iguais.length < 2) return titulo;
  const ordem = iguais.filter(k => k <= i).length;
  return /gancho/i.test(titulo) ? `Gancho ${ordem}` : `${titulo} ${ordem}`;
}
function rbEhGancho(b){ return /gancho/i.test((b && b.titulo) || ""); }
function rbQtdGanchos(blocos){ return (blocos || []).filter(rbEhGancho).length; }
// Pra listas/janela: "Gancho escolhido: opção 2" (só depois que a marca escolheu)
function rbGanchoEscolhidoHtml(r){
  if (!r || !r.ganchos_marca_escolhe || !Number.isInteger(r.gancho_escolhido) || !Array.isArray(r.blocos)) return "";
  const b = r.blocos[r.gancho_escolhido];
  if (!b) return "";
  const m = String(b.titulo || "").match(/\(([^)]+)\)/);
  return `<span class="rb-tag-gancho">Gancho escolhido: ${rbEsc(m ? m[1] : b.titulo)}</span>`;
}
// Antes de salvar: roteiro com 2+ ganchos e ainda sem resposta → pergunta (Promise: true = seguir)
function rbPerguntarGanchos(){
  if (rbEstado.modo !== "blocos") return Promise.resolve(true);
  const qtd = rbQtdGanchos(rbEstado.blocos);
  if (qtd < 2 || rbEstado.ganchosEscolhe !== null) return Promise.resolve(true);
  return new Promise(resolve => {
    const fundo = document.createElement("div");
    fundo.className = "rb-pergunta-fundo";
    fundo.innerHTML = `
      <div class="rb-pergunta" role="dialog" aria-modal="true">
        <h3>Esse roteiro tem ${qtd} ganchos</h3>
        <p>Vão ser usados todos os ganchos, ou a marca vai escolher um?</p>
        <button type="button" class="rb-op" data-op="todos"><strong>Usar todos os ganchos</strong><span>O link da marca fica como hoje.</span></button>
        <button type="button" class="rb-op" data-op="escolhe"><strong>A marca escolhe um</strong><span>Cada gancho ganha o botão "Aprovo esse gancho".</span></button>
        <button type="button" class="trab-link" data-op="voltar">Voltar pro roteiro</button>
      </div>`;
    document.body.appendChild(fundo);
    fundo.addEventListener("click", (e) => {
      const b = e.target.closest("[data-op]");
      if (!b) return;
      fundo.remove();
      if (b.dataset.op === "voltar") return resolve(false);
      rbEstado.ganchosEscolhe = b.dataset.op === "escolhe";
      rbRenderGanchos();
      resolve(true);
    });
  });
}
// Escolha no editor (pra trocar depois): só aparece com 2+ ganchos
function rbRenderGanchos(){
  const area = document.getElementById("rbGanchosEscolha");
  if (!area) return;
  const qtd = rbQtdGanchos(rbEstado.blocos);
  if (qtd < 2){ area.innerHTML = ""; return; }
  const v = rbEstado.ganchosEscolhe;
  area.innerHTML = `<label>Ganchos <span class="rb-opcional">(${qtd} opções)</span></label>
    <div class="rb-ganchos-chips">
      <button type="button" class="trab-chip${v === false ? " ativo" : ""}" data-rb-ganchos="todos">Usar todos os ganchos</button>
      <button type="button" class="trab-chip${v === true ? " ativo" : ""}" data-rb-ganchos="escolhe">A marca escolhe um</button>
    </div>
    ${rbEstado.item ? rbGanchoEscolhidoHtml(rbEstado.item) : ""}`;
}

async function rbCarregarObservacoes(){
  try { roteirosObservacoesCache = await buscarTudo("painel_roteiros_observacoes_bloco"); }
  catch (e) { console.error("Observações por bloco ainda não disponíveis:", e); roteirosObservacoesCache = []; }
}

/* ---------------------------- "Colar roteiro" ----------------------------
   Entende 3 jeitos de colar, sem ela precisar preencher bloco por bloco:
   1) Copiado direto da página do roteiro dela (selecionar tudo + copiar): o navegador
      manda junto a formatação (fala, nota em itálico, texto na tela) e a gente lê dela.
   2) O mesmo, mas só o texto puro: separa pelos números (1, 2, 3...) — ver
      separarTextoCopiadoDaPagina.
   3) O formato com rótulos: TÍTULO / TEXTO NA TELA / ## / CENA / FALA / TELA / LEGENDA. */
function separarRoteiroQualquer(texto){
  const t = String(texto || "");
  const temRotulos = /^\s*##/m.test(t) || /^\s*(FALA|CENA|T[IÍ]TULO)\s*:/im.test(t);
  return temRotulos ? separarRoteiroColado(t) : separarTextoCopiadoDaPagina(t);
}

// Linha que é nota de gravação (vai pra Cena), e não fala
const RB_PALAVRAS_CENA = /\b(cena|close|c[aâ]mera|corte|take|plano|enquadr|narra[cç][aã]o por cima|falando pra|olhando pra|andando|b-?roll|movimento|v[ií]deo entre|segundos?|preto e branco|zoom|transi[cç][aã]o|grava[cç][aã]o|ao fundo|em off|voz em off|m[uú]sica|[aá]udio em alta|luz natural|cen[aá]rio)\b/i;
const RB_IGNORAR = /^(fala solta, sem decorar|roteiro|pronta pra copiar|copiar legenda|copiada|selecione e copie|legenda do post)$/i;
const RB_RODAPE = /^roteiro de\s+edilaine|^edilaine santos\s*[·|-]|ugc creator\s*$/i;
const RB_ROTULO_TELA = /^(in[ií]cio|come[cç]o|abertura|meio|final|fim|encerramento)$/i;

// Texto copiado da página do roteiro (sem formatação):
// título → "fala solta, sem decorar" → "Texto na tela" → "Início" → frase → "Roteiro" →
// número → título do bloco → nota de cena → fala(s) → ... → "Legenda" → "Pronta pra copiar" → legenda → "Copiar legenda" → rodapé
function separarTextoCopiadoDaPagina(texto){
  const r = { titulo: "", texto_tela_inicial: "", blocos: [], legenda: "", avisos: [] };
  const linhas = String(texto || "").replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean);
  const achar = (re, de = 0) => { for (let i = de; i < linhas.length; i++) if (re.test(linhas[i])) return i; return -1; };
  const iTela = achar(/^texto na tela$/i);
  const iRoteiro = achar(/^roteiro$/i);
  let iLegenda = -1;
  for (let i = linhas.length - 1; i >= 0; i--) if (/^legenda$/i.test(linhas[i])) { iLegenda = i; break; }
  const fimTopo = [iTela, iRoteiro].filter(i => i >= 0).sort((a, b) => a - b)[0];

  // Título: o 1º texto do topo (pula a linha de cima tipo "UGC · Marca · Vídeo #1")
  const topo = linhas.slice(0, fimTopo >= 0 ? fimTopo : Math.min(linhas.length, 3)).filter(l => !RB_IGNORAR.test(l));
  const semEyebrow = topo.filter(l => !/[·|]/.test(l));
  r.titulo = (semEyebrow[0] || topo[0] || "").trim();

  // Texto na tela: "Início" vai pro texto na tela inicial; "Final"/"Fim" vai pra tela do último bloco
  let telaFinal = "";
  if (iTela >= 0){
    const fimTela = iRoteiro > iTela ? iRoteiro : (iLegenda > iTela ? iLegenda : linhas.length);
    let rotulo = "";
    const iniciais = [];
    linhas.slice(iTela + 1, fimTela).forEach(l => {
      if (RB_ROTULO_TELA.test(l)){ rotulo = l.toLowerCase(); return; }
      if (RB_IGNORAR.test(l)) return;
      if (/^(final|fim|encerramento)$/.test(rotulo)) telaFinal = telaFinal ? telaFinal + "\n" + l : l;
      else iniciais.push(l);
    });
    r.texto_tela_inicial = iniciais.join("\n");
  }

  // Blocos: número sozinho na linha começa um bloco; a linha seguinte é o título do bloco
  if (iRoteiro >= 0){
    const fim = iLegenda > iRoteiro ? iLegenda : linhas.length;
    let bloco = null, esperandoTitulo = false;
    linhas.slice(iRoteiro + 1, fim).forEach(l => {
      if (RB_RODAPE.test(l) || RB_IGNORAR.test(l)) return;
      if (/^\d{1,2}[.)]?$/.test(l)){ bloco = { titulo: "", cena: "", fala: "", tela: "" }; r.blocos.push(bloco); esperandoTitulo = true; return; }
      if (!bloco) return;
      if (esperandoTitulo){ bloco.titulo = l; esperandoTitulo = false; return; }
      const juntar = (campo, valor) => { bloco[campo] = bloco[campo] ? bloco[campo] + "\n" + valor : valor; };
      const tela = l.match(/^(tela|texto na tela)\s*:\s*(.*)$/i);
      if (tela) return juntar("tela", tela[2]);
      const cena = l.match(/^(cena|nota)\s*:\s*(.*)$/i);
      if (cena) return juntar("cena", cena[2]);
      if (RB_PALAVRAS_CENA.test(l)) return juntar("cena", l);
      juntar("fala", l);
    });
  }
  if (telaFinal && r.blocos.length){
    const ultimo = r.blocos[r.blocos.length - 1];
    ultimo.tela = ultimo.tela ? ultimo.tela + "\n" + telaFinal : telaFinal;
  }
  // Bloco nunca fica sem fala: se tudo caiu em Cena (ex.: roteiro de trend, que descreve a
  // ação), a 1ª linha volta pra Fala e o resto continua como nota de cena.
  r.blocos.forEach(b => {
    if (!b.fala && b.cena){
      const partes = b.cena.split("\n");
      b.fala = partes.shift();
      b.cena = partes.join("\n");
    }
  });

  // Legenda: tudo depois de "Legenda", menos os textos fixos e o rodapé
  if (iLegenda >= 0){
    const partes = [];
    for (const l of linhas.slice(iLegenda + 1)){
      if (RB_RODAPE.test(l) || /^copiar legenda$|^copiada$/i.test(l)) break;
      if (RB_IGNORAR.test(l)) continue;
      partes.push(l);
    }
    r.legenda = partes.join("\n");
  }

  if (!r.blocos.length){
    r.avisos.push("Não consegui separar em blocos. Confira se o texto tem os números dos blocos (1, 2, 3...) logo depois de \"Roteiro\", ou use o formato com ## (veja o exemplo na caixa).");
  } else {
    r.blocos.forEach((b, i) => {
      if (!b.titulo) b.titulo = `Bloco ${i + 1}`;
      if (!b.fala) r.avisos.push(`O bloco ${i + 1} (${b.titulo}) ficou sem FALA — confira se a fala não foi parar na Cena.`);
    });
  }
  return r;
}

// Colado com formatação (copiado da página do roteiro): lê as partes pela própria página
// (h1, .tela, .num, h3, .nota, .fala, legenda). Devolve null se não for uma página de roteiro.
function separarHtmlDaPagina(html){
  const doc = new DOMParser().parseFromString(html, "text/html");
  const itens = Array.from(doc.querySelectorAll("li")).filter(li => li.querySelector("h3"));
  if (!itens.length) return null;
  const txt = (el) => (el ? el.textContent : "").replace(/\s+\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  const italico = (el) => /italic/i.test(el.getAttribute("style") || "") || el.classList.contains("nota") || el.tagName === "EM" || el.tagName === "I";
  const ehTela = (el) => el.classList.contains("tela") || /border-left/i.test(el.getAttribute("style") || "");
  const r = { titulo: txt(doc.querySelector("h1")), texto_tela_inicial: "", blocos: [], legenda: "", avisos: [] };

  // Texto na tela do topo (antes da lista): rótulo "Início"/"Final" + frase
  const lista = itens[0].closest("ol, ul");
  let telaFinal = "", rotulo = "";
  Array.from(doc.body.querySelectorAll("p, div")).forEach(el => {
    if (lista && (lista.contains(el) || (lista.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING))) return;
    if (el.children.length) return;
    const t = txt(el);
    if (!t) return;
    if (RB_ROTULO_TELA.test(t)){ rotulo = t.toLowerCase(); return; }
    if (!ehTela(el)) return;
    if (/^(final|fim|encerramento)$/.test(rotulo)) telaFinal = telaFinal ? telaFinal + "\n" + t : t;
    else r.texto_tela_inicial = r.texto_tela_inicial ? r.texto_tela_inicial + "\n" + t : t;
  });

  itens.forEach((li, i) => {
    const b = { titulo: txt(li.querySelector("h3")) || `Bloco ${i + 1}`, cena: "", fala: "", tela: "" };
    li.querySelectorAll("p").forEach(p => {
      const t = txt(p);
      if (!t) return;
      const campo = ehTela(p) ? "tela" : italico(p) ? "cena" : "fala";
      b[campo] = b[campo] ? b[campo] + "\n" + t : t;
    });
    r.blocos.push(b);
  });
  if (telaFinal && r.blocos.length){ const u = r.blocos[r.blocos.length - 1]; u.tela = u.tela ? u.tela + "\n" + telaFinal : telaFinal; }

  const leg = doc.querySelector("#legenda");
  if (leg) r.legenda = txt(leg);
  else {
    // sem id: o parágrafo grande depois de "Pronta pra copiar"
    const ps = Array.from(doc.querySelectorAll("p"));
    const iPronta = ps.findIndex(p => /^pronta pra copiar$/i.test(txt(p)));
    if (iPronta >= 0 && ps[iPronta + 1]) r.legenda = txt(ps[iPronta + 1]);
  }
  r.blocos.forEach((b, i) => { if (!b.fala) r.avisos.push(`O bloco ${i + 1} (${b.titulo}) ficou sem FALA — confira.`); });
  return r;
}

function separarRoteiroColado(texto){
  const sem = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const r = { titulo: "", texto_tela_inicial: "", blocos: [], legenda: "", avisos: [] };
  let alvo = null, bloco = null;
  const escrever = (linha) => {
    if (!alvo){ if (linha.trim()) r.avisos.push(`Linha sem rótulo ignorada: "${linha.trim().slice(0, 60)}"`); return; }
    alvo.obj[alvo.campo] = alvo.obj[alvo.campo] ? alvo.obj[alvo.campo] + "\n" + linha : linha;
  };
  String(texto || "").replace(/\r/g, "").split("\n").forEach(linha => {
    const m = linha.match(/^\s*##\s*(.*)$/);
    if (m){ bloco = { titulo: m[1].trim(), cena: "", fala: "", tela: "" }; r.blocos.push(bloco); alvo = null; return; }
    const k = linha.match(/^\s*([A-Za-zÀ-ú ]{3,20}):\s?(.*)$/);
    const chave = k ? sem(k[1]).trim() : "";
    const valor = k ? k[2] : "";
    const ir = (obj, campo) => { alvo = { obj, campo }; obj[campo] = valor || ""; };
    if (chave === "TITULO") return ir(r, "titulo");
    if (chave === "LEGENDA") return ir(r, "legenda");
    if (chave === "TEXTO NA TELA" || chave === "TELA") return bloco ? ir(bloco, "tela") : ir(r, "texto_tela_inicial");
    if (chave === "CENA" && bloco) return ir(bloco, "cena");
    if (chave === "FALA" && bloco) return ir(bloco, "fala");
    escrever(linha);
  });
  const limpar = (s) => String(s || "").replace(/^\n+|\n+$/g, "").replace(/\n{3,}/g, "\n\n");
  r.titulo = limpar(r.titulo); r.texto_tela_inicial = limpar(r.texto_tela_inicial); r.legenda = limpar(r.legenda);
  r.blocos.forEach(b => { b.cena = limpar(b.cena); b.fala = limpar(b.fala); b.tela = limpar(b.tela); });
  r.blocos.forEach((b, i) => { if (!b.fala) r.avisos.push(`O bloco ${i + 1} (${b.titulo || "sem nome"}) está sem FALA.`); });
  if (!r.blocos.length) r.avisos.push('Não achei nenhum bloco. Cada bloco começa com "## Nome do bloco".');
  return r;
}

function roteiroParaTexto(r){
  const l = [];
  if (r.titulo) l.push(`TÍTULO: ${r.titulo}`);
  if (r.texto_tela_inicial) l.push(`TEXTO NA TELA: ${r.texto_tela_inicial}`);
  (r.blocos || []).forEach(b => {
    l.push("", `## ${b.titulo || ""}`);
    if (b.cena) l.push(`CENA: ${b.cena}`);
    l.push(`FALA: ${b.fala || ""}`);
    if (b.tela) l.push(`TELA: ${b.tela}`);
  });
  if (r.legenda) l.push("", `LEGENDA: ${r.legenda}`);
  return l.join("\n");
}

// Roteiro antigo → texto no formato do "Colar roteiro" (pra ela ajustar)
function rbTextoDoRoteiroAntigo(item){
  const nomes = { hook: "Gancho", contexto: "Contexto", desenvolvimento: "Desenvolvimento", cta: "CTA" };
  const cenas = Array.isArray(item.cenas) ? item.cenas : [];
  let blocos;
  if (cenas.length){
    blocos = cenas.map((c, i) => ({ titulo: nomes[c.tag_etapa] || `Bloco ${i + 1}`, cena: c.descricao_cena || "", fala: c.narracao || "", tela: c.texto_tela || "" }));
  } else {
    const div = document.createElement("div");
    div.innerHTML = (item.roteiro_html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n\n");
    blocos = (div.textContent || "").split(/\n\s*\n/).map(s => s.trim()).filter(Boolean)
      .map((p, i) => ({ titulo: `Bloco ${i + 1}`, cena: "", fala: p, tela: "" }));
  }
  return roteiroParaTexto({ titulo: item.produto || "", texto_tela_inicial: "", blocos, legenda: "" });
}

// HTML simples gerado dos blocos (guardado em roteiro_html pra "Baixar roteiro (Word)" e afins continuarem funcionando)
function rbHtmlDosBlocos(d){
  const p = (t) => rbEsc(t).replace(/\n/g, "<br>");
  return [
    d.titulo ? `<h2>${p(d.titulo)}</h2>` : "",
    d.texto_tela_inicial ? `<p><strong>Texto na tela:</strong> ${p(d.texto_tela_inicial)}</p>` : "",
    ...(d.blocos || []).map((b, i) => `<h3>${i + 1}. ${p(b.titulo || "Bloco")}</h3>${b.cena ? `<p><em>${p(b.cena)}</em></p>` : ""}<p>${p(b.fala)}</p>${b.tela ? `<p><strong>Tela:</strong> ${p(b.tela)}</p>` : ""}`),
    d.legenda ? `<h3>Legenda</h3><p>${p(d.legenda)}</p>` : ""
  ].join("");
}

/* ---------------------------- abrir o formulário ---------------------------- */
function rbAoAbrirNovo(){
  rbEstado.item = null;
  rbMudarModo("blocos");
  document.getElementById("rbCampoTitulo").value = "";
  document.getElementById("rbCampoTelaInicial").value = "";
  document.getElementById("rbCampoLegenda").value = "";
  document.getElementById("rbCampoMostrarLegenda").checked = false;
  rbEstado.blocos = [{ titulo: "Gancho", cena: "", fala: "", tela: "" }];
  rbEstado.ganchosEscolhe = null;
  rbPreencherExtra(null);
  rbRenderBlocos();
  rbRenderInfo();
}

/* ---------- "Pra marca ver na página": briefing, palavras, referências, idioma, 2º gancho ---------- */
function rbPreencherExtra(item){
  const x = item || {};
  document.getElementById("rbCampoBriefing").value = x.briefing_obs || "";
  document.getElementById("rbCampoPode").value = x.palavras_pode || "";
  document.getElementById("rbCampoNaoPode").value = x.palavras_nao_pode || "";
  rbEstado.refs = Array.isArray(x.referencias) ? x.referencias.map(r => ({ tipo: r.tipo === "foto" ? "foto" : "link", url: r.url || "", titulo: r.titulo || "" })) : [];
  document.getElementById("rbCampoIdioma").checked = !!x.idioma_ativo;
  ["en", "es"].forEach(l => RB_TRAD_CAMPOS.forEach(c => {
    document.getElementById(`rbTr_${l}_${c}`).value = (x.traducoes && x.traducoes[l] && x.traducoes[l][c]) || "";
  }));
  document.getElementById("rbCampoAb").checked = !!x.gancho_ab_ativo;
  document.getElementById("rbCampoAbValor").value = x.gancho_ab_valor != null ? String(x.gancho_ab_valor).replace(".", ",") : "";
  document.getElementById("rbExtra").open = false; // gaveta nasce fechada
  rbAtualizarExtra();
  rbRenderRefs();
}
function rbAtualizarExtra(){
  document.getElementById("rbTraducoes").classList.toggle("oculto", !document.getElementById("rbCampoIdioma").checked);
  document.getElementById("rbAbValorWrap").classList.toggle("oculto", !document.getElementById("rbCampoAb").checked);
  const partes = [];
  if (document.getElementById("rbCampoBriefing").value.trim()) partes.push("briefing");
  if (document.getElementById("rbCampoPode").value.trim() || document.getElementById("rbCampoNaoPode").value.trim()) partes.push("palavras");
  if (rbEstado.refs.some(r => r.url)) partes.push(`${rbEstado.refs.filter(r => r.url).length} referência(s)`);
  if (document.getElementById("rbCampoIdioma").checked) partes.push("idioma");
  if (document.getElementById("rbCampoAb").checked) partes.push("2º gancho");
  document.getElementById("rbExtraResumo").textContent = partes.length ? `(${partes.join(" · ")})` : "(opcional: briefing, palavras, referências, idioma, 2º gancho)";
}
function rbRenderRefs(){
  const lista = document.getElementById("rbRefsLista");
  lista.innerHTML = rbEstado.refs.map((r, i) => r.tipo === "foto" ? `
    <div class="rb-ref" data-i="${i}"><img src="${rbEsc(r.url)}" alt="">
      <input type="text" data-ref="titulo" value="${rbEsc(r.titulo).replace(/"/g, "&quot;")}" placeholder="Descrição (ex.: Cenário: banheiro claro)">
      <button type="button" class="rb-icone perigo" data-ref-apagar title="Remover" aria-label="Remover referência">✕</button></div>` : `
    <div class="rb-ref" data-i="${i}"><span class="rb-ref-tipo">🔗</span>
      <input type="text" data-ref="url" value="${rbEsc(r.url).replace(/"/g, "&quot;")}" placeholder="Link (https://...)">
      <input type="text" data-ref="titulo" value="${rbEsc(r.titulo).replace(/"/g, "&quot;")}" placeholder="Nome (ex.: Vídeo de referência)">
      <button type="button" class="rb-icone perigo" data-ref-apagar title="Remover" aria-label="Remover referência">✕</button></div>`).join("");
  rbAtualizarExtra();
}
function rbCamposExtra(){
  const traducoes = {};
  ["en", "es"].forEach(l => {
    const o = {};
    RB_TRAD_CAMPOS.forEach(c => { const v = document.getElementById(`rbTr_${l}_${c}`).value.trim(); if (v) o[c] = v; });
    if (Object.keys(o).length) traducoes[l] = o;
  });
  const valor = parseFloat(document.getElementById("rbCampoAbValor").value.replace(/\./g, "").replace(",", "."));
  return {
    briefing_obs: document.getElementById("rbCampoBriefing").value.trim() || null,
    palavras_pode: document.getElementById("rbCampoPode").value.trim() || null,
    palavras_nao_pode: document.getElementById("rbCampoNaoPode").value.trim() || null,
    referencias: rbEstado.refs.filter(r => r.url.trim()).map(r => ({ tipo: r.tipo, url: r.url.trim(), titulo: r.titulo.trim() })),
    idioma_ativo: document.getElementById("rbCampoIdioma").checked,
    traducoes: Object.keys(traducoes).length ? traducoes : null,
    gancho_ab_ativo: document.getElementById("rbCampoAb").checked,
    gancho_ab_valor: document.getElementById("rbCampoAb").checked && !isNaN(valor) ? valor : null
  };
}

function rbAoEditar(item){
  rbEstado.item = item;
  rbEstado.verHistorico = false;
  const blocos = rbEhBlocos(item);
  rbMudarModo(blocos ? "blocos" : "antigo");
  document.getElementById("rbCampoTitulo").value = item.titulo || "";
  document.getElementById("rbCampoTelaInicial").value = item.texto_tela_inicial || "";
  document.getElementById("rbCampoLegenda").value = item.legenda || "";
  document.getElementById("rbCampoMostrarLegenda").checked = !!item.mostrar_legenda_marca;
  rbEstado.blocos = Array.isArray(item.blocos) ? item.blocos.map(b => ({ titulo: b.titulo || "", cena: b.cena || "", fala: b.fala || "", tela: b.tela || "", take: b.take || "" })) : [];
  rbEstado.ganchosEscolhe = item.ganchos_marca_escolhe == null ? null : !!item.ganchos_marca_escolhe;
  rbPreencherExtra(item);
  rbRenderBlocos();
  rbRenderInfo();
}

function rbMudarModo(modo){
  rbEstado.modo = modo;
  document.getElementById("rbAreaBlocos").classList.toggle("oculto", modo !== "blocos");
  document.getElementById("rbAreaAntigo").classList.toggle("oculto", modo !== "antigo");
}

/* ---------------------------- blocos (edição) ---------------------------- */
function rbRenderBlocos(){
  const lista = document.getElementById("rbBlocosLista");
  if (!lista) return;
  const item = rbEstado.item;
  const obs = item ? rbObs(item.id, item.versao || 1) : [];
  const n = rbEstado.blocos.length;
  lista.innerHTML = n ? rbEstado.blocos.map((b, i) => `
    <div class="rb-bloco" data-i="${i}">
      <div class="rb-bloco-topo">
        <span class="rb-num">${i + 1}</span>
        <input type="text" data-campo="titulo" value="${rbEsc(b.titulo).replace(/"/g, "&quot;")}" placeholder="Título do bloco (ex.: Gancho)">
        <button type="button" class="rb-icone" data-rb="subir" ${i === 0 ? "disabled" : ""} title="Subir" aria-label="Subir bloco">↑</button>
        <button type="button" class="rb-icone" data-rb="descer" ${i === n - 1 ? "disabled" : ""} title="Descer" aria-label="Descer bloco">↓</button>
        <button type="button" class="rb-icone perigo" data-rb="apagar" title="Apagar bloco" aria-label="Apagar bloco">✕</button>
      </div>
      <div class="ugc-campo rb-take"><label>Tipo de take <span class="rb-opcional">(opcional)</span></label><select data-campo="take"><option value="">—</option>${Object.entries(RB_TAKES).map(([k, v]) => `<option value="${k}" ${b.take === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
      <div class="ugc-campo"><label>Cena / nota de gravação <span class="rb-opcional">(opcional)</span></label><textarea rows="2" data-campo="cena">${rbEsc(b.cena)}</textarea></div>
      <div class="ugc-campo"><label>Fala</label><textarea rows="3" data-campo="fala">${rbEsc(b.fala)}</textarea></div>
      <div class="ugc-campo"><label>Texto na tela do bloco <span class="rb-opcional">(opcional)</span></label><textarea rows="1" data-campo="tela">${rbEsc(b.tela)}</textarea></div>
      ${obs.filter(o => o.bloco === i).map(o => `<div class="rb-obs-marca">✏️ <strong>Bloco ${i + 1}${b.titulo ? " · " + rbEsc(b.titulo) : ""} · ajuste da marca:</strong> ${rbEsc(o.texto)}</div>`).join("")}
    </div>`).join("") : `<p class="ugc-vazio">Nenhum bloco ainda. Use "+ adicionar bloco" ou "📋 Colar roteiro".</p>`;
  rbRenderGanchos();
}

/* ---------------------------- links, versão e histórico ---------------------------- */
function rbRenderInfo(){
  const caixa = document.getElementById("rbInfo");
  if (!caixa) return;
  const item = rbEstado.item;
  if (!item){ caixa.innerHTML = `<p class="ugc-nota-mini">Os links aparecem depois de salvar o roteiro.</p>`; return; }
  const versao = item.versao || 1;
  const gravacao = rbLinkGravacao(item);
  const respostas = (typeof roteirosRespostasCache !== "undefined" ? roteirosRespostasCache : []).filter(x => x.roteiro_id === item.id);
  const versoesAntigas = [];
  for (let v = versao - 1; v >= 1; v--) versoesAntigas.push(v);
  const historico = versoesAntigas.map(v => {
    const resp = respostas.filter(x => x.versao === v);
    const obs = rbObs(item.id, v);
    const ajuste = resp.find(x => x.tipo === "ajustes" && x.mensagem);
    return `<div class="rb-historico-item"><strong>Versão ${v}</strong>${resp.length ? ` · ${resp.map(x => x.tipo === "aprovado" ? "aprovada" : "ajustes pedidos").join(", ")}` : ""}
      ${ajuste ? `<p><strong>Observação geral:</strong> "${rbEsc(ajuste.mensagem)}"</p>` : ""}
      ${obs.map(o => `<div class="rb-obs-marca">Bloco ${o.bloco + 1} · ajuste da marca: ${rbEsc(o.texto)}</div>`).join("") || (ajuste ? "" : `<p class="ugc-nota-mini">Sem ajustes.</p>`)}</div>`;
  }).join("");

  caixa.innerHTML = `
    <div class="rb-selos"><span class="rb-selo-versao">Versão ${versao}</span>
      ${item.alterado_apos_aprovacao && item.status !== "aprovado" ? `<span class="rb-alerta">⚠️ Alterado depois de aprovado — aguardando nova aprovação</span>` : ""}
      ${versoesAntigas.length ? `<button type="button" class="trab-link" data-rb="historico">${rbEstado.verHistorico ? "Esconder versões anteriores" : `Ver versões anteriores (${versoesAntigas.length})`}</button>` : ""}
    </div>
    ${rbEstado.verHistorico ? historico : ""}
    ${item.gancho_ab_pedido_em ? `<p class="rb-alerta-ab">🎯 A marca pediu o 2º gancho (teste A/B) em ${rbDdmm(item.gancho_ab_pedido_em)}${item.gancho_ab_valor != null ? ` · +${Number(item.gancho_ab_valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : ""}. Formalize no aditivo do contrato.</p>` : ""}
    <div class="rb-links">
      <div class="rb-link-caixa">
        <strong>🎬 Link de gravação</strong>
        ${gravacao
          ? `<span class="ugc-nota-mini">Versão ${item.aprovado_snapshot.versao || versao}, aprovada pela marca${item.aprovado_por ? ` (${rbEsc(item.aprovado_por)})` : ""} em ${rbDdmm(item.aprovado_em)} às ${new Date(item.aprovado_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.${item.alterado_apos_aprovacao && item.status !== "aprovado" ? " O link mostra um aviso vermelho até a marca aprovar de novo." : ""}</span>
             <div class="rb-link-botoes"><a class="trab-botao-fino" href="${rbEsc(gravacao)}" target="_blank" rel="noopener">Abrir link de gravação</a><button type="button" class="trab-botao-fino" data-rb="copiar-gravacao">Copiar link de gravação</button></div>`
          : `<span class="ugc-nota-mini">Aparece quando a marca aprovar.</span>
             <div class="rb-link-botoes"><button type="button" class="trab-botao-fino" disabled style="opacity:.45; cursor:not-allowed">Aguardando aprovação da marca</button></div>`}
      </div>
    </div>`;
}

/* ---------------------------- salvar ---------------------------- */
// Devolve os campos extras pra gravar (ou null se ela cancelou o aviso de "já aprovado").
function rbCamposParaSalvar(statusEscolhido){
  if (rbEstado.modo !== "blocos") return {};
  const item = rbEstado.item;
  const dados = {
    titulo: document.getElementById("rbCampoTitulo").value.trim() || null,
    texto_tela_inicial: document.getElementById("rbCampoTelaInicial").value.trim() || null,
    blocos: rbEstado.blocos.map(b => { const x = { titulo: b.titulo.trim(), cena: b.cena.trim(), fala: b.fala.trim(), tela: b.tela.trim() }; if (b.take) x.take = b.take; return x; }),
    legenda: document.getElementById("rbCampoLegenda").value.trim() || null,
    mostrar_legenda_marca: document.getElementById("rbCampoMostrarLegenda").checked
  };
  // Marca escolhe o gancho (null = roteiro sem 2+ ganchos / não perguntado)
  const ganchos = rbQtdGanchos(dados.blocos) >= 2 ? rbEstado.ganchosEscolhe : null;
  const extra = { ...dados, ...rbCamposExtra(), roteiro_html: rbHtmlDosBlocos(dados), cenas: [], ganchos_marca_escolhe: ganchos };
  if (!item) return extra;
  // Mudou o texto ou desligou a escolha: a escolha antiga da marca não vale mais
  if (!ganchos || JSON.stringify(rbSemTake(item.blocos)) !== JSON.stringify(rbSemTake(dados.blocos))) extra.gancho_escolhido = null;

  const conteudo = (x) => JSON.stringify([x.titulo || null, x.texto_tela_inicial || null, rbSemTake(x.blocos), x.legenda || null]);
  const mudou = conteudo(item) !== conteudo(dados);
  const versao = item.versao || 1;
  if (mudou && item.status === "aprovado"){
    if (!confirm("Esse roteiro já foi aprovado. Alterar vai pedir nova aprovação. Continuar?")) return null;
    Object.assign(extra, { versao: versao + 1, status: "enviado", alterado_apos_aprovacao: true });
  } else if (mudou && item.status === "aguardando_ajustes"){
    Object.assign(extra, { versao: versao + 1, status: "enviado" });
  } else if (statusEscolhido === "aprovado" && item.status !== "aprovado"){
    // Aprovação marcada à mão (ex.: a marca aprovou pelo WhatsApp): gera o link de gravação também
    Object.assign(extra, {
      aprovado_em: new Date().toISOString(), alterado_apos_aprovacao: false,
      aprovado_snapshot: { versao, marca: item.marca, produto: item.produto, duracao_prevista: item.duracao_prevista, ...dados,
                           ganchos_marca_escolhe: !!ganchos, gancho_escolhido: ganchos ? (extra.gancho_escolhido === null ? null : item.gancho_escolhido ?? null) : null }
    });
  }
  return extra;
}

/* ---------------------------- janela "Colar roteiro" ---------------------------- */
function rbAbrirColar(texto){
  document.getElementById("rbColarTexto").value = texto || "";
  document.getElementById("rbColarPasso1").classList.remove("oculto");
  document.getElementById("rbColarPasso2").classList.add("oculto");
  document.getElementById("rbJanelaColar").classList.remove("oculto");
}
function rbFecharColar(){ document.getElementById("rbJanelaColar").classList.add("oculto"); }

function rbSepararColado(){
  const c = separarRoteiroQualquer(document.getElementById("rbColarTexto").value);
  rbEstado.colado = c;
  // Sem blocos: não deixa "usar" (não joga tudo num bloco só)
  const usar = document.querySelector('[data-rbc="usar"]');
  usar.disabled = !c.blocos.length;
  usar.style.opacity = c.blocos.length ? "" : ".45";
  document.getElementById("rbColarResultado").innerHTML = `
    ${c.avisos.map(a => `<div class="rb-aviso">⚠️ ${rbEsc(a)}</div>`).join("") || `<div class="rb-ok">✓ Tudo separado certinho: ${c.blocos.length} ${c.blocos.length === 1 ? "bloco" : "blocos"}${c.legenda ? " + legenda" : ""}.</div>`}
    <div class="rb-previa-bloco"><div class="r">Título</div><p>${rbEsc(c.titulo) || "—"}</p>${c.texto_tela_inicial ? `<div class="r">Texto na tela inicial</div><p>${rbEsc(c.texto_tela_inicial)}</p>` : ""}</div>
    ${c.blocos.map((b, i) => `<div class="rb-previa-bloco"><strong>${i + 1}. ${rbEsc(b.titulo || "(sem nome)")}</strong>
      ${b.cena ? `<div class="r">Cena</div><p>${rbEsc(b.cena)}</p>` : ""}
      <div class="r">Fala</div><p>${rbEsc(b.fala) || "—"}</p>
      ${b.tela ? `<div class="r">Tela</div><p>${rbEsc(b.tela)}</p>` : ""}</div>`).join("")}
    ${c.legenda ? `<div class="rb-previa-bloco"><div class="r">Legenda</div><p>${rbEsc(c.legenda)}</p></div>` : ""}`;
  document.getElementById("rbColarPasso1").classList.add("oculto");
  document.getElementById("rbColarPasso2").classList.remove("oculto");
  document.getElementById("rbColarPasso2").scrollIntoView({ block: "nearest" });
}

function rbUsarColado(){
  const c = rbEstado.colado;
  if (!c) return;
  if (c.titulo) document.getElementById("rbCampoTitulo").value = c.titulo;
  document.getElementById("rbCampoTelaInicial").value = c.texto_tela_inicial || "";
  if (c.legenda) document.getElementById("rbCampoLegenda").value = c.legenda;
  rbEstado.blocos = c.blocos.map(b => ({ ...b }));
  rbMudarModo("blocos"); // "Converter para blocos" também passa por aqui
  rbRenderBlocos();
  rbFecharColar();
  document.getElementById("rbAreaBlocos").scrollIntoView({ behavior: "smooth", block: "start" });
}

function rbTextoAtualParaColar(){
  return roteiroParaTexto({
    titulo: document.getElementById("rbCampoTitulo").value,
    texto_tela_inicial: document.getElementById("rbCampoTelaInicial").value,
    blocos: rbEstado.blocos,
    legenda: document.getElementById("rbCampoLegenda").value
  });
}

/* ---------------------------- login vencido: não perder o roteiro ---------------------------- */
const RB_CHAVE_PENDENTE = "painelRoteiroPendente";
function rbGuardarPendente(payload, idEditando, camposBlocos){
  try { localStorage.setItem(RB_CHAVE_PENDENTE, JSON.stringify({ payload, idEditando, camposBlocos, quando: Date.now() })); }
  catch (e) { console.error("Não deu pra guardar o rascunho:", e); }
}
function rbLimparPendente(){ try { localStorage.removeItem(RB_CHAVE_PENDENTE); } catch (e) {} }
function rbLerPendente(){ try { return JSON.parse(localStorage.getItem(RB_CHAVE_PENDENTE) || "null"); } catch (e) { return null; } }

async function rbSalvarPendente(){
  const p = rbLerPendente();
  if (!p) return;
  if (!(await Auth.garantirSessao(true))){
    alert("Ainda não deu: parece que você não entrou de novo. Clique em \"Entrar de novo\", faça o login e depois volte aqui.");
    return;
  }
  document.getElementById("rbJanelaSessao")?.remove();
  await gravarRoteiro(p.payload, p.idEditando, p.camposBlocos || {});
}

// Janelinha: "Sua sessão expirou. Entre de novo que eu salvo o roteiro."
function rbMostrarSessaoExpirada(textoExtra){
  document.getElementById("rbJanelaSessao")?.remove();
  const p = rbLerPendente();
  const nome = p && p.payload ? (p.payload.titulo || p.payload.produto || p.payload.marca || "o roteiro") : "o roteiro";
  const el = document.createElement("div");
  el.id = "rbJanelaSessao";
  el.className = "ugc-modal-overlay";
  el.innerHTML = `
    <div class="rb-janela" style="max-width:460px">
      <h2>Sua sessão expirou</h2>
      <p style="margin:6px 0 4px">${textoExtra || "Entre de novo que eu salvo o roteiro."}</p>
      <p class="ugc-nota-mini">O que você digitou em <strong>${rbEsc(nome)}</strong> está guardado aqui no navegador — nada foi perdido.</p>
      <ol class="ugc-nota-mini" style="margin:10px 0 0 18px; line-height:1.7">
        <li>Clique em <strong>Entrar de novo</strong> (abre o login numa aba nova).</li>
        <li>Entre com seu e-mail e senha.</li>
        <li>Volte nesta aba e clique em <strong>Já entrei — salvar agora</strong>.</li>
      </ol>
      <div class="rb-janela-rodape">
        <button type="button" class="btn-fantasma" data-sessao="descartar">Descartar rascunho</button>
        <a class="btn-fantasma" href="login.html" target="_blank" rel="noopener" style="text-decoration:none">Entrar de novo</a>
        <button type="button" class="botao-add-tarefa" data-sessao="salvar">Já entrei — salvar agora</button>
      </div>
    </div>`;
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sessao]");
    if (!b) return;
    if (b.dataset.sessao === "salvar") rbSalvarPendente();
    if (b.dataset.sessao === "descartar"){
      if (!confirm("Descartar o roteiro que não foi salvo? Não dá pra desfazer.")) return;
      rbLimparPendente();
      el.remove();
    }
  });
  document.body.appendChild(el);
}

// Ao abrir o painel: ficou algum roteiro sem salvar da última vez? Oferece salvar.
function rbVerificarPendente(){
  const p = rbLerPendente();
  if (!p) return;
  rbMostrarSessaoExpirada("Ficou um roteiro sem salvar da última vez (a sessão tinha expirado). Quer salvar agora?");
  const titulo = document.querySelector("#rbJanelaSessao h2");
  if (titulo) titulo.textContent = "Roteiro esperando pra ser salvo";
}

function rbCopiar(texto, aviso){
  navigator.clipboard.writeText(texto).then(() => alert(aviso)).catch(() => alert("Não deu pra copiar automaticamente."));
}

/* ---------------------------- eventos (uma vez) ---------------------------- */
function configurarEventosRoteiroBlocos(){
  rbInjetarEstilos();
  const lista = document.getElementById("rbBlocosLista");
  lista.addEventListener("input", (e) => {
    const card = e.target.closest(".rb-bloco");
    if (!card || !e.target.dataset.campo) return;
    rbEstado.blocos[Number(card.dataset.i)][e.target.dataset.campo] = e.target.value;
  });
  lista.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rb]");
    const card = e.target.closest(".rb-bloco");
    if (!b || !card) return;
    const i = Number(card.dataset.i);
    const bl = rbEstado.blocos;
    if (b.dataset.rb === "subir" && i > 0) [bl[i - 1], bl[i]] = [bl[i], bl[i - 1]];
    if (b.dataset.rb === "descer" && i < bl.length - 1) [bl[i + 1], bl[i]] = [bl[i], bl[i + 1]];
    if (b.dataset.rb === "apagar"){ if (!confirm(`Apagar o bloco ${i + 1}?`)) return; bl.splice(i, 1); }
    rbRenderBlocos();
  });
  // Título do bloco mudou (ex.: virou "Gancho (opção 2)"): atualiza a escolha de ganchos
  lista.addEventListener("change", (e) => { if (e.target.dataset.campo === "titulo") rbRenderGanchos(); });
  document.getElementById("rbGanchosEscolha").addEventListener("click", (e) => {
    const b = e.target.closest("[data-rb-ganchos]");
    if (!b) return;
    rbEstado.ganchosEscolhe = b.dataset.rbGanchos === "escolhe";
    rbRenderGanchos();
  });
  lista.addEventListener("change", (e) => {
    const card = e.target.closest(".rb-bloco");
    if (card && e.target.dataset.campo === "take") rbEstado.blocos[Number(card.dataset.i)].take = e.target.value;
  });
  const extra = document.getElementById("rbExtra");
  extra.addEventListener("input", rbAtualizarExtra);
  extra.addEventListener("change", rbAtualizarExtra);
  // Marcou o teste A/B com o valor vazio: já sugere o preço atual (dá pra trocar)
  document.getElementById("rbCampoAb").addEventListener("change", e => {
    const campo = document.getElementById("rbCampoAbValor");
    if (e.target.checked && !campo.value.trim()) campo.value = RB_VALOR_AB_PADRAO;
  });
  const refs = document.getElementById("rbRefsLista");
  refs.addEventListener("input", (e) => {
    const linha = e.target.closest(".rb-ref");
    if (linha && e.target.dataset.ref) rbEstado.refs[Number(linha.dataset.i)][e.target.dataset.ref] = e.target.value;
  });
  refs.addEventListener("click", (e) => {
    const linha = e.target.closest(".rb-ref");
    if (!linha || !e.target.closest("[data-ref-apagar]")) return;
    rbEstado.refs.splice(Number(linha.dataset.i), 1);
    rbRenderRefs();
  });
  document.getElementById("rbBotaoAddLink").addEventListener("click", () => {
    rbEstado.refs.push({ tipo: "link", url: "", titulo: "" });
    rbRenderRefs();
    refs.lastElementChild?.querySelector("input")?.focus();
  });
  document.getElementById("rbBotaoAddFoto").addEventListener("click", () => document.getElementById("rbInputFotoRef").click());
  document.getElementById("rbInputFotoRef").addEventListener("change", async (e) => {
    const arquivos = Array.from(e.target.files || []);
    e.target.value = "";
    for (const f of arquivos){
      const url = await enviarArquivoRoteiro(f, "referencias");
      if (url) rbEstado.refs.push({ tipo: "foto", url, titulo: "" });
    }
    rbRenderRefs();
  });
  document.getElementById("rbBotaoAddBloco").addEventListener("click", () => {
    rbEstado.blocos.push({ titulo: "", cena: "", fala: "", tela: "" });
    rbRenderBlocos();
    lista.lastElementChild?.querySelector("input")?.focus();
  });
  document.getElementById("rbBotaoColar").addEventListener("click", () => rbAbrirColar(rbEstado.blocos.length ? rbTextoAtualParaColar() : ""));
  document.getElementById("rbBotaoConverter").addEventListener("click", () => { if (rbEstado.item) rbAbrirColar(rbTextoDoRoteiroAntigo(rbEstado.item)); });
  document.getElementById("rbBotaoCopiarLegenda").addEventListener("click", () => {
    const t = document.getElementById("rbCampoLegenda").value.trim();
    if (!t){ alert("A legenda está vazia."); return; }
    rbCopiar(t, "Legenda copiada!");
  });
  document.getElementById("rbInfo").addEventListener("click", (e) => {
    const b = e.target.closest("[data-rb]");
    if (!b) return;
    if (b.dataset.rb === "historico"){ rbEstado.verHistorico = !rbEstado.verHistorico; rbRenderInfo(); }
    if (b.dataset.rb === "copiar-gravacao") rbCopiar(rbLinkGravacao(rbEstado.item), "Link de gravação copiado! Salva no celular pra abrir na hora de gravar.");
  });
  // Colou algo copiado da página do roteiro? Usa a formatação da página (fala, nota em
  // itálico, texto na tela) pra separar certinho, e já mostra no formato com rótulos.
  document.getElementById("rbColarTexto").addEventListener("paste", (e) => {
    const html = e.clipboardData && e.clipboardData.getData("text/html");
    if (!html) return;
    let r = null;
    try { r = separarHtmlDaPagina(html); } catch (erro) { console.error("Não deu pra ler a formatação colada:", erro); }
    if (!r || !r.blocos.length) return; // deixa colar o texto normal
    e.preventDefault();
    e.target.value = roteiroParaTexto(r);
    rbSepararColado(); // já mostra a prévia dos blocos
  });
  const janela = document.getElementById("rbJanelaColar");
  janela.addEventListener("click", (e) => {
    if (e.target === janela) return rbFecharColar();
    const b = e.target.closest("[data-rbc]");
    if (!b) return;
    ({ fechar: rbFecharColar, separar: rbSepararColado, voltar: () => { document.getElementById("rbColarPasso1").classList.remove("oculto"); document.getElementById("rbColarPasso2").classList.add("oculto"); }, usar: rbUsarColado })[b.dataset.rbc]?.();
  });
}

/* ---------------------------- estilos (só da aba Roteiros) ---------------------------- */
function rbInjetarEstilos(){
  if (document.getElementById("rbEstilos")) return;
  const el = document.createElement("style");
  el.id = "rbEstilos";
  el.textContent = `
  .rb-ganchos{ margin:4px 0 14px; }
  .rb-take select{ font-family:'Outfit',sans-serif; font-size:.88rem; padding:7px 10px; border:1px solid var(--borda); border-radius:8px; background:#fff; max-width:320px; }
  .rb-extra{ border:1px solid var(--borda); border-radius:12px; padding:10px 14px; margin:6px 0 14px; background:#FDFCFB; }
  .rb-extra > summary{ cursor:pointer; font-size:.86rem; font-weight:600; color:var(--coral); }
  .rb-extra-corpo{ display:flex; flex-direction:column; gap:10px; margin-top:12px; }
  .rb-extra-duas{ display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  @media (max-width:640px){ .rb-extra-duas{ grid-template-columns:1fr; } }
  .rb-ref{ display:flex; gap:8px; align-items:center; margin-bottom:6px; }
  .rb-ref input{ flex:1; min-width:0; font-family:'Outfit',sans-serif; font-size:.86rem; padding:7px 10px; border:1px solid var(--borda); border-radius:8px; background:#fff; }
  .rb-ref img{ width:42px; height:52px; object-fit:cover; border-radius:6px; border:1px solid var(--borda); flex-shrink:0; }
  .rb-ref-tipo{ width:42px; text-align:center; flex-shrink:0; }
  .rb-refs-botoes{ display:flex; gap:8px; }
  .rb-check{ display:flex; gap:8px; align-items:center; font-size:.86rem; }
  .rb-traducoes{ border-left:2px solid var(--borda); padding-left:12px; display:flex; flex-direction:column; gap:8px; }
  .rb-trad-lingua{ display:flex; flex-direction:column; gap:6px; }
  .rb-alerta-ab{ font-size:.82rem; font-weight:600; color:var(--coral); margin:0 0 8px; }
  .rb-ganchos label{ display:block; font-size:.78rem; font-weight:600; color:var(--texto-suave); margin-bottom:6px; }
  .rb-ganchos-chips{ display:flex; gap:6px; flex-wrap:wrap; margin-bottom:6px; }
  .rb-tag-gancho{ display:inline-block; font-size:.72rem; font-weight:600; color:var(--verde); border:1px solid var(--verde); border-radius:999px; padding:2px 9px; white-space:nowrap; }
  .rb-pergunta-fundo{ position:fixed; inset:0; background:rgba(0,0,0,.4); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px; }
  .rb-pergunta{ background:var(--branco); border-radius:16px; padding:22px; max-width:440px; width:100%; display:flex; flex-direction:column; gap:8px; }
  .rb-pergunta h3{ font-family:'Fraunces', serif; font-size:1.15rem; margin:0; }
  .rb-pergunta p{ font-size:.9rem; margin:0 0 6px; }
  .rb-op{ text-align:left; font:inherit; background:var(--branco); border:1px solid var(--borda); border-radius:12px; padding:12px 14px; cursor:pointer; }
  .rb-op:hover{ border-color:var(--coral); box-shadow:0 0 0 1px var(--coral); }
  .rb-op strong{ display:block; font-size:.92rem; }
  .rb-op span{ font-size:.8rem; color:var(--texto-suave); }
  .rb-pergunta .trab-link{ align-self:center; margin-top:4px; }
  .rb-cabecalho{ display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin:6px 0 10px; }
  .rb-cabecalho label{ font-size:.78rem; font-weight:600; color:var(--texto-suave); }
  .rb-opcional{ font-weight:400; }
  .rb-bloco{ border:1px solid var(--borda); border-radius:12px; padding:12px 14px; margin-bottom:10px; background:#FDFCFB; display:flex; flex-direction:column; gap:8px; }
  .rb-bloco-topo{ display:flex; align-items:center; gap:8px; }
  .rb-num{ width:28px; height:28px; border-radius:50%; background:var(--coral); color:#fff; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:.85rem; flex-shrink:0; }
  .rb-bloco-topo input{ flex:1; min-width:0; font-family:'Outfit',sans-serif; font-weight:600; font-size:.92rem; padding:7px 10px; border:1px solid var(--borda); border-radius:8px; background:#fff; }
  .rb-bloco-topo input:focus{ outline:none; border-color:var(--coral); }
  .rb-icone{ width:30px; height:30px; border:1px solid var(--borda); background:#fff; border-radius:8px; cursor:pointer; font-size:.85rem; flex-shrink:0; }
  .rb-icone:disabled{ opacity:.3; cursor:default; }
  .rb-icone.perigo:hover{ border-color:var(--vermelho); color:var(--vermelho); }
  .rb-bloco .ugc-campo textarea{ background:#fff; }
  .rb-obs-marca{ background:#FFF6E0; border-left:3px solid var(--dourado); border-radius:6px; padding:6px 10px; font-size:.82rem; margin-top:4px; }
  .rb-add-bloco{ width:100%; border:1px dashed var(--borda); border-radius:12px; padding:11px; background:none; font-family:'Outfit',sans-serif; font-weight:600; color:var(--texto-suave); cursor:pointer; }
  .rb-add-bloco:hover{ color:var(--coral); border-color:var(--coral); }
  .rb-legenda-rodape{ display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-top:8px; font-size:.85rem; }
  .rb-legenda-rodape label{ display:flex; gap:8px; align-items:center; }
  .rb-info{ margin:10px 0 14px; }
  .rb-selos{ display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:8px; }
  .rb-selo-versao{ font-size:.72rem; font-weight:700; padding:3px 10px; border-radius:999px; background:var(--coral); color:#fff; }
  .rb-alerta{ font-size:.78rem; font-weight:600; color:var(--vermelho); }
  .rb-links{ display:grid; grid-template-columns:1fr; gap:10px; }
  .rb-link-caixa{ border:1px solid var(--borda); border-radius:12px; padding:10px 12px; display:flex; flex-direction:column; gap:6px; }
  .rb-link-caixa strong{ font-size:.86rem; }
  .rb-link-botoes{ display:flex; gap:8px; flex-wrap:wrap; }
  .rb-link-botoes a.trab-botao-fino{ text-decoration:none; margin-left:0; }
  .rb-link-botoes .trab-botao-fino{ margin-left:0; }
  .rb-historico-item{ border:1px solid var(--borda); border-radius:10px; padding:10px 12px; margin-bottom:8px; font-size:.84rem; }
  .rb-antigo-aviso{ background:#FFF6E0; border:1px solid var(--dourado); border-radius:10px; padding:10px 12px; font-size:.84rem; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; }
  .rb-janela{ background:#fff; border-radius:16px; width:100%; max-width:720px; max-height:92vh; overflow:auto; padding:22px; }
  .rb-janela h2{ color:var(--coral); font-size:1.2rem; margin-bottom:6px; }
  .rb-janela textarea{ width:100%; min-height:300px; font:.86rem/1.5 ui-monospace, Consolas, monospace; padding:12px; border:1px solid var(--borda); border-radius:10px; background:var(--creme); }
  .rb-janela-rodape{ display:flex; justify-content:flex-end; gap:10px; margin-top:12px; flex-wrap:wrap; }
  .rb-previa-bloco{ border:1px solid var(--borda); border-radius:10px; padding:10px 12px; margin-bottom:8px; font-size:.86rem; }
  .rb-previa-bloco .r{ font-size:.68rem; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:var(--texto-suave); margin-top:4px; }
  .rb-previa-bloco p{ white-space:pre-line; }
  .rb-aviso{ background:#FDECEA; color:var(--vermelho); border-radius:8px; padding:8px 10px; font-size:.82rem; margin-bottom:8px; }
  .rb-ok{ background:#E8F3EC; color:var(--verde); border-radius:8px; padding:8px 10px; font-size:.82rem; margin-bottom:8px; }`;
  document.head.appendChild(el);
}
