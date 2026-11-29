/* =========================================================================
   js/financeiro-pj.js — Financeiro PJ: fonte de renda dos ganhos

   Carregado ANTES do script principal do painel.html (script comum, como
   js/trabalhos.js). Nomes novos começam com "pj"/"PJ_".

   - Ganho lançado à mão (formulário do topo): Fonte de renda = Afiliação /
     Aplicativo de gestão / Mentoria. Afiliação pede a marca/plataforma (lista
     painel_negocio_plataformas, com "+ adicionar"; se o nome bater com uma
     marca do cadastro de Clientes, usa a mesma, com a logo). Aplicativo de
     gestão pede o tipo de venda (App pronto / App + mentoria).
   - Ganho que vem da aba Trabalhos: fonte automática "UGC" ou
     "Influenciadora", pelo Tipo do trabalho (não grava nada, é calculado).
   - Ganhos manuais antigos ficam SEM fonte: card "Ganhos antigos sem fonte"
     pra ela classificar (nada é classificado sozinho).
   - Etiqueta discreta com a fonte em cada ganho + bloco "Recebido por fonte"
     (Mensal, Anual e Total Geral), com detalhe por marca na Afiliação.
   - Colunas novas em negocio_lancamentos: fonte, plataforma_id, app_tipo_venda
     (financeiro_pj.sql). O Financeiro pessoal não é tocado.
   - Saídas (investimentos): Categoria obrigatória no formulário (lista
     painel_negocio_categorias_saida, com "+ adicionar categoria"; coluna
     categoria_saida, categorias_saida.sql). Assinatura e custo de trabalho têm
     categoria própria. Antigas sem categoria: card pra ela classificar.
   - Totais clicáveis (Mensal, Anual, Total Geral): "Total recebido" abre
     Recebido por fonte; "Total investido" abre Investido por categoria
     (Assinatura abre por nome). Clicando de novo, fecha.
   ========================================================================= */

let pjPlataformasCache = [];                 // painel_negocio_plataformas
let pjCategoriasSaidaCache = [];             // painel_negocio_categorias_saida
const pjForm = { tipo: "investimento", fonte: null, plataformaId: null, appVenda: "pronto", adicionando: false, categoriaSaida: null, adicionandoCat: false };
const pjTotaisAbertos = new Set();           // totais clicados (ex.: "mes-inv", "ano-2026-rec", "geral-inv")
const pjAfilAberto = new Set();              // blocos "Recebido por fonte" com a Afiliação aberta
const pjClassifAfil = new Set();             // ganhos antigos com a escolha de plataforma aberta

const PJ_FONTES = [["ugc", "UGC"], ["influ", "Influenciadora"], ["afiliacao", "Afiliação"], ["app", "Aplicativo de gestão"], ["mentoria", "Mentoria"]];
const PJ_FONTES_MANUAIS = ["afiliacao", "app", "mentoria"];
const PJ_APP_VENDA = [["pronto", "App pronto"], ["app_mentoria", "App + mentoria"]];
// Saídas que já têm categoria própria (não passam pelo formulário)
const PJ_CAT_SISTEMA = { assinatura: "Assinatura", custo_trabalho: "Produto pra trabalho" };

