/* =========================================================================
   js/custos-trabalho.js — Custos do trabalho (compra do produto, frete, outro)

   Carregado ANTES do script principal do painel.html (script comum, como
   js/trabalhos.js). Nomes novos começam com "ctb"/"CTB_".

   - Janela do trabalho: seção "💸 Custos" logo antes do Pagamento, com
     "Teve custo neste trabalho?" Sim/Não (ela marca; nada é marcado sozinho),
     os custos (tipo, descrição, valor, data, comprovante) e o resumo
     Valor / Custos / Lucro real.
   - Cada custo vira uma SAÍDA no Financeiro PJ (negocio_lancamentos,
     tipo "investimento", categoria "custo_trabalho", trabalho_id), na data do
     custo. Editou/apagou aqui, o Financeiro acompanha. A entrada do trabalho
     continua sendo o valor cheio.
   - Lista de trabalhos: dica com o lucro real no valor + "lucro real" no resumo.
   - Tabela painel_ugc_custos (custos_trabalho.sql). Comprovantes no bucket
     privado documentos-juridicos (pasta comprovantes-custos/).
   ========================================================================= */

let ctbCache = [];               // painel_ugc_custos
let ctbFormAberto = null;        // { trabalhoId, custoId|null } enquanto o formulário está aberto
let ctbComprovanteNovo = null;   // { url, nome } enviado no formulário aberto

const CTB_TIPOS = [["produto", "Compra do produto"], ["frete", "Frete"], ["outro", "Outro"]];
const CTB_CATEGORIA = "custo_trabalho";

/* ---------------------------- contas ---------------------------- */
function ctbNomeTipo(tipo){ return (CTB_TIPOS.find(([k]) => k === tipo) || CTB_TIPOS[2])[1]; }
function ctbCustosDo(trabalhoId){
  return ctbCache.filter(c => c.trabalho_id === trabalhoId)
    .sort((a, b) => (a.data || "").localeCompare(b.data || "") || (a.created_at || "").localeCompare(b.created_at || ""));
}
function ctbTotal(t){
  if (!t || t.teve_custo === false) return 0;
  return Math.round(ctbCustosDo(t.id).reduce((s, c) => s + (Number(c.valor) || 0), 0) * 100) / 100;
}
function ctbTemCusto(t){ return ctbTotal(t) > 0; }
function ctbLucro(t){ return Math.round(((Number(t.valor) || 0) - ctbTotal(t)) * 100) / 100; }
function ctbMarcaCurta(t){
  const c = trabCliente(t);
  const nome = (c && c.nome_marca) || t.marca || "";
  // "BEIERSDORF - NIVEA" -> "NIVEA" (fica mais curto no Financeiro)
  const partes = nome.split(" - ");
  return (partes[partes.length - 1] || nome).trim();
}
function ctbDescricaoLancamento(t, custo){ return `${ctbNomeTipo(custo.tipo)} · ${ctbMarcaCurta(t)}`; }

/* ---------------------------- Lista de trabalhos ---------------------------- */
// Valor da linha com a dica do lucro real (passar o mouse; no celular, tocar).
function ctbValorListaHtml(t){
  const total = ctbTotal(t);
  const dica = total > 0
    ? `Custos: ${formatarMoeda(total)}<br><strong>Lucro real: ${formatarMoeda(ctbLucro(t))}</strong>`
    : (t.teve_custo === false ? "Sem custos neste trabalho" : "Sem custos cadastrados");
  return `<span class="ctb-valor" data-ctb-dica tabindex="-1">${trabMoeda(t.valor)}<span class="ctb-dica">${dica}</span></span>`;
}
// Pedaço do resumo do topo: lucro real de TODOS os trabalhos da lista
// (valor total menos todos os custos). Sem nenhum custo na lista, não mostra nada.
function ctbResumoListaHtml(lista){
  const custos = Math.round(lista.reduce((s, t) => s + ctbTotal(t), 0) * 100) / 100;
  if (!(custos > 0)) return "";
  const valor = lista.reduce((s, t) => s + (Number(t.valor) || 0), 0);
  const lucro = Math.round((valor - custos) * 100) / 100;
  return `lucro real <strong class="dado-sensivel">${formatarMoeda(lucro)}</strong> <span class="ctb-nota dado-sensivel">(${formatarMoeda(custos)} em custos)</span>`;
}

