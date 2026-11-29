/* =========================================================================
   js/assinaturas.js — Financeiro PJ > Assinaturas (gastos recorrentes)

   Carregado ANTES do script principal do painel.html (script comum, como
   js/trabalhos.js). Nomes novos começam com "asn"/"ASN_".

   - Sub-aba "Assinaturas": resumo (gasto por mês com as ativas, anual
     dividida por 12; estimativa por ano), lista, cadastro/edição, cancelar
     (com data) e histórico "Ver canceladas".
   - Saídas automáticas: quem lança é o BANCO (public.processar_assinaturas,
     robô das 7h, assinaturas.sql). Mensal: todo dia de cobrança, até cancelar.
     Anual: só quando ela clica "Renovei" (aviso 7 dias antes e no dia, no
     celular e aqui no painel). Nada retroativo.
   - "Valor varia (dólar)": a saída vem com "confirmar valor"; ela corrige pela
     fatura e esse passa a ser o valor dos próximos meses.
   - Saídas de assinatura não têm × no Financeiro: corrige por "confirmar
     valor" ou Editar, e pra parar cancela a assinatura.
   ========================================================================= */

let asnCache = [];               // painel_assinaturas
let asnCategoriasCache = [];     // painel_assinaturas_categorias
const asnEstado = { editandoId: null, criando: false, cancelando: false, verCanceladas: false, novaCategoria: false, form: null };
let asnConfirmandoId = null;     // lançamento com a caixinha "confirmar valor" aberta

const ASN_CATEGORIA = "assinatura";