/* ---------------------------- utilitários ---------------------------- */
function pjNomeFonte(f){ return (PJ_FONTES.find(([k]) => k === f) || [null, "Sem fonte"])[1]; }
function pjNorm(s){ return trabSemAcento(s).replace(/[^a-z0-9]+/g, " ").trim(); }
// Ganho criado pela aba Trabalhos? (o trabalho guarda o id do lançamento)
function pjTrabalhoDoLancamento(n){
  return n ? ugcCache.find(t => t.negocio_lancamento_id === n.id || t.negocio_lancamento_2_id === n.id) : null;
}
function pjFonteDe(n){
  if (!n || n.tipo !== "ganho") return null;
  const t = pjTrabalhoDoLancamento(n);
  if (t) return trabTipo(t); // "ugc" | "influ"
  return n.fonte || null;
}
function pjPlataforma(id){ return pjPlataformasCache.find(p => p.id === id) || null; }
function pjClientePorNome(nome){
  const alvo = pjNorm(nome);
  if (!alvo) return null;
  return (clientesCache || []).find(c => {
    const nomeC = pjNorm(c.nome_marca);
    const partes = String(c.nome_marca || "").split(" - ");
    return nomeC === alvo || pjNorm(partes[partes.length - 1]) === alvo;
  }) || null;
}
function pjClienteDaPlataforma(p){
  if (!p) return null;
  return (p.cliente_id && (clientesCache || []).find(c => c.id === p.cliente_id)) || pjClientePorNome(p.nome);
}
function pjLogoHtml(p){
  const c = pjClienteDaPlataforma(p);
  return c && c.logo_url ? `<img class="pj-logo" src="${trabAttr(c.logo_url)}" alt="" loading="lazy">` : "";
}
function pjCategoriaSaidaDe(n){
  if (!n || n.tipo !== "investimento") return null;
  return PJ_CAT_SISTEMA[n.categoria] || n.categoria_saida || null;
}
function pjCategoriasOrdenadas(){
  return pjCategoriasSaidaCache.slice().sort((a, b) => (a.created_at || "").localeCompare(b.created_at || "") || a.nome.localeCompare(b.nome));
}
function pjPlataformasOrdenadas(){
  return pjPlataformasCache.slice().sort((a, b) => (a.created_at || "").localeCompare(b.created_at || "") || a.nome.localeCompare(b.nome));
}

/* ---------------------------- etiqueta na lista ---------------------------- */
function pjEtiquetaHtml(n){
  // Saída manual: etiqueta da categoria (assinatura e custo de trabalho já têm a deles)
  if (n && n.tipo === "investimento") return !PJ_CAT_SISTEMA[n.categoria] && n.categoria_saida ? `<span class="pj-fonte">${trabEsc(n.categoria_saida)}</span>` : "";
  const f = pjFonteDe(n);
  if (!f) return "";
  let extra = "";
  if (f === "afiliacao" && n.plataforma_id){
    const p = pjPlataforma(n.plataforma_id);
    if (p) extra = ` · ${pjLogoHtml(p)}${trabEsc(p.nome)}`;
  } else if (f === "app" && n.app_tipo_venda){
    const v = PJ_APP_VENDA.find(([k]) => k === n.app_tipo_venda);
    if (v) extra = ` · ${v[1]}`;
  }
  return `<span class="pj-fonte">${pjNomeFonte(f)}${extra}</span>`;
}