/* ---------------------------- Janela do trabalho ---------------------------- */
function ctbSecaoHtml(t){
  const teve = t.teve_custo;
  const custos = ctbCustosDo(t.id);
  const aberto = ctbFormAberto && ctbFormAberto.trabalhoId === t.id;
  const total = ctbTotal(t);

  const linhas = custos.map(c => `
    <div class="ctb-custo" data-ctb-id="${c.id}">
      <span class="ctb-tipo">${ctbNomeTipo(c.tipo)}</span>
      <span class="ctb-desc">${trabEsc(c.descricao || "—")}</span>
      <span class="ctb-val dado-sensivel">${formatarMoeda(Number(c.valor) || 0)}</span>
      <span class="ctb-data">${c.data ? formatarDataCurta(c.data) : ""}</span>
      <span class="ctb-acoes">
        ${c.comprovante_url ? `<button type="button" class="trab-botao-fino" data-ctb-comprovante="${c.id}">Comprovante</button>` : ""}
        <button type="button" class="trab-link" data-ctb-editar="${c.id}">Editar</button>
        <button type="button" class="trab-link" data-ctb-apagar="${c.id}">Apagar</button>
      </span>
    </div>`).join("");

  const editando = aberto && ctbFormAberto.custoId ? custos.find(c => c.id === ctbFormAberto.custoId) : null;
  const comp = ctbComprovanteNovo || (editando && editando.comprovante_url ? { url: editando.comprovante_url, nome: editando.comprovante_nome } : null);
  const form = aberto ? `
    <div class="ctb-form">
      <label><span class="ctb-rot">Tipo</span>
        <select id="ctbCampoTipo">${CTB_TIPOS.map(([k, n]) => `<option value="${k}"${(editando ? editando.tipo : "produto") === k ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      <label><span class="ctb-rot">Valor (R$)</span>
        <input id="ctbCampoValor" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0,00" value="${editando ? Number(editando.valor) : ""}"></label>
      <label class="largo"><span class="ctb-rot">Descrição</span>
        <input id="ctbCampoDesc" type="text" maxlength="200" placeholder="Ex: Vitamina C Nivea — loja X" value="${editando ? trabAttr(editando.descricao || "") : ""}"></label>
      <label><span class="ctb-rot">Data</span>
        <input id="ctbCampoData" type="date" value="${editando ? editando.data : trabHojeISO()}"></label>
      <div><span class="ctb-rot">Comprovante (opcional)</span>
        ${comp ? `<span class="ctb-comp-nome">${trabEsc(comp.nome || "arquivo")}</span> <button type="button" class="trab-link" data-ctb-tirar-comp>Tirar</button>`
               : `<input id="ctbCampoComprovante" type="file" accept="image/*,application/pdf">`}
      </div>
      <div class="largo ctb-form-botoes">
        <button type="button" class="trab-link" data-ctb-cancelar>Cancelar</button>
        <button type="button" class="trab-botao-fino" data-ctb-salvar>${editando ? "Salvar alterações" : "Salvar custo"}</button>
      </div>
    </div>` : "";

  const area = teve === true ? `
    <div class="ctb-lista">${linhas || `<p class="ctb-nota">Nenhum custo ainda.</p>`}</div>
    ${aberto ? form : `<button type="button" class="ugc-linha-add ctb-add" data-ctb-novo>+ adicionar custo</button>`}
    <div class="ctb-resumo">
      <span class="r">Valor do trabalho</span><span class="v dado-sensivel">${formatarMoeda(Number(t.valor) || 0)}</span>
      <span class="r">Custos</span><span class="v dado-sensivel">− ${formatarMoeda(total)}</span>
      <div class="ctb-lucro"><span>Lucro real</span><strong class="dado-sensivel">${formatarMoeda(ctbLucro(t))}</strong></div>
    </div>
    <p class="ctb-nota">Cada custo vira uma <strong>saída</strong> no Financeiro PJ ("Custo de trabalho"), na data do custo. Editou ou apagou aqui, o Financeiro acompanha.</p>` : "";

  return `
    <div class="trab-secao ctb-secao">
      <h3>💸 Custos</h3>
      <span class="ctb-rot">Teve custo neste trabalho?</span>
      <div class="ctb-toggle">
        <button type="button" class="${teve === true ? "ativo" : ""}" data-ctb-teve="sim">Sim</button>
        <button type="button" class="${teve === false ? "ativo" : ""}" data-ctb-teve="nao">Não</button>
      </div>
      ${area}
    </div>`;
}

function ctbLigarEventosJanela(caixa, t){
  const on = (sel, fn) => caixa.querySelectorAll(sel).forEach(b => b.addEventListener("click", () => fn(b)));
  on("[data-ctb-teve]", b => ctbMarcarTeve(t.id, b.dataset.ctbTeve === "sim"));
  on("[data-ctb-novo]", () => { ctbFormAberto = { trabalhoId: t.id, custoId: null }; ctbComprovanteNovo = null; trabRenderJanela(); });
  on("[data-ctb-editar]", b => { ctbFormAberto = { trabalhoId: t.id, custoId: b.dataset.ctbEditar }; ctbComprovanteNovo = null; trabRenderJanela(); });
  on("[data-ctb-cancelar]", () => { ctbDescartarComprovanteNovo(); ctbFormAberto = null; trabRenderJanela(); });
  on("[data-ctb-apagar]", b => ctbApagar(b.dataset.ctbApagar));
  on("[data-ctb-comprovante]", b => { const c = ctbCache.find(x => x.id === b.dataset.ctbComprovante); if (c) abrirArquivoJuridico(c.comprovante_url); });
  on("[data-ctb-salvar]", b => ctbSalvar(t, b));
  on("[data-ctb-tirar-comp]", () => {
    ctbDescartarComprovanteNovo();
    if (ctbFormAberto && ctbFormAberto.custoId) ctbFormAberto.tirarComprovante = true;
    ctbComprovanteNovo = null;
    // Re-render mostrando o campo de arquivo de novo
    const c = ctbFormAberto && ctbFormAberto.custoId ? ctbCache.find(x => x.id === ctbFormAberto.custoId) : null;
    if (c) c._compEscondido = { url: c.comprovante_url, nome: c.comprovante_nome };
    if (c){ c.comprovante_url = null; c.comprovante_nome = null; }
    trabRenderJanela();
  });
  const arq = caixa.querySelector("#ctbCampoComprovante");
  if (arq) arq.addEventListener("change", async () => {
    const file = arq.files && arq.files[0];
    if (!file) return;
    arq.disabled = true;
    const enviado = await enviarArquivoJuridico(file, "comprovantes-custos");
    arq.disabled = false;
    if (!enviado) return;
    // Guarda o que já foi digitado antes de redesenhar
    const rascunho = ctbLerCampos(caixa);
    ctbComprovanteNovo = enviado;
    trabRenderJanela();
    ctbPreencherCampos(document.getElementById("trabJanelaConteudo"), rascunho);
  });
}

function ctbLerCampos(caixa){
  const v = id => (caixa.querySelector("#" + id) || {}).value;
  return { tipo: v("ctbCampoTipo"), valor: v("ctbCampoValor"), descricao: v("ctbCampoDesc"), data: v("ctbCampoData") };
}
function ctbPreencherCampos(caixa, r){
  if (!caixa || !r) return;
  const p = (id, val) => { const el = caixa.querySelector("#" + id); if (el && val != null) el.value = val; };
  p("ctbCampoTipo", r.tipo); p("ctbCampoValor", r.valor); p("ctbCampoDesc", r.descricao); p("ctbCampoData", r.data);
}
function ctbDescartarComprovanteNovo(){
  // Arquivo enviado no formulário mas não salvo: apaga do bucket pra não sobrar lixo
  if (ctbComprovanteNovo && ctbComprovanteNovo.url) Auth.client.storage.from("documentos-juridicos").remove([ctbComprovanteNovo.url]);
  ctbComprovanteNovo = null;
  // Se ela tinha tirado o comprovante de um custo e cancelou, devolve
  ctbCache.forEach(c => { if (c._compEscondido){ c.comprovante_url = c._compEscondido.url; c.comprovante_nome = c._compEscondido.nome; delete c._compEscondido; } });
}

/* ---------------------------- gravar ---------------------------- */
async function ctbMarcarTeve(trabalhoId, sim){
  const t = ugcCache.find(x => x.id === trabalhoId);
  if (!t || t.teve_custo === sim) return;
  const custos = ctbCustosDo(trabalhoId);
  if (!sim && custos.length){
    if (!confirm(`Esse trabalho tem ${trabPlural(custos.length, "custo cadastrado", "custos cadastrados")}. Marcar "Não" apaga ${custos.length === 1 ? "ele" : "eles"} e ${custos.length === 1 ? "a saída" : "as saídas"} no Financeiro PJ. Continuar?`)) return;
    for (const c of custos){ if (!(await ctbApagarUm(c))) { alert("Não deu pra apagar os custos agora. Tenta de novo."); return; } }
  }
  if (!sim){ ctbDescartarComprovanteNovo(); ctbFormAberto = null; }
  if (sim && !custos.length){ ctbFormAberto = { trabalhoId, custoId: null }; ctbComprovanteNovo = null; }
  const ok = await atualizarTrabalhoUgc(trabalhoId, { teve_custo: sim });
  if (!ok) alert("Não deu pra salvar agora. Tenta de novo.");
  renderizarUgcCreator();
  renderizarTudoNegocio();
}

async function ctbSalvar(t, botao){
  const caixa = document.getElementById("trabJanelaConteudo");
  const r = ctbLerCampos(caixa);
  const valor = Math.round(parseFloat(String(r.valor || "").replace(",", ".")) * 100) / 100;
  if (!(valor > 0)){ alert("Coloque o valor do custo."); return; }
  if (!r.data){ alert("Coloque a data do custo."); return; }
  const editando = ctbFormAberto && ctbFormAberto.custoId ? ctbCache.find(c => c.id === ctbFormAberto.custoId) : null;
  const custo = {
    trabalho_id: t.id,
    tipo: r.tipo || "produto",
    descricao: (r.descricao || "").trim() || null,
    valor,
    data: r.data,
    comprovante_url: ctbComprovanteNovo ? ctbComprovanteNovo.url : (editando ? editando.comprovante_url : null),
    comprovante_nome: ctbComprovanteNovo ? ctbComprovanteNovo.nome : (editando ? editando.comprovante_nome : null)
  };
  const lanc = { descricao: ctbDescricaoLancamento(t, custo), tipo: "investimento", data: custo.data, valor, recebido: true, categoria: CTB_CATEGORIA, trabalho_id: t.id };

  botao.disabled = true; botao.textContent = "Salvando...";
  const falhou = (msg, erro) => { console.error(msg, erro); alert("Não deu pra salvar o custo agora. Tenta de novo."); botao.disabled = false; botao.textContent = editando ? "Salvar alterações" : "Salvar custo"; };

  if (editando){
    // Saída no Financeiro: atualiza (ou recria, se tiver sumido)
    let lancId = editando.negocio_lancamento_id;
    if (lancId && negocioCache.some(n => n.id === lancId)){
      const { error } = await Auth.client.from("negocio_lancamentos").update(lanc).eq("id", lancId);
      if (error) return falhou("Erro ao atualizar saída do custo:", error);
      Object.assign(negocioCache.find(n => n.id === lancId), lanc);
    } else {
      const { data, error } = await Auth.client.from("negocio_lancamentos").insert(lanc).select();
      if (error) return falhou("Erro ao criar saída do custo:", error);
      negocioCache = negocioCache.concat(data); lancId = data[0].id;
    }
    custo.negocio_lancamento_id = lancId;
    const antigoComp = editando._compEscondido && editando._compEscondido.url !== custo.comprovante_url ? editando._compEscondido.url : null;
    const { error } = await Auth.client.from("painel_ugc_custos").update(custo).eq("id", editando.id);
    if (error) return falhou("Erro ao atualizar custo:", error);
    delete editando._compEscondido;
    Object.assign(editando, custo);
    if (antigoComp) Auth.client.storage.from("documentos-juridicos").remove([antigoComp]);
  } else {
    const { data: lancs, error: erroL } = await Auth.client.from("negocio_lancamentos").insert(lanc).select();
    if (erroL) return falhou("Erro ao criar saída do custo:", erroL);
    negocioCache = negocioCache.concat(lancs);
    custo.negocio_lancamento_id = lancs[0].id;
    const { data, error } = await Auth.client.from("painel_ugc_custos").insert(custo).select();
    if (error){
      // Desfaz a saída pra não ficar solta no Financeiro
      await Auth.client.from("negocio_lancamentos").delete().eq("id", lancs[0].id);
      negocioCache = negocioCache.filter(n => n.id !== lancs[0].id);
      return falhou("Erro ao criar custo:", error);
    }
    ctbCache = ctbCache.concat(data);
  }
  ctbComprovanteNovo = null;
  ctbFormAberto = null;
  renderizarUgcCreator();
  renderizarTudoNegocio();
}

// Apaga um custo + a saída dele no Financeiro + o comprovante. Devolve true/false.
async function ctbApagarUm(c){
  const { error } = await Auth.client.from("painel_ugc_custos").delete().eq("id", c.id);
  if (error){ console.error("Erro ao apagar custo:", error); return false; }
  ctbCache = ctbCache.filter(x => x.id !== c.id);
  if (c.negocio_lancamento_id){
    const { error: erroL } = await Auth.client.from("negocio_lancamentos").delete().eq("id", c.negocio_lancamento_id);
    if (!erroL) negocioCache = negocioCache.filter(n => n.id !== c.negocio_lancamento_id);
    else console.error("Erro ao apagar saída do custo:", erroL);
  }
  if (c.comprovante_url) Auth.client.storage.from("documentos-juridicos").remove([c.comprovante_url]);
  return true;
}
async function ctbApagar(id){
  const c = ctbCache.find(x => x.id === id);
  if (!c) return;
  if (!confirm("Apagar esse custo? A saída no Financeiro PJ também sai.")) return;
  if (!(await ctbApagarUm(c))){ alert("Não deu pra apagar agora. Tenta de novo."); return; }
  if (ctbFormAberto && ctbFormAberto.custoId === id) ctbFormAberto = null;
  renderizarUgcCreator();
  renderizarTudoNegocio();
}

// Trabalho removido: o banco já apaga custos e saídas (on delete cascade); aqui limpa a memória e os comprovantes.
function ctbAoRemoverTrabalho(trabalhoId){
  ctbCustosDo(trabalhoId).forEach(c => { if (c.comprovante_url) Auth.client.storage.from("documentos-juridicos").remove([c.comprovante_url]); });
  ctbCache = ctbCache.filter(c => c.trabalho_id !== trabalhoId);
  negocioCache = negocioCache.filter(n => n.trabalho_id !== trabalhoId || n.categoria !== CTB_CATEGORIA);
}

/* ---------------------------- Financeiro PJ ---------------------------- */
function ctbEhCustoTrabalho(n){ return n && n.categoria === CTB_CATEGORIA; }
// Etiqueta + linha de baixo (descrição do custo e atalho pro trabalho)
function ctbLinhaFinanceiroExtra(n){
  if (!ctbEhCustoTrabalho(n)) return { etiqueta: "", detalhe: "" };
  const c = ctbCache.find(x => x.negocio_lancamento_id === n.id);
  const existe = n.trabalho_id && ugcCache.some(t => t.id === n.trabalho_id);
  return {
    etiqueta: `<span class="ctb-cat-saida">Custo de trabalho</span>`,
    detalhe: `<span class="ctb-fin-detalhe">${c && c.descricao ? trabEsc(c.descricao) + " · " : ""}${existe ? `<button type="button" class="trab-link" data-ctb-abrir-trabalho="${n.trabalho_id}">abrir o trabalho</button>` : ""}</span>`
  };
}
function ctbAbrirTrabalhoDoFinanceiro(trabalhoId){
  trocarAba("ugc-creator");
  trabAbrir(trabalhoId);
}

// Caixa do mês: linha pequena embaixo do saldo quando, no mês, tem custo de trabalho
// que a marca ainda não pagou. O saldo em si NÃO muda (é o que bate com o extrato).
// Regras (aprovadas 28/11): custos lançados no mês + trabalho ainda não "Pago";
// "vão pagar" = quanto falta receber desses trabalhos (50% pago = só a metade);
// "previsto até" = vencimento mais distante entre eles (some se nenhum tiver).
function ctbCaixaPendenteHtml(lancamentosDoMes){
  const porTrabalho = new Map();
  let investido = 0;
  (lancamentosDoMes || []).forEach(n => {
    if (!ctbEhCustoTrabalho(n) || !n.trabalho_id) return;
    const t = ugcCache.find(x => x.id === n.trabalho_id);
    if (!t || trabSituacao(t) === "pago") return;
    investido += Number(n.valor) || 0;
    porTrabalho.set(t.id, t);
  });
  if (!porTrabalho.size || investido <= 0) return "";
  const trabalhos = [...porTrabalho.values()];
  const vaoPagar = trabalhos.reduce((s, t) => s + trabFaltaReceber(t), 0);
  const vencs = trabalhos.map(t => t.data_pagamento_prevista).filter(Boolean).sort();
  const previsto = vencs.length ? ` (previsto até ${formatarDataCurta(String(vencs[vencs.length - 1]).slice(0, 10))})` : "";
  return `<p class="ctb-caixa-pendente"><strong class="dado-sensivel">${formatarMoeda(Math.round(investido * 100) / 100)}</strong> investidos em trabalhos que ainda vão pagar <strong class="dado-sensivel">${formatarMoeda(Math.round(vaoPagar * 100) / 100)}</strong>${previsto}. <button type="button" data-ctb-ver-a-receber>ver trabalhos</button></p>`;
}
// "ver trabalhos": abre Trabalhos → Lista só com trabalhos com custo e pagamento a receber
function ctbVerTrabalhosAReceber(){
  trocarAba("ugc-creator");
  trabEstado.vista = "lista";
  trabEstado.abertoId = null;
  const f = trabFiltrosVazios();
  f.pags = new Set(["pendente", "parcial"]);
  f.comCustoAReceber = true;
  trabEstado.filtros = f;
  const busca = document.getElementById("trabBusca");
  if (busca) busca.value = "";
  renderizarUgcCreator();
}

/* ---------------------------- carregar + estilos ---------------------------- */
async function ctbCarregar(){
  ctbCache = await buscarTudo("painel_ugc_custos");
}

function ctbInjetarEstilos(){
  if (document.getElementById("ctbEstilos")) return;
  const css = `
  .ctb-rot{ display:block; font-size:.78rem; font-weight:600; color:var(--texto-suave); margin-bottom:6px; }
  .ctb-nota{ font-size:.76rem; color:var(--texto-suave); margin:8px 0 0; }
  .ctb-toggle{ display:flex; gap:6px; max-width:240px; }
  .ctb-toggle button{ flex:1; font:inherit; font-size:.82rem; font-weight:600; padding:7px; border-radius:10px; background:var(--creme); border:1px solid var(--borda); color:var(--texto-suave); cursor:pointer; }
  .ctb-toggle button.ativo{ background:var(--coral); border-color:var(--coral); color:var(--branco); }
  .ctb-lista{ margin-top:10px; }
  .ctb-custo{ display:grid; grid-template-columns:auto minmax(0,1fr) auto; grid-template-areas:"tipo desc val" "tipo data acoes"; gap:4px 12px; align-items:center; padding:9px 0; border-bottom:1px solid #F0EBE6; font-size:.86rem; }
  .ctb-tipo{ grid-area:tipo; align-self:start; } .ctb-desc{ grid-area:desc; } .ctb-val{ grid-area:val; justify-self:end; }
  .ctb-data{ grid-area:data; } .ctb-acoes{ grid-area:acoes; }
  .ctb-tipo{ font-size:.72rem; font-weight:700; color:var(--texto-suave); border:1px solid var(--borda); border-radius:999px; padding:2px 8px; justify-self:start; white-space:nowrap; }
  .ctb-desc{ min-width:0; overflow-wrap:anywhere; }
  .ctb-val{ font-weight:600; white-space:nowrap; }
  .ctb-data{ font-size:.78rem; color:var(--texto-suave); }
  .ctb-acoes{ display:flex; gap:8px; align-items:center; justify-content:flex-end; flex-wrap:wrap; }
  .ctb-add{ margin-top:10px; }
  .ctb-form{ display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:10px; background:var(--creme); border-radius:12px; padding:12px; }
  .ctb-form .largo{ grid-column:1/-1; }
  .ctb-form label{ display:block; }
  .ctb-form input[type=text], .ctb-form input[type=number], .ctb-form input[type=date], .ctb-form select{ width:100%; box-sizing:border-box; font:inherit; font-size:.86rem; padding:8px 10px; border:1px solid var(--borda); border-radius:8px; background:var(--branco); }
  .ctb-form input[type=file]{ font-size:.78rem; max-width:100%; }
  .ctb-comp-nome{ font-size:.82rem; overflow-wrap:anywhere; }
  .ctb-form-botoes{ display:flex; gap:12px; justify-content:flex-end; align-items:center; }
  .ctb-resumo{ display:grid; grid-template-columns:1fr auto; gap:6px 14px; margin-top:14px; font-size:.9rem; max-width:340px; }
  .ctb-resumo .r{ color:var(--texto-suave); }
  .ctb-resumo .v{ text-align:right; white-space:nowrap; }
  .ctb-lucro{ grid-column:1/-1; display:flex; justify-content:space-between; align-items:center; background:#E8F3EC; border:1px solid var(--verde); border-radius:10px; padding:10px 12px; margin-top:4px; }
  .ctb-lucro strong{ font-family:'Fraunces', serif; font-size:1.2rem; color:var(--verde); }
  .ctb-valor{ position:relative; cursor:help; border-bottom:1px dotted var(--texto-suave); }
  .ctb-dica{ position:absolute; left:0; bottom:calc(100% + 6px); background:#1A1A1A; color:#fff; font-size:.76rem; font-weight:500; border-radius:8px; padding:7px 10px; white-space:nowrap; display:none; z-index:30; line-height:1.5; text-align:left; }
  .ctb-valor:hover .ctb-dica, .ctb-valor.mostrar .ctb-dica{ display:block; }
  .ctb-cat-saida{ display:inline-block; font-size:.68rem; font-weight:700; color:var(--vermelho); border:1px solid var(--vermelho); border-radius:999px; padding:1px 8px; white-space:nowrap; flex-shrink:0; }
  .ctb-fin-detalhe{ display:block; font-size:.76rem; color:var(--texto-suave); margin-top:2px; }
  .ctb-fin-detalhe .trab-link{ padding:0; font-size:.76rem; }
  .ctb-caixa-pendente{ margin:12px auto 0; max-width:440px; font-size:.8rem; line-height:1.5; color:var(--texto-suave); border-top:1px dashed var(--borda); padding-top:10px; }
  .ctb-caixa-pendente strong{ color:var(--grafite); font-weight:600; }
  .ctb-caixa-pendente button{ font:inherit; color:var(--coral); background:none; border:0; padding:0; text-decoration:underline; cursor:pointer; font-weight:600; white-space:nowrap; }
  @media (max-width:640px){
    .ctb-custo{ grid-template-columns:minmax(0,1fr) auto; grid-template-areas:"tipo val" "desc desc" "data acoes"; row-gap:6px; }
    .ctb-form{ grid-template-columns:1fr; }
    .ctb-resumo{ max-width:none; }
    .trab-linha .ctb-dica{ left:auto; right:0; }
  }`;
  const el = document.createElement("style");
  el.id = "ctbEstilos";
  el.textContent = css;
  document.head.appendChild(el);
}