/* ---------------------------- datas ---------------------------- */
function asnISO(d){ return formatarDataISO(d); }
function asnData(iso){ const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number); return new Date(a, m - 1, d); }
function asnHoje(){ const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
// Dia da cobrança no mês (dia 31 em mês curto cai no último dia)
function asnDataNoMes(ano, mes0, dia){
  const ultimo = new Date(ano, mes0 + 1, 0).getDate();
  return new Date(ano, mes0, Math.min(dia, ultimo));
}
function asnMaisUmAno(iso){
  const d = asnData(iso);
  return asnISO(asnDataNoMes(d.getFullYear() + 1, d.getMonth(), d.getDate()));
}
// Primeira cobrança a partir de hoje (nada retroativo)
function asnProximaInicial(freq, dataInicioISO, dia){
  const hoje = asnHoje();
  const inicio = asnData(dataInicioISO);
  if (freq === "anual"){
    let d = inicio;
    while (d < hoje) d = asnDataNoMes(d.getFullYear() + 1, inicio.getMonth(), inicio.getDate());
    return asnISO(d);
  }
  const base = inicio > hoje ? inicio : hoje;
  let d = asnDataNoMes(base.getFullYear(), base.getMonth(), dia);
  if (d < base) d = asnDataNoMes(base.getFullYear(), base.getMonth() + 1, dia);
  return asnISO(d);
}
function asnDdmm(iso){ return iso ? formatarDataCurta(String(iso).slice(0, 10)) : "—"; }
function asnDdmmaaaa(iso){ if (!iso) return "—"; const [a, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}/${a}`; }

/* ---------------------------- contas ---------------------------- */
function asnAtivas(){ return asnCache.filter(a => a.status === "ativa"); }
function asnGastoMensal(a){ return a.frequencia === "anual" ? (Number(a.valor) || 0) / 12 : (Number(a.valor) || 0); }
function asnEhSaida(n){ return n && n.categoria === ASN_CATEGORIA; }

/* ---------------------------- sub-aba ---------------------------- */
function renderizarAssinaturas(){
  const area = document.getElementById("asnArea");
  if (!area) return;
  const ativas = asnAtivas().sort((a, b) => (a.proxima_cobranca || "").localeCompare(b.proxima_cobranca || ""));
  const canceladas = asnCache.filter(a => a.status === "cancelada").sort((a, b) => (b.cancelada_em || "").localeCompare(a.cancelada_em || ""));
  const porMes = Math.round(ativas.reduce((s, a) => s + asnGastoMensal(a), 0) * 100) / 100;
  const porAno = Math.round(ativas.reduce((s, a) => s + (a.frequencia === "anual" ? Number(a.valor) || 0 : (Number(a.valor) || 0) * 12), 0) * 100) / 100;
  const linha = (a) => `
    <div class="asn-linha${a.status === "cancelada" ? " cancelada" : ""}">
      <span class="asn-nome"><strong>${trabEsc(a.nome)}</strong><span class="asn-cat">${trabEsc(a.categoria || "—")}${a.valor_varia ? ` · <span class="asn-tag usd">valor varia (US$)</span>` : ""}</span></span>
      <span class="asn-val dado-sensivel">${formatarMoeda(Number(a.valor) || 0)}</span>
      <span class="asn-freq">${a.frequencia === "anual" ? "Anual" : "Mensal"}</span>
      <span class="asn-prox">${a.status === "cancelada" ? `cancelada em ${asnDdmm(a.cancelada_em)}` : a.frequencia === "anual" ? asnDdmmaaaa(a.proxima_cobranca) : `dia ${String(a.dia_cobranca).padStart(2, "0")} · ${asnDdmm(a.proxima_cobranca)}`}</span>
      <span class="asn-status"><span class="asn-tag ${a.status === "ativa" ? "ativa" : "cancelada"}">${a.status === "ativa" ? "Ativa" : "Cancelada"}</span></span>
      <span class="asn-menu">${a.status === "ativa" ? `<button type="button" class="trab-link" data-asn-editar="${a.id}">Editar</button>` : ""}</span>
    </div>`;
  const formAberto = asnEstado.criando || asnEstado.editandoId;
  area.innerHTML = `
    <div class="cartao">
      <div class="asn-totais">
        <div class="asn-tot">Gasto por mês (ativas)<strong class="dado-sensivel">${formatarMoeda(porMes)}</strong></div>
        <div class="asn-tot">Estimativa por ano<strong class="dado-sensivel">${formatarMoeda(porAno)}</strong></div>
        <div class="asn-tot">Ativas<strong>${ativas.length}</strong></div>
      </div>
      ${formAberto ? asnFormHtml() : `
      <div class="asn-topo"><h2>Minhas assinaturas</h2><button type="button" class="trab-botao-fino" data-asn-nova>+ nova assinatura</button></div>
      ${ativas.length ? `<div class="asn-cab"><span>Nome</span><span>Valor</span><span>Frequência</span><span>Próxima cobrança</span><span>Status</span><span></span></div>${ativas.map(linha).join("")}`
                      : `<p class="asn-nota">Nenhuma assinatura ativa. Cadastre as suas em "+ nova assinatura" — nada é lançado pra trás.</p>`}
      ${canceladas.length ? `<p class="asn-ver-canc"><button type="button" class="trab-link" data-asn-ver-canceladas>${asnEstado.verCanceladas ? "Esconder canceladas" : `Ver canceladas (${canceladas.length})`}</button></p>
        ${asnEstado.verCanceladas ? canceladas.map(linha).join("") : ""}` : ""}
      `}
    </div>`;
}

function asnFormHtml(){
  const a = asnEstado.editandoId ? asnCache.find(x => x.id === asnEstado.editandoId) : null;
  const f = asnEstado.form || (asnEstado.form = a
    ? { nome: a.nome, categoria: a.categoria, valor: a.valor, frequencia: a.frequencia, data_inicio: a.data_inicio, dia: a.dia_cobranca || asnData(a.data_inicio).getDate(), valor_varia: a.valor_varia, observacao: a.observacao || "" }
    : { nome: "", categoria: null, valor: "", frequencia: "mensal", data_inicio: asnISO(asnHoje()), dia: asnHoje().getDate(), valor_varia: false, observacao: "" });
  const chip = (attr, txt, ativo, extra) => `<button type="button" class="pj-chip${ativo ? " ativo" : ""}${extra ? " " + extra : ""}" ${attr}>${txt}</button>`;
  const cats = asnCategoriasCache.slice().sort((x, y) => (x.created_at || "").localeCompare(y.created_at || ""));
  return `
    <h2>${a ? `Editar ${trabEsc(a.nome)}` : "Nova assinatura"}</h2>
    <div class="asn-form">
      <label><span class="asn-rot">Nome</span><input type="text" id="asnNome" maxlength="60" placeholder="Ex.: Claude, CapCut" value="${trabAttr(f.nome || "")}"></label>
      <label><span class="asn-rot">Valor (R$)</span><input type="number" id="asnValor" step="0.01" min="0" inputmode="decimal" placeholder="0,00" value="${f.valor === "" ? "" : Number(f.valor)}">
        ${a ? `<span class="asn-ajuda">Mudou o preço? Vale dos próximos lançamentos em diante; os antigos não mudam.</span>` : ""}</label>
      <div class="largo"><span class="asn-rot">Categoria</span>
        <div class="pj-chips">${cats.map(c => chip(`data-asn-cat="${trabAttr(c.nome)}"`, trabEsc(c.nome), f.categoria === c.nome)).join("")}
          ${asnEstado.novaCategoria ? "" : chip("data-asn-cat-mais", "+ adicionar", false, "mais")}</div>
        ${asnEstado.novaCategoria ? `<div class="pj-nova-plat"><input type="text" id="asnNovaCat" maxlength="40" placeholder="Nome da categoria">${chip("data-asn-cat-salvar", "Adicionar", true)}<button type="button" class="trab-link" data-asn-cat-cancelar>Cancelar</button></div>` : ""}
      </div>
      <div class="largo"><span class="asn-rot">Frequência</span>
        <div class="pj-chips">${chip('data-asn-freq="mensal"', "Mensal", f.frequencia === "mensal")}${chip('data-asn-freq="anual"', "Anual (pago de uma vez)", f.frequencia === "anual")}</div>
        <span class="asn-ajuda">${f.frequencia === "mensal" ? "Cobra todo mês até você cancelar. Vale também pra plano anual cobrado mês a mês." : "Cobra uma vez por ano, na data da cobrança. 7 dias antes o painel pergunta se você vai renovar."}</span>
      </div>
      <label><span class="asn-rot">Data de início / primeira cobrança</span><input type="date" id="asnInicio" value="${f.data_inicio}"></label>
      ${f.frequencia === "mensal" ? `<label><span class="asn-rot">Dia da cobrança</span><input type="number" id="asnDia" min="1" max="31" value="${f.dia}"><span class="asn-ajuda">Em mês mais curto (ex.: dia 31 em fevereiro), cai no último dia.</span></label>` : "<div></div>"}
      <label class="largo asn-check"><input type="checkbox" id="asnVaria"${f.valor_varia ? " checked" : ""}> <span><strong>Valor varia (cobrado em dólar)</strong><br><span class="asn-ajuda">O lançamento do mês sai com o último valor e a etiqueta "confirmar valor" pra você corrigir pela fatura.</span></span></label>
      <label class="largo"><span class="asn-rot">Observação (opcional)</span><input type="text" id="asnObs" maxlength="200" placeholder="Ex.: plano Max, cartão final 1234" value="${trabAttr(f.observacao || "")}"></label>
      ${a && asnEstado.cancelando ? `
      <div class="largo asn-cancelar-box">
        <strong>Cancelar ${trabEsc(a.nome)}?</strong>
        <p class="asn-nota">As saídas já lançadas continuam no Financeiro PJ. Nenhuma cobrança nova é lançada depois dessa data.</p>
        <label><span class="asn-rot">Data do cancelamento</span><input type="date" id="asnDataCancel" value="${asnISO(asnHoje())}"></label>
        <div class="asn-botoes"><button type="button" class="trab-link" data-asn-cancelar-voltar>Voltar</button><button type="button" class="trab-botao-fino asn-perigo" data-asn-cancelar-ok>Cancelar assinatura</button></div>
      </div>` : ""}
      <div class="largo asn-botoes">
        ${a && !asnEstado.cancelando ? `<button type="button" class="trab-link asn-perigo-link" data-asn-cancelar>Cancelar assinatura</button><span class="asn-espaco"></span>` : ""}
        <button type="button" class="trab-link" data-asn-fechar>Voltar</button>
        <button type="button" class="trab-botao-fino" data-asn-salvar>${a ? "Salvar alterações" : "Salvar assinatura"}</button>
      </div>
    </div>`;
}

// Guarda o que já foi digitado antes de redesenhar o formulário
function asnLerForm(){
  const f = asnEstado.form;
  if (!f) return;
  const v = id => { const el = document.getElementById(id); return el ? el.value : null; };
  if (v("asnNome") != null) f.nome = v("asnNome");
  if (v("asnValor") != null) f.valor = v("asnValor");
  if (v("asnInicio") != null) f.data_inicio = v("asnInicio");
  if (v("asnDia") != null) f.dia = v("asnDia");
  if (v("asnObs") != null) f.observacao = v("asnObs");
  const varia = document.getElementById("asnVaria");
  if (varia) f.valor_varia = varia.checked;
}
function asnRedesenhar(){ asnLerForm(); renderizarAssinaturas(); }
function asnFecharForm(){ asnEstado.criando = false; asnEstado.editandoId = null; asnEstado.cancelando = false; asnEstado.novaCategoria = false; asnEstado.form = null; renderizarAssinaturas(); }

async function asnSalvar(botao){
  asnLerForm();
  const f = asnEstado.form;
  const a = asnEstado.editandoId ? asnCache.find(x => x.id === asnEstado.editandoId) : null;
  const nome = (f.nome || "").trim();
  const valor = Math.round(parseFloat(String(f.valor || "").replace(",", ".")) * 100) / 100;
  const dia = parseInt(f.dia, 10);
  if (!nome){ alert("Coloque o nome da assinatura."); return; }
  if (!(valor > 0)){ alert("Coloque o valor."); return; }
  if (!f.categoria){ alert("Escolha a categoria."); return; }
  if (!f.data_inicio){ alert("Coloque a data de início / primeira cobrança."); return; }
  if (f.frequencia === "mensal" && !(dia >= 1 && dia <= 31)){ alert("O dia da cobrança tem que ser de 1 a 31."); return; }
  const dados = {
    nome, categoria: f.categoria, valor, frequencia: f.frequencia, data_inicio: f.data_inicio,
    dia_cobranca: f.frequencia === "mensal" ? dia : null, valor_varia: !!f.valor_varia, observacao: (f.observacao || "").trim() || null
  };
  // Próxima cobrança: no cadastro, a primeira a partir de hoje. Na edição, só muda se mudou dia/frequência/início.
  if (!a) dados.proxima_cobranca = asnProximaInicial(f.frequencia, f.data_inicio, dia);
  else if (a.frequencia !== dados.frequencia || a.data_inicio !== dados.data_inicio || (dados.frequencia === "mensal" && a.dia_cobranca !== dados.dia_cobranca)){
    if (dados.frequencia === "mensal" && a.frequencia === "mensal" && a.data_inicio === dados.data_inicio && a.proxima_cobranca){
      // Só trocou o dia: mesmo mês da próxima cobrança, no dia novo (se já passou, mês seguinte)
      const p = asnData(a.proxima_cobranca);
      let d = asnDataNoMes(p.getFullYear(), p.getMonth(), dia);
      if (d < asnHoje()) d = asnDataNoMes(p.getFullYear(), p.getMonth() + 1, dia);
      dados.proxima_cobranca = asnISO(d);
    } else dados.proxima_cobranca = asnProximaInicial(dados.frequencia, dados.data_inicio, dia);
    dados.aviso_7d_para = null; dados.aviso_dia_para = null;
  }
  botao.disabled = true; botao.textContent = "Salvando...";
  const consulta = a
    ? Auth.client.from("painel_assinaturas").update(dados).eq("id", a.id).select()
    : Auth.client.from("painel_assinaturas").insert(dados).select();
  const { data, error } = await consulta;
  if (error || !data || !data[0]){
    console.error("Erro ao salvar assinatura:", error);
    alert("Não deu pra salvar agora. Tenta de novo.");
    botao.disabled = false; botao.textContent = a ? "Salvar alterações" : "Salvar assinatura";
    return;
  }
  if (a) Object.assign(a, data[0]); else asnCache = asnCache.concat(data);
  asnFecharForm();
  await asnProcessarAgora(); // se a cobrança for hoje, já lança
}

// Roda o mesmo robô das 7h (lança o que venceu hoje) e recarrega o Financeiro
async function asnProcessarAgora(){
  const { error } = await Auth.client.rpc("processar_assinaturas");
  if (error){ console.error("Erro ao processar assinaturas:", error); return; }
  try {
    negocioCache = await buscarTudo("negocio_lancamentos");
    asnCache = await buscarTudo("painel_assinaturas");
  } catch (e){ console.error(e); }
  renderizarTudoNegocio();
  renderizarAssinaturas();
  renderizarNotificacoesPopup();
}

async function asnCancelar(){
  const a = asnCache.find(x => x.id === asnEstado.editandoId);
  const data = (document.getElementById("asnDataCancel") || {}).value;
  if (!a || !data) return;
  const { error } = await Auth.client.from("painel_assinaturas").update({ status: "cancelada", cancelada_em: data }).eq("id", a.id);
  if (error){ alert("Não deu pra cancelar agora. Tenta de novo."); return; }
  Object.assign(a, { status: "cancelada", cancelada_em: data });
  asnFecharForm();
  renderizarNotificacoesPopup();
}

async function asnAdicionarCategoria(){
  const campo = document.getElementById("asnNovaCat");
  const nome = (campo ? campo.value : "").trim();
  if (!nome) return;
  asnLerForm();
  const existe = asnCategoriasCache.find(c => pjNorm(c.nome) === pjNorm(nome));
  if (!existe){
    const { data, error } = await Auth.client.from("painel_assinaturas_categorias").insert({ nome }).select();
    if (error || !data){ alert("Não deu pra adicionar agora. Tenta de novo."); return; }
    asnCategoriasCache = asnCategoriasCache.concat(data);
  }
  asnEstado.form.categoria = existe ? existe.nome : nome;
  asnEstado.novaCategoria = false;
  renderizarAssinaturas();
}

/* ---------------------------- renovação das anuais ---------------------------- */
// Anuais ativas a 7 dias (ou menos, inclusive vencidas sem resposta) da renovação
function asnRenovacoesPendentes(){
  const hoje = asnHoje();
  return asnAtivas().filter(a => a.frequencia === "anual" && a.proxima_cobranca)
    .map(a => ({ ...a, diasParaVencer: Math.round((asnData(a.proxima_cobranca) - hoje) / 86400000) }))
    .filter(a => a.diasParaVencer <= 7)
    .sort((x, y) => x.diasParaVencer - y.diasParaVencer);
}
function renderizarAvisosAssinaturas(){
  const area = document.getElementById("asnAvisos");
  if (!area) return;
  const lista = asnRenovacoesPendentes();
  area.innerHTML = lista.map(a => `
    <div class="asn-aviso" data-asn-id="${a.id}">
      <p>🔁 <strong>${trabEsc(a.nome)}</strong> ${a.diasParaVencer < 0 ? "venceu em" : "renova em"} <strong>${asnDdmm(a.proxima_cobranca)}</strong> (<span class="dado-sensivel">${formatarMoeda(Number(a.valor) || 0)}</span>). Vai renovar?</p>
      <div class="asn-aviso-botoes">
        <span class="asn-nota">Valor:</span><input type="number" step="0.01" min="0" inputmode="decimal" value="${Number(a.valor)}" data-asn-renovar-valor>
        <button type="button" class="trab-botao-fino" data-asn-renovei>Renovei</button>
        <button type="button" class="trab-botao-fino asn-claro" data-asn-cancelei>Cancelei</button>
      </div>
    </div>`).join("");
}
async function asnRenovei(id, valorTxt, botao){
  const a = asnCache.find(x => x.id === id);
  const valor = Math.round(parseFloat(String(valorTxt || "").replace(",", ".")) * 100) / 100;
  if (!a || !(valor > 0)){ alert("Coloque o valor da renovação."); return; }
  botao.disabled = true;
  const lanc = { descricao: `Assinatura · ${a.nome}`, tipo: "investimento", data: a.proxima_cobranca, valor, recebido: true, categoria: ASN_CATEGORIA, assinatura_id: a.id, valor_a_confirmar: false };
  const { data, error } = await Auth.client.from("negocio_lancamentos").insert(lanc).select();
  if (error && error.code !== "23505"){ alert("Não deu pra lançar agora. Tenta de novo."); botao.disabled = false; return; }
  if (data) negocioCache = negocioCache.concat(data);
  const prox = asnMaisUmAno(a.proxima_cobranca);
  const campos = { valor, proxima_cobranca: prox, aviso_7d_para: null, aviso_dia_para: null };
  const { error: e2 } = await Auth.client.from("painel_assinaturas").update(campos).eq("id", a.id);
  if (e2){ alert("A saída foi lançada, mas não deu pra agendar o próximo ano. Tenta de novo."); botao.disabled = false; return; }
  Object.assign(a, campos);
  renderizarTudoNegocio(); renderizarAssinaturas(); renderizarNotificacoesPopup();
}
async function asnCancelei(id, botao){
  const a = asnCache.find(x => x.id === id);
  if (!a || !confirm(`Encerrar a assinatura ${a.nome}? Nada é lançado.`)) return;
  botao.disabled = true;
  const campos = { status: "cancelada", cancelada_em: asnISO(asnHoje()) };
  const { error } = await Auth.client.from("painel_assinaturas").update(campos).eq("id", a.id);
  if (error){ alert("Não deu pra salvar agora. Tenta de novo."); botao.disabled = false; return; }
  Object.assign(a, campos);
  renderizarAssinaturas(); renderizarAvisosAssinaturas(); renderizarNotificacoesPopup();
}
// Pro sininho / aviso do meio da tela (CONFIG_GRUPOS_LEMBRETE do painel)
function asnTituloAviso(itens){
  if (itens.length !== 1) return `${itens.length} assinaturas anuais pra renovar`;
  const a = itens[0];
  return `${a.nome} ${a.diasParaVencer < 0 ? "venceu em" : "renova em"} ${asnDdmm(a.proxima_cobranca)} (${formatarMoeda(Number(a.valor) || 0)}). Vai renovar?`;
}

/* ---------------------------- Financeiro (linhas e separação) ---------------------------- */
function asnLinhaFinanceiroExtra(n){
  if (!asnEhSaida(n)) return { ehAssinatura: false, etiqueta: "", depois: "" };
  const etiqueta = `<span class="asn-et">Assinatura</span>${n.valor_a_confirmar ? `<button type="button" class="asn-confirmar" data-asn-confirmar="${n.id}">confirmar valor</button>` : ""}`;
  const depois = asnConfirmandoId === n.id ? `
    <div class="asn-confirmar-box" data-asn-lanc="${n.id}">Valor real da fatura:
      <input type="number" step="0.01" min="0" inputmode="decimal" value="${Number(n.valor)}" data-asn-confirmar-valor>
      <button type="button" class="trab-botao-fino" data-asn-confirmar-ok>Confirmar</button>
      <button type="button" class="trab-link" data-asn-confirmar-fechar>Cancelar</button>
    </div>` : "";
  return { ehAssinatura: true, etiqueta, depois };
}
// Embaixo do total de investimentos: Assinaturas / Custos de trabalho / Outros
function asnSeparacaoHtml(investimentos){
  let ass = 0, custos = 0, outros = 0;
  (investimentos || []).forEach(n => {
    const v = Number(n.valor) || 0;
    if (asnEhSaida(n)) ass += v; else if (n.categoria === "custo_trabalho") custos += v; else outros += v;
  });
  if (!ass && !custos) return "";
  const r = v => formatarMoeda(Math.round(v * 100) / 100);
  return `<span class="asn-separado"><span>Assinaturas <strong class="dado-sensivel">${r(ass)}</strong></span><span>Custos de trabalho <strong class="dado-sensivel">${r(custos)}</strong></span><span>Outros <strong class="dado-sensivel">${r(outros)}</strong></span></span>`;
}
async function asnConfirmarValor(lancId, valorTxt){
  const n = negocioCache.find(x => x.id === lancId);
  const valor = Math.round(parseFloat(String(valorTxt || "").replace(",", ".")) * 100) / 100;
  if (!n || !(valor > 0)){ alert("Coloque o valor da fatura."); return; }
  const { error } = await Auth.client.from("negocio_lancamentos").update({ valor, valor_a_confirmar: false }).eq("id", lancId);
  if (error){ alert("Não deu pra salvar agora. Tenta de novo."); return; }
  Object.assign(n, { valor, valor_a_confirmar: false });
  // O valor confirmado vira o "último valor" dos próximos meses
  const a = asnCache.find(x => x.id === n.assinatura_id);
  if (a && a.status === "ativa"){
    const { error: e2 } = await Auth.client.from("painel_assinaturas").update({ valor }).eq("id", a.id);
    if (!e2) a.valor = valor;
  }
  asnConfirmandoId = null;
  renderizarTudoNegocio();
  renderizarAssinaturas();
}

/* ---------------------------- eventos + carregar + estilos ---------------------------- */
function configurarEventosAssinaturas(){
  asnInjetarEstilos();
  const area = document.getElementById("asnArea");
  if (area) area.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-asn-nova")){ asnEstado.criando = true; asnEstado.editandoId = null; asnEstado.form = null; renderizarAssinaturas(); }
    else if (b.dataset.asnEditar){ asnEstado.editandoId = b.dataset.asnEditar; asnEstado.criando = false; asnEstado.form = null; asnEstado.cancelando = false; renderizarAssinaturas(); }
    else if (b.hasAttribute("data-asn-ver-canceladas")){ asnEstado.verCanceladas = !asnEstado.verCanceladas; renderizarAssinaturas(); }
    else if (b.dataset.asnCat){ asnLerForm(); asnEstado.form.categoria = b.dataset.asnCat; renderizarAssinaturas(); }
    else if (b.hasAttribute("data-asn-cat-mais")){ asnLerForm(); asnEstado.novaCategoria = true; renderizarAssinaturas(); const c = document.getElementById("asnNovaCat"); if (c) c.focus(); }
    else if (b.hasAttribute("data-asn-cat-cancelar")){ asnLerForm(); asnEstado.novaCategoria = false; renderizarAssinaturas(); }
    else if (b.hasAttribute("data-asn-cat-salvar")) asnAdicionarCategoria();
    else if (b.dataset.asnFreq){ asnLerForm(); asnEstado.form.frequencia = b.dataset.asnFreq; renderizarAssinaturas(); }
    else if (b.hasAttribute("data-asn-fechar")) asnFecharForm();
    else if (b.hasAttribute("data-asn-salvar")) asnSalvar(b);
    else if (b.hasAttribute("data-asn-cancelar")){ asnLerForm(); asnEstado.cancelando = true; renderizarAssinaturas(); }
    else if (b.hasAttribute("data-asn-cancelar-voltar")){ asnLerForm(); asnEstado.cancelando = false; renderizarAssinaturas(); }
    else if (b.hasAttribute("data-asn-cancelar-ok")) asnCancelar();
  });
  const avisos = document.getElementById("asnAvisos");
  if (avisos) avisos.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    const caixa = e.target.closest("[data-asn-id]");
    if (!b || !caixa) return;
    if (b.hasAttribute("data-asn-renovei")) asnRenovei(caixa.dataset.asnId, caixa.querySelector("[data-asn-renovar-valor]").value, b);
    else if (b.hasAttribute("data-asn-cancelei")) asnCancelei(caixa.dataset.asnId, b);
  });
  // "confirmar valor" nas linhas do Financeiro (mensal e anual)
  document.addEventListener("click", (e) => {
    const abrir = e.target.closest("[data-asn-confirmar]");
    if (abrir){ asnConfirmandoId = asnConfirmandoId === abrir.dataset.asnConfirmar ? null : abrir.dataset.asnConfirmar; renderizarTudoNegocio(); return; }
    const caixa = e.target.closest("[data-asn-lanc]");
    if (!caixa) return;
    if (e.target.closest("[data-asn-confirmar-ok]")) asnConfirmarValor(caixa.dataset.asnLanc, caixa.querySelector("[data-asn-confirmar-valor]").value);
    else if (e.target.closest("[data-asn-confirmar-fechar]")){ asnConfirmandoId = null; renderizarTudoNegocio(); }
  });
}
async function asnCarregar(){
  asnCache = await buscarTudo("painel_assinaturas");
  asnCategoriasCache = await buscarTudo("painel_assinaturas_categorias");
}

function asnInjetarEstilos(){
  if (document.getElementById("asnEstilos")) return;
  const css = `
  .asn-totais{ display:flex; gap:10px; flex-wrap:wrap; margin-bottom:16px; }
  .asn-tot{ flex:1; min-width:150px; background:var(--creme); border-radius:12px; padding:12px 14px; font-size:.78rem; color:var(--texto-suave); }
  .asn-tot strong{ display:block; font-family:'Fraunces', serif; font-size:1.2rem; color:#1A1A1A; }
  .asn-topo{ display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:6px; }
  .asn-topo h2{ margin:0; }
  .asn-cab, .asn-linha{ display:grid; grid-template-columns:minmax(0,1.3fr) 110px 90px 130px 90px 64px; gap:10px; align-items:center; padding:10px 0; border-top:1px solid #ECE7E2; font-size:.86rem; }
  .asn-cab{ border-top:0; font-size:.66rem; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:var(--texto-suave); }
  .asn-linha.cancelada{ opacity:.65; }
  .asn-nome{ display:flex; flex-direction:column; min-width:0; overflow-wrap:anywhere; }
  .asn-nome strong{ font-weight:600; }
  .asn-cat{ font-size:.72rem; color:var(--texto-suave); }
  .asn-val{ font-weight:600; white-space:nowrap; }
  .asn-menu{ text-align:right; }
  .asn-tag{ display:inline-block; font-size:.7rem; font-weight:600; color:var(--texto-suave); border:1px solid var(--borda); border-radius:999px; padding:1px 8px; white-space:nowrap; }
  .asn-tag.ativa{ color:var(--verde); border-color:var(--verde); }
  .asn-tag.usd{ color:var(--dourado); border-color:var(--dourado); }
  .asn-ver-canc{ margin-top:10px; }
  .asn-nota{ font-size:.78rem; color:var(--texto-suave); margin:6px 0; }
  .asn-form{ display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-top:8px; }
  .asn-form .largo{ grid-column:1/-1; }
  .asn-form label{ display:block; }
  .asn-rot{ display:block; font-size:.76rem; font-weight:600; color:var(--texto-suave); margin-bottom:6px; }
  .asn-ajuda{ display:block; font-size:.74rem; color:var(--texto-suave); margin-top:5px; line-height:1.4; font-weight:400; }
  .asn-form input[type=text], .asn-form input[type=number], .asn-form input[type=date]{ width:100%; box-sizing:border-box; font:inherit; font-size:.88rem; padding:9px 10px; border:1px solid var(--borda); border-radius:10px; background:var(--branco); }
  .asn-check{ display:flex !important; gap:8px; align-items:flex-start; font-size:.86rem; }
  .asn-check input{ margin-top:3px; }
  .asn-botoes{ display:flex; justify-content:flex-end; gap:12px; align-items:center; flex-wrap:wrap; }
  .asn-espaco{ flex:1; }
  .asn-perigo{ background:var(--vermelho) !important; border-color:var(--vermelho) !important; }
  .asn-perigo-link{ color:var(--vermelho) !important; }
  .asn-cancelar-box{ border:1px solid var(--vermelho); border-radius:12px; padding:14px; background:#FDF3F2; display:flex; flex-direction:column; gap:8px; }
  .asn-aviso{ border:1px solid var(--dourado); background:#FBF6EC; border-radius:14px; padding:14px 16px; margin-bottom:14px; }
  .asn-aviso p{ font-size:.92rem; margin:0 0 10px; }
  .asn-aviso-botoes{ display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  .asn-aviso-botoes input, .asn-confirmar-box input{ font:inherit; font-size:.86rem; padding:5px 8px; border:1px solid var(--borda); border-radius:8px; width:110px; }
  .trab-botao-fino.asn-claro{ background:var(--branco); color:var(--coral); }
  .asn-et{ display:inline-block; font-size:.68rem; font-weight:700; color:var(--coral); border:1px solid var(--coral); border-radius:999px; padding:1px 8px; white-space:nowrap; flex-shrink:0; }
  .asn-confirmar{ font:inherit; font-size:.68rem; font-weight:700; color:var(--branco); background:var(--dourado); border:1px solid var(--dourado); border-radius:999px; padding:1px 8px; white-space:nowrap; cursor:pointer; flex-shrink:0; }
  .asn-confirmar-box{ display:flex; gap:8px; align-items:center; flex-wrap:wrap; background:var(--creme); border-radius:10px; padding:10px 12px; margin:-2px 0 10px; font-size:.84rem; }
  .asn-separado{ display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; font-weight:400; }
  .asn-separado > span{ font-size:.78rem; background:var(--creme); border-radius:10px; padding:5px 10px; color:var(--texto-suave); }
  .asn-separado strong{ font-weight:600; color:var(--grafite); font-family:inherit; font-size:inherit; display:inline; }
  @media (max-width:640px){
    .asn-cab{ display:none; }
    .asn-linha{ grid-template-columns:minmax(0,1fr) auto; grid-template-areas:"nome val" "freq prox" "status menu"; row-gap:6px; }
    .asn-nome{ grid-area:nome; } .asn-val{ grid-area:val; text-align:right; } .asn-freq{ grid-area:freq; } .asn-prox{ grid-area:prox; text-align:right; } .asn-status{ grid-area:status; } .asn-menu{ grid-area:menu; }
    .asn-form{ grid-template-columns:1fr; }
  }`;
  const el = document.createElement("style");
  el.id = "asnEstilos";
  el.textContent = css;
  document.head.appendChild(el);
}