/* ---------------------------- formulário do topo ---------------------------- */
// Chamado quando o tipo do formulário muda (Investimento / Ganho)
function pjAoMudarTipo(ehGanho){
  const area = document.getElementById("pjExtraGanho");
  if (!area) return;
  pjForm.tipo = ehGanho ? "ganho" : "investimento";
  area.classList.remove("oculto"); // ganho: fonte de renda · investimento: categoria
  const desc = document.getElementById("campoNegocioDescricao");
  // Descrição é opcional no ganho (ex.: "cupom nos stories"); no investimento continua obrigatória
  desc.required = !ehGanho;
  desc.placeholder = ehGanho ? "Descrição (opcional, ex.: cupom nos stories)" : "Descrição";
  pjRenderForm();
}
function pjChip(atributos, texto, ativo, extraClasse){
  return `<button type="button" class="pj-chip${ativo ? " ativo" : ""}${extraClasse ? " " + extraClasse : ""}" ${atributos}>${texto}</button>`;
}
function pjChipsPlataformasHtml(selecionada, atributo){
  return pjPlataformasOrdenadas().map(p => pjChip(`${atributo}="${p.id}"`, `${pjLogoHtml(p)}${trabEsc(p.nome)}`, p.id === selecionada)).join("");
}
function pjRenderFormSaida(area){
  area.innerHTML = `
    <div class="pj-campo largo">
      <span class="pj-rot">Categoria</span>
      <div class="pj-chips">
        ${pjCategoriasOrdenadas().map(c => pjChip(`data-pj-cat="${trabAttr(c.nome)}"`, trabEsc(c.nome), pjForm.categoriaSaida === c.nome)).join("")}
        ${pjForm.adicionandoCat ? "" : pjChip("data-pj-cat-mais", "+ adicionar categoria", false, "mais")}
      </div>
      ${pjForm.adicionandoCat ? `
      <div class="pj-nova-plat">
        <input type="text" id="pjNovaCatNome" maxlength="40" placeholder="Nome da categoria">
        ${pjChip("data-pj-cat-salvar", "Adicionar", true)}
        <button type="button" class="trab-link" data-pj-cat-cancelar>Cancelar</button>
      </div>` : ""}
    </div>`;
  const nova = document.getElementById("pjNovaCatNome");
  if (nova){
    nova.focus();
    nova.addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); pjAdicionarCategoria(); } });
  }
}
function pjRenderForm(){
  const area = document.getElementById("pjExtraGanho");
  if (!area) return;
  if (pjForm.tipo === "investimento") return pjRenderFormSaida(area);
  const f = pjForm.fonte;
  area.innerHTML = `
    <div class="pj-campo">
      <span class="pj-rot">Fonte de renda</span>
      <div class="pj-chips">${PJ_FONTES_MANUAIS.map(k => pjChip(`data-pj-fonte="${k}"`, pjNomeFonte(k), f === k)).join("")}</div>
    </div>
    ${f === "afiliacao" ? `
    <div class="pj-campo largo">
      <span class="pj-rot">Marca ou plataforma</span>
      <div class="pj-chips">
        ${pjChipsPlataformasHtml(pjForm.plataformaId, "data-pj-plat")}
        ${pjForm.adicionando ? "" : pjChip("data-pj-plat-mais", "+ adicionar", false, "mais")}
      </div>
      ${pjForm.adicionando ? `
      <div class="pj-nova-plat">
        <input type="text" id="pjNovaPlatNome" maxlength="60" placeholder="Nome da marca ou plataforma">
        ${pjChip("data-pj-plat-salvar", "Adicionar", true)}
        <button type="button" class="trab-link" data-pj-plat-cancelar>Cancelar</button>
      </div>` : ""}
    </div>` : ""}
    ${f === "app" ? `
    <div class="pj-campo largo">
      <span class="pj-rot">Tipo de venda</span>
      <div class="pj-chips">${PJ_APP_VENDA.map(([k, n]) => pjChip(`data-pj-venda="${k}"`, n, pjForm.appVenda === k)).join("")}</div>
    </div>` : ""}`;
  const novo = document.getElementById("pjNovaPlatNome");
  if (novo){
    novo.focus();
    novo.addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); pjAdicionarPlataforma(); } });
  }
}
function pjConfigurarForm(){
  const area = document.getElementById("pjExtraGanho");
  if (!area || area.dataset.pjLigado) return;
  area.dataset.pjLigado = "1";
  area.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.pjFonte){ pjForm.fonte = b.dataset.pjFonte; pjRenderForm(); }
    else if (b.dataset.pjPlat){ pjForm.plataformaId = b.dataset.pjPlat; pjRenderForm(); }
    else if (b.hasAttribute("data-pj-plat-mais")){ pjForm.adicionando = true; pjRenderForm(); }
    else if (b.hasAttribute("data-pj-plat-cancelar")){ pjForm.adicionando = false; pjRenderForm(); }
    else if (b.hasAttribute("data-pj-plat-salvar")) pjAdicionarPlataforma();
    else if (b.dataset.pjVenda){ pjForm.appVenda = b.dataset.pjVenda; pjRenderForm(); }
    else if (b.dataset.pjCat){ pjForm.categoriaSaida = b.dataset.pjCat; pjRenderForm(); }
    else if (b.hasAttribute("data-pj-cat-mais")){ pjForm.adicionandoCat = true; pjRenderForm(); }
    else if (b.hasAttribute("data-pj-cat-cancelar")){ pjForm.adicionandoCat = false; pjRenderForm(); }
    else if (b.hasAttribute("data-pj-cat-salvar")) pjAdicionarCategoria();
  });
  // Formulário abre em "Investimento": já mostra a categoria
  const tipo = document.getElementById("campoNegocioTipo");
  if (tipo) pjAoMudarTipo(tipo.value === "ganho");
}
async function pjAdicionarCategoria(){
  const campo = document.getElementById("pjNovaCatNome");
  const nome = (campo ? campo.value : "").trim();
  if (!nome) return;
  const existe = pjCategoriasSaidaCache.find(c => pjNorm(c.nome) === pjNorm(nome));
  if (!existe){
    const { data, error } = await Auth.client.from("painel_negocio_categorias_saida").insert({ nome }).select();
    if (error || !data){ alert("Não deu pra adicionar agora. Tenta de novo."); return; }
    pjCategoriasSaidaCache = pjCategoriasSaidaCache.concat(data);
  }
  pjForm.categoriaSaida = existe ? existe.nome : nome;
  pjForm.adicionandoCat = false;
  pjRenderForm();
  pjRenderSemCategoria();
}
async function pjAdicionarPlataforma(){
  const campo = document.getElementById("pjNovaPlatNome");
  const nome = (campo ? campo.value : "").trim();
  if (!nome) return;
  const existe = pjPlataformasCache.find(p => pjNorm(p.nome) === pjNorm(nome));
  if (existe){ pjForm.plataformaId = existe.id; pjForm.adicionando = false; pjRenderForm(); return; }
  const cliente = pjClientePorNome(nome); // mesma marca do cadastro de Clientes → usa ela (logo)
  const { data, error } = await Auth.client.from("painel_negocio_plataformas")
    .insert({ nome, cliente_id: cliente ? cliente.id : null }).select();
  if (error || !data || !data[0]){ alert("Não deu pra adicionar agora. Tenta de novo."); return; }
  pjPlataformasCache = pjPlataformasCache.concat(data);
  pjForm.plataformaId = data[0].id;
  pjForm.adicionando = false;
  pjRenderForm();
}
// Campos novos do lançamento manual. Devolve null (e avisa) se faltar escolher algo.
function pjCamposDoForm(tipo){
  if (tipo === "investimento"){
    if (!pjForm.categoriaSaida){ alert("Escolha a categoria dessa saída."); return null; }
    return { campos: { categoria_saida: pjForm.categoriaSaida }, descricaoPadrao: pjForm.categoriaSaida };
  }
  const f = pjForm.fonte;
  if (!f){ alert("Escolha a fonte de renda desse ganho."); return null; }
  if (f === "afiliacao" && !pjForm.plataformaId){ alert("Escolha a marca ou plataforma da afiliação."); return null; }
  const p = f === "afiliacao" ? pjPlataforma(pjForm.plataformaId) : null;
  const venda = f === "app" ? PJ_APP_VENDA.find(([k]) => k === pjForm.appVenda) : null;
  return {
    campos: { fonte: f, plataforma_id: p ? p.id : null, app_tipo_venda: venda ? venda[0] : null },
    descricaoPadrao: [pjNomeFonte(f), p ? p.nome : venda ? venda[1] : ""].filter(Boolean).join(" · ")
  };
}
function pjLimparForm(){
  pjForm.fonte = null; pjForm.plataformaId = null; pjForm.appVenda = "pronto"; pjForm.adicionando = false;
  pjForm.categoriaSaida = null; pjForm.adicionandoCat = false;
  pjAoMudarTipo(document.getElementById("campoNegocioTipo").value === "ganho");
}

/* ---------------------------- Recebido por fonte ---------------------------- */
// lancamentos = os do período (mês, ano ou tudo). Conta só ganhos RECEBIDOS.
function pjPorFonteHtml(lancamentos, chave){
  const recebidos = (lancamentos || []).filter(n => n.tipo === "ganho" && n.recebido);
  const total = recebidos.reduce((s, n) => s + (Number(n.valor) || 0), 0);
  if (!recebidos.length) return `<div class="pj-por-fonte"><h3>Recebido por fonte</h3><p class="pj-nota">Nenhum ganho recebido nesse período.</p></div>`;
  const somas = {}; const porPlat = {};
  recebidos.forEach(n => {
    const f = pjFonteDe(n) || "sem";
    somas[f] = (somas[f] || 0) + (Number(n.valor) || 0);
    if (f === "afiliacao"){
      const k = n.plataforma_id || "sem";
      porPlat[k] = (porPlat[k] || 0) + (Number(n.valor) || 0);
    }
  });
  const linhas = PJ_FONTES.map(([k]) => k).concat(somas.sem ? ["sem"] : []);
  const aberto = pjAfilAberto.has(chave);
  const pct = v => total ? Math.round(v / total * 100) : 0;
  return `<div class="pj-por-fonte" data-pj-bloco="${trabAttr(chave)}">
    <h3>Recebido por fonte</h3>
    ${linhas.map(k => {
      const v = Math.round((somas[k] || 0) * 100) / 100;
      const temDetalhe = k === "afiliacao" && v > 0;
      const detalhe = temDetalhe && aberto ? `<div class="pj-pf-detalhe">${Object.entries(porPlat).sort((a, b) => b[1] - a[1]).map(([id, val]) => {
        const p = pjPlataforma(id);
        return `<div class="pj-pf-det"><span class="pj-pf-nome">${p ? pjLogoHtml(p) + trabEsc(p.nome) : "Sem marca"}</span><strong class="dado-sensivel">${formatarMoeda(Math.round(val * 100) / 100)}</strong></div>`;
      }).join("")}</div>` : "";
      return `<div class="pj-pf-linha${v ? "" : " zero"}${temDetalhe ? " clicavel" : ""}"${temDetalhe ? ` data-pj-afil role="button" tabindex="0"` : ""}>
          <span class="pj-pf-nome">${k === "sem" ? "Sem fonte" : pjNomeFonte(k)}${temDetalhe ? ` <span class="pj-seta">${aberto ? "▾" : "▸"}</span>` : ""}</span>
          <span class="pj-pf-val dado-sensivel">${formatarMoeda(v)}</span>
          <span class="pj-pf-pct">${pct(v)}%</span>
          <span class="pj-pf-barra"><i style="width:${pct(v)}%"></i></span>
        </div>${detalhe}`;
    }).join("")}
  </div>`;
}
/* ---------------------------- Investido por categoria ---------------------------- */
function pjNomeAssinatura(n){
  const a = n.assinatura_id && typeof asnCache !== "undefined" ? asnCache.find(x => x.id === n.assinatura_id) : null;
  return a ? a.nome : String(n.descricao || "Assinatura").replace(/^Assinatura\s*·\s*/, "");
}
function pjInvestidoPorCategoriaHtml(lancamentos, chave){
  const saidas = (lancamentos || []).filter(n => n.tipo === "investimento");
  const total = saidas.reduce((s, n) => s + (Number(n.valor) || 0), 0);
  if (!saidas.length) return `<div class="pj-por-fonte"><h3>Investido por categoria</h3><p class="pj-nota">Nenhuma saída nesse período.</p></div>`;
  const somas = {}; const porNome = {};
  pjCategoriasOrdenadas().forEach(c => { somas[c.nome] = 0; });
  saidas.forEach(n => {
    const cat = pjCategoriaSaidaDe(n) || "Sem categoria";
    const v = Number(n.valor) || 0;
    somas[cat] = (somas[cat] || 0) + v;
    if (cat === "Assinatura"){ const nome = pjNomeAssinatura(n); porNome[nome] = (porNome[nome] || 0) + v; }
  });
  const aberto = pjAfilAberto.has(chave);
  const pct = v => total ? Math.round(v / total * 100) : 0;
  const linhas = Object.entries(somas).sort((a, b) => b[1] - a[1] || (a[0] === "Sem categoria") - (b[0] === "Sem categoria"));
  return `<div class="pj-por-fonte" data-pj-bloco="${trabAttr(chave)}">
    <h3>Investido por categoria</h3>
    ${linhas.map(([cat, soma]) => {
      const v = Math.round(soma * 100) / 100;
      const temDetalhe = cat === "Assinatura" && v > 0;
      const detalhe = temDetalhe && aberto ? `<div class="pj-pf-detalhe">${Object.entries(porNome).sort((a, b) => b[1] - a[1]).map(([nome, val]) =>
        `<div class="pj-pf-det"><span class="pj-pf-nome">${trabEsc(nome)}</span><strong class="dado-sensivel">${formatarMoeda(Math.round(val * 100) / 100)}</strong></div>`).join("")}</div>` : "";
      return `<div class="pj-pf-linha${v ? "" : " zero"}${temDetalhe ? " clicavel" : ""}"${temDetalhe ? ` data-pj-afil role="button" tabindex="0"` : ""}>
          <span class="pj-pf-nome">${trabEsc(cat)}${temDetalhe ? ` <span class="pj-seta">${aberto ? "▾" : "▸"}</span>` : ""}</span>
          <span class="pj-pf-val dado-sensivel">${formatarMoeda(v)}</span>
          <span class="pj-pf-pct">${pct(v)}%</span>
          <span class="pj-pf-barra"><i style="width:${pct(v)}%"></i></span>
        </div>${detalhe}`;
    }).join("")}
  </div>`;
}
// Totais clicáveis: setinha + detalhe aberto
function pjSetaTotal(chave){ return `<span class="pj-seta-total" aria-hidden="true">${pjTotaisAbertos.has(chave) ? "▾" : "▸"}</span>`; }
function pjDetalheTotalHtml(chave, lancamentos){
  if (!pjTotaisAbertos.has(chave)) return "";
  const html = chave.endsWith("-inv") ? pjInvestidoPorCategoriaHtml(lancamentos, chave) : pjPorFonteHtml(lancamentos, chave);
  return `<div class="pj-det-total">${html}</div>`;
}
function pjAlternarTotal(chave){
  if (pjTotaisAbertos.has(chave)) pjTotaisAbertos.delete(chave); else pjTotaisAbertos.add(chave);
  renderizarTudoNegocio();
}

// Clique na Afiliação / Assinatura (qualquer bloco): abre/fecha o detalhe
function pjConfigurarPorFonte(){
  if (document.body.dataset.pjPorFonte) return;
  document.body.dataset.pjPorFonte = "1";
  const alternar = (alvo) => {
    const bloco = alvo.closest("[data-pj-bloco]");
    if (!bloco) return;
    const chave = bloco.dataset.pjBloco;
    if (pjAfilAberto.has(chave)) pjAfilAberto.delete(chave); else pjAfilAberto.add(chave);
    renderizarTudoNegocio();
  };
  document.addEventListener("click", e => {
    const l = e.target.closest("[data-pj-afil]"); if (l) return alternar(l);
    const t = e.target.closest("[data-pj-total]"); if (t) pjAlternarTotal(t.dataset.pjTotal);
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    const l = e.target.closest("[data-pj-afil]"); if (l) return alternar(l);
    const t = e.target.closest("[data-pj-total]"); if (t) pjAlternarTotal(t.dataset.pjTotal);
  });
}

/* ---------------------------- Ganhos antigos sem fonte ---------------------------- */
function pjGanhosSemFonte(){
  return negocioCache.filter(n => n.tipo === "ganho" && !pjFonteDe(n))
    .sort((a, b) => (dataEfetivaNegocio(b) || "").localeCompare(dataEfetivaNegocio(a) || ""));
}
function pjRenderSemFonte(){
  const area = document.getElementById("pjSemFonte");
  if (!area) return;
  const lista = pjGanhosSemFonte();
  if (!lista.length){ area.innerHTML = ""; return; }
  area.innerHTML = `
    <div class="cartao pj-classif">
      <h2>Ganhos antigos sem fonte <span class="pj-nota">(${lista.length})</span></h2>
      <p class="pj-nota">Escolha a fonte de cada um, pode ser aos poucos. Enquanto isso, eles contam como "Sem fonte" no resumo. Este aviso some quando todos estiverem marcados.</p>
      ${lista.map(n => `
        <div class="pj-cl-linha" data-id="${n.id}">
          <span class="pj-nota">${formatarDataCurta(dataEfetivaNegocio(n))}</span>
          <span class="pj-cl-desc dado-sensivel">${trabEsc(n.descricao || "—")}</span>
          <span class="pj-cl-val dado-sensivel">${formatarMoeda(Number(n.valor) || 0)}</span>
          <div class="pj-chips pj-cl-chips">${PJ_FONTES.map(([k, nome]) => pjChip(`data-pj-cl-fonte="${k}"`, nome, k === "afiliacao" && pjClassifAfil.has(n.id))).join("")}</div>
          ${pjClassifAfil.has(n.id) ? `<div class="pj-cl-afil"><span class="pj-rot">Marca ou plataforma</span><div class="pj-chips">${pjChipsPlataformasHtml(null, "data-pj-cl-plat")}</div></div>` : ""}
        </div>`).join("")}
    </div>`;
}
function pjConfigurarSemFonte(){
  const area = document.getElementById("pjSemFonte");
  if (!area || area.dataset.pjLigado) return;
  area.dataset.pjLigado = "1";
  area.addEventListener("click", async e => {
    const b = e.target.closest("button");
    const linha = e.target.closest("[data-id]");
    if (!b || !linha) return;
    const id = linha.dataset.id;
    if (b.dataset.pjClFonte === "afiliacao"){
      if (pjClassifAfil.has(id)) pjClassifAfil.delete(id); else pjClassifAfil.add(id);
      pjRenderSemFonte();
      return;
    }
    if (b.dataset.pjClFonte) await pjClassificar(id, { fonte: b.dataset.pjClFonte, plataforma_id: null });
    else if (b.dataset.pjClPlat) await pjClassificar(id, { fonte: "afiliacao", plataforma_id: b.dataset.pjClPlat });
  });
}
function pjSaidasSemCategoria(){
  return negocioCache.filter(n => n.tipo === "investimento" && !pjCategoriaSaidaDe(n))
    .sort((a, b) => (b.data || "").localeCompare(a.data || ""));
}
function pjRenderSemCategoria(){
  const area = document.getElementById("pjSemCategoria");
  if (!area) return;
  const lista = pjSaidasSemCategoria();
  if (!lista.length){ area.innerHTML = ""; return; }
  area.innerHTML = `
    <div class="cartao pj-classif">
      <h2>Saídas antigas sem categoria <span class="pj-nota">(${lista.length})</span></h2>
      <p class="pj-nota">Escolha a categoria de cada uma, pode ser aos poucos. Enquanto isso, elas contam como "Sem categoria" no detalhe. Este aviso some quando todas estiverem marcadas.</p>
      ${lista.map(n => `
        <div class="pj-cl-linha" data-id="${n.id}">
          <span class="pj-nota">${formatarDataCurta(n.data)}</span>
          <span class="pj-cl-desc dado-sensivel">${trabEsc(n.descricao || "—")}</span>
          <span class="pj-cl-val dado-sensivel">${formatarMoeda(Number(n.valor) || 0)}</span>
          <div class="pj-chips pj-cl-chips">${pjCategoriasOrdenadas().map(c => pjChip(`data-pj-cl-cat="${trabAttr(c.nome)}"`, trabEsc(c.nome), false)).join("")}</div>
        </div>`).join("")}
    </div>`;
}
function pjConfigurarSemCategoria(){
  const area = document.getElementById("pjSemCategoria");
  if (!area || area.dataset.pjLigado) return;
  area.dataset.pjLigado = "1";
  area.addEventListener("click", async e => {
    const b = e.target.closest("[data-pj-cl-cat]");
    const linha = e.target.closest("[data-id]");
    if (b && linha) await pjClassificar(linha.dataset.id, { categoria_saida: b.dataset.pjClCat });
  });
}
async function pjClassificar(id, campos){
  const { error } = await Auth.client.from("negocio_lancamentos").update(campos).eq("id", id);
  if (error){ alert("Não deu pra salvar agora. Tenta de novo."); return; }
  const n = negocioCache.find(x => x.id === id);
  if (n) Object.assign(n, campos);
  pjClassifAfil.delete(id);
  renderizarTudoNegocio();
}

/* ---------------------------- carregar + estilos ---------------------------- */
async function pjCarregar(){
  pjPlataformasCache = await buscarTudo("painel_negocio_plataformas");
  try { pjCategoriasSaidaCache = await buscarTudo("painel_negocio_categorias_saida"); }
  catch (e){ console.error("Categorias de saída ainda não existem:", e); }
  pjRenderForm();
}
function configurarEventosFinanceiroPj(){
  pjInjetarEstilos();
  pjConfigurarForm();
  pjConfigurarSemFonte();
  pjConfigurarSemCategoria();
  pjConfigurarPorFonte();
}

function pjInjetarEstilos(){
  if (document.getElementById("pjEstilos")) return;
  const css = `
  #pjExtraGanho{ grid-column:1/-1; flex-basis:100%; display:flex; flex-wrap:wrap; gap:10px 16px; background:var(--creme); border-radius:12px; padding:12px; }
  .pj-campo.largo{ flex-basis:100%; }
  .pj-rot{ display:block; font-size:.74rem; font-weight:600; color:var(--texto-suave); margin-bottom:6px; }
  .pj-nota{ font-size:.76rem; color:var(--texto-suave); font-weight:400; }
  .pj-chips{ display:flex; gap:6px; flex-wrap:wrap; }
  .pj-chip{ font:inherit; font-size:.8rem; padding:6px 12px; border-radius:999px; border:1px solid var(--borda); background:var(--branco); color:var(--grafite); cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
  .pj-chip.ativo{ border-color:var(--coral); background:var(--coral); color:var(--branco); }
  .pj-chip.mais{ border-style:dashed; color:var(--texto-suave); }
  .pj-logo{ width:18px; height:18px; border-radius:50%; object-fit:cover; background:#fff; flex-shrink:0; }
  .pj-nova-plat{ display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-top:8px; }
  .pj-nova-plat input{ font:inherit; font-size:.84rem; padding:7px 10px; border:1px solid var(--borda); border-radius:8px; min-width:0; flex:1 1 180px; max-width:280px; }
  .pj-fonte{ display:inline-flex; align-items:center; gap:4px; font-size:.7rem; font-weight:600; color:var(--texto-suave); border:1px solid var(--borda); border-radius:999px; padding:1px 8px; white-space:nowrap; flex-shrink:0; }
  .pj-fonte .pj-logo{ width:14px; height:14px; }
  .pj-por-fonte h3{ font-family:'Fraunces', serif; font-size:1rem; color:var(--coral); margin:0 0 8px; }
  .pj-pf-linha{ display:grid; grid-template-columns:minmax(0,1fr) auto 44px; gap:4px 10px; align-items:center; padding:8px 0; border-top:1px solid #F0EBE6; font-size:.88rem; }
  .pj-por-fonte h3 + .pj-pf-linha{ border-top:0; }
  .pj-pf-linha.zero{ color:#B5ADA5; }
  .pj-pf-linha.clicavel{ cursor:pointer; }
  .pj-pf-nome{ display:flex; align-items:center; gap:8px; min-width:0; }
  .pj-seta{ font-size:.75rem; color:var(--coral); }
  .pj-pf-val{ font-weight:600; white-space:nowrap; text-align:right; }
  .pj-pf-pct{ font-size:.78rem; color:var(--texto-suave); text-align:right; }
  .pj-pf-barra{ grid-column:1/-1; height:5px; border-radius:99px; background:#EEE8E2; overflow:hidden; }
  .pj-pf-barra i{ display:block; height:100%; background:var(--coral); border-radius:99px; }
  .pj-pf-detalhe{ background:var(--creme); border-radius:10px; padding:4px 12px; margin:2px 0 6px; }
  .pj-pf-det{ display:flex; justify-content:space-between; align-items:center; gap:10px; padding:7px 0; font-size:.84rem; border-top:1px solid #E6DED6; }
  .pj-pf-det:first-child{ border-top:0; }
  .lista-ano-negocio .pj-por-fonte{ background:var(--branco); border:1px solid var(--borda); border-radius:12px; padding:12px 14px; margin-bottom:12px; }
  #pjPorFonteGeral{ margin-top:12px; }
  [data-pj-total]{ cursor:pointer; user-select:none; }
  [data-pj-total]:hover{ outline:1px solid var(--borda); outline-offset:2px; border-radius:10px; }
  .pj-seta-total{ color:var(--coral); font-size:.8rem; margin-left:6px; }
  .pj-det-total{ border:1px solid var(--borda); border-radius:12px; padding:10px 14px; margin:0 0 14px; background:var(--branco); }
  .pj-det-total + .pj-det-total{ margin-top:-4px; }
  .linha-ano-negocio-wrap .pj-det-total{ margin:8px 0; }
  .ano-dado[data-pj-total] strong{ border-bottom:1px dotted var(--coral); }
  .pj-classif{ border-color:var(--dourado); background:#FBF6EC; margin-bottom:20px; }
  .pj-classif h2{ font-size:1.05rem; }
  .pj-cl-linha{ display:grid; grid-template-columns:44px minmax(0,1fr) auto; gap:8px 10px; align-items:center; padding:10px 0; border-top:1px solid #EADFCB; font-size:.86rem; }
  .pj-cl-desc{ min-width:0; overflow-wrap:anywhere; }
  .pj-cl-val{ font-weight:600; white-space:nowrap; }
  .pj-cl-chips, .pj-cl-afil{ grid-column:1/-1; }
  `;
  const el = document.createElement("style");
  el.id = "pjEstilos";
  el.textContent = css;
  document.head.appendChild(el);
}
