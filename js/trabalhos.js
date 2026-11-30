/* =========================================================================
   js/trabalhos.js — Aba TRABALHOS (antiga "UGC Creator")

   Carregado ANTES do script principal do painel.html (é um script comum, não
   módulo): as funções daqui ficam globais e o painel chama algumas delas
   (renderizarUgcCreator, atualizarTrabalhoUgc, irParaTrabalho...). As variáveis
   do painel (ugcCache, clientesCache, negocioCache, roteirosCache...) só são
   lidas DENTRO das funções, nunca no carregamento deste arquivo.

   Nada aqui pode declarar const/let com nome que já exista no painel.html —
   por isso tudo que é novo começa com "trab"/"TRAB_".

   O que tem aqui:
   - Etapas novas (UGC e Influenciadora) + leitura das etapas antigas
     ("entregue"/"pago" contam como "Concluído" até a conversão rodar).
   - Visão Lista (filtros no cabeçalho, ordem por prazo) e Visão Kanban
     (card pequeno, setinhas ← →, seletor UGC | Influenciadora | Todos).
   - Janela grande do trabalho (detalhes, Pagamento, Roteiros, briefing, NF).
   - Formulário de criar/editar (Tipo, formatos, origem, pagamento...).
   - Pagamento separado das colunas, sincronizado com o Financeiro PJ
     (50% pago = dois lançamentos: metade recebida + metade a receber).
   - Bolinha com a logo da marca (ou iniciais) e o seletor de cliente com logo.
   ========================================================================= */

/* ---------------------------- Etapas ---------------------------- */
const TRAB_ETAPAS = {
  novo_lead:                { nome: "Novo trabalho" },
  briefing_recebido:        { nome: "Briefing recebido" },
  roteiro:                  { nome: "Roteiro" },
  gravar:                   { nome: "Gravar" },
  editar:                   { nome: "Editar" },
  entregue_marca_dagua:     { nome: "Entregue com marca d'água (aguardando aprovação)", so: "ugc" },
  enviado_aprovacao:        { nome: "Enviado para aprovação", so: "influ" },
  aprovado_marca:           { nome: "Aprovado pela marca", so: "ugc" },
  aguardando_postagem:      { nome: "Aprovado, aguardando postagem", so: "influ" },
  entregue_sem_marca_dagua: { nome: "Entregue sem marca d'água", so: "ugc" },
  postado:                  { nome: "Postado", so: "influ" },
  concluido:                { nome: "Concluído" },
  arquivado:                { nome: "Arquivado" }
};
const TRAB_SEQ = {
  ugc:   ["novo_lead", "briefing_recebido", "roteiro", "gravar", "editar", "entregue_marca_dagua", "aprovado_marca", "entregue_sem_marca_dagua", "concluido", "arquivado"],
  influ: ["novo_lead", "briefing_recebido", "roteiro", "gravar", "editar", "enviado_aprovacao", "aguardando_postagem", "postado", "concluido", "arquivado"]
};
const TRAB_SEQ_TODOS = ["novo_lead", "briefing_recebido", "roteiro", "gravar", "editar", "entregue_marca_dagua", "enviado_aprovacao", "aprovado_marca", "aguardando_postagem", "entregue_sem_marca_dagua", "postado", "concluido", "arquivado"];
// Depois que eu envio o vídeo, o prazo é da marca: a coluna Entrega mostra "Com a marca há X dias".
const TRAB_COM_MARCA = ["entregue_marca_dagua", "enviado_aprovacao", "aprovado_marca"];
// Fim da linha: vão pro fim da lista e não contam prazo.
const TRAB_FINAIS = ["entregue_sem_marca_dagua", "postado", "concluido", "arquivado"];

const TRAB_CONDICOES = [
  ["antecipado", "Antecipado"], ["50_50", "50% antes e 50% depois"], ["apos_aprovacao", "Após a aprovação"],
  ["na_entrega", "Na entrega"], ["30_dias", "30 dias"], ["60_dias", "60 dias"], ["90_dias", "90 dias"],
  ["120_dias", "120 dias"], ["outro", "Outro"]
];
const TRAB_SITUACOES = [["pendente", "Pendente"], ["parcial", "50% pago"], ["pago", "Pago"]];
const TRAB_FORMATOS_PADRAO = ["Criativo", "Lo-fi", "Review", "Depoimento", "Entrevista de rua", "Palestrinha", "Novelinha"];

/* ---------------------------- Estado ---------------------------- */
const trabEstado = {
  vista: "lista",          // "lista" | "kanban"
  tipoKanban: "ugc",       // Kanban sempre abre em UGC
  abertoId: null,          // trabalho aberto na janela grande
  modo: "ver",             // "ver" | "editar" | "criar"
  menuAberto: null,        // filtro do cabeçalho aberto
  filtros: null,
  form: null               // escolhas do formulário aberto (tipo, origem, formatos...)
};
let trabFormatosCache = null; // [{ id, nome, ordem }]

function trabFiltrosVazios(){
  return { busca: "", tipo: "todos", etapas: new Set(), entregas: new Set(), pags: new Set(), ordem: null, arquivados: false, aguardandoNf: false, comCustoAReceber: false };
}
trabEstado.filtros = trabFiltrosVazios();

/* ---------------------------- Utilitários ---------------------------- */
const trabEsc = (t) => escaparHtmlMarcas(t);
const trabAttr = (t) => escaparHtmlMarcas(t).replace(/"/g, "&quot;");

function trabHoje(){ const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function trabDataISO(iso){ if (!iso) return null; const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number); return new Date(a, m - 1, d); }
function trabDiasAte(iso){ const d = trabDataISO(iso); return d ? Math.round((d - trabHoje()) / 86400000) : null; }
function trabDiasDesde(ts){ if (!ts) return null; const d = new Date(ts); d.setHours(0, 0, 0, 0); return Math.round((trabHoje() - d) / 86400000); }
function trabDdmm(iso){ return iso ? formatarDataCurta(String(iso).slice(0, 10)) : ""; }
function trabHojeISO(){ return formatarDataISO(new Date()); }
// Valor redondo sem ",00" (cabe melhor no card); com centavos, mostra os centavos.
function trabMoeda(v){
  if (v == null || v === "") return "—";
  const n = Number(v);
  return Number.isInteger(n) ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }) : formatarMoeda(n);
}
function trabSemAcento(s){ return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
const trabPlural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// Etapas antigas ("entregue"/"pago") contam como "Concluído" até a conversão rodar.
function trabEtapa(t){
  if (t.etapa === "entregue" || t.etapa === "pago") return "concluido";
  return TRAB_ETAPAS[t.etapa] ? t.etapa : "novo_lead";
}
function trabTipo(t){ return t.tipo === "influ" ? "influ" : "ugc"; }
function trabNomeTipo(tipo){ return tipo === "influ" ? "Influenciadora" : tipo === "ugc" ? "UGC" : "Todos"; }
// Situação do pagamento. Trabalho que ainda não passou pela conversão: calcula do jeito antigo.
function trabSituacao(t){
  if (t.pagamento_situacao) return t.pagamento_situacao;
  return (t.status_pagamento === "pago" || t.etapa === "pago") ? "pago" : "pendente";
}
function trabCliente(t){ return t && t.cliente_id ? (clientesCache || []).find(c => c.id === t.cliente_id) : null; }

/* ---------------------------- Logo da marca ---------------------------- */
function trabIniciais(nome){
  // Só palavras que começam com letra/número ("BEIERSDORF - NIVEA" → "BN")
  return String(nome || "?").trim().split(/\s+/).filter(p => /^[\p{L}\p{N}]/u.test(p)).slice(0, 2).map(p => p[0]).join("").toUpperCase() || "?";
}
// Bolinha com a logo (recortada em círculo) ou, sem logo, iniciais em cinza.
function trabAvatarHtml(nome, logoUrl, tamanho){
  const cls = `trab-avatar${tamanho ? " " + tamanho : ""}`;
  return logoUrl
    ? `<img class="${cls}" src="${trabAttr(logoUrl)}" alt="" loading="lazy">`
    : `<span class="${cls}" aria-hidden="true">${trabEsc(trabIniciais(nome))}</span>`;
}
function trabAvatarClienteHtml(cliente, nomeReserva, tamanho){
  return trabAvatarHtml(cliente ? cliente.nome_marca : nomeReserva, cliente ? cliente.logo_url : null, tamanho);
}
// Bolinha + nome em preto. Serve pra trabalho, roteiro, cliente...
function trabMarcaHtml(cliente, nomeReserva, tamanho){
  const nome = cliente ? cliente.nome_marca : nomeReserva;
  const longo = String(nome || "").length > 16 ? " longo" : "";
  return `<span class="trab-marca-bloco">${trabAvatarClienteHtml(cliente, nomeReserva, tamanho)}<span class="trab-marca-nome dado-sensivel${longo}">${trabEsc(nome || "—")}</span></span>`;
}
function trabMarcaTrabalhoHtml(t, tamanho){ return trabMarcaHtml(trabCliente(t), t.marca, tamanho); }

/* ---------------------------- Prazo (coluna Entrega) ---------------------------- */
// grupo (ordem padrão): 1 atrasado · 2 com prazo meu · 3 com a marca · 4 sem data · 5 fim da linha
function trabPrazo(t){
  const etapa = trabEtapa(t);
  if (TRAB_FINAIS.includes(etapa)){
    const texto = etapa === "postado" ? "Postado" : etapa === "entregue_sem_marca_dagua" ? "Entregue" : "—";
    return { grupo: 5, ordem: 0, faixa: "entregues", html: `<span class="trab-tag">${texto}</span>` };
  }
  if (TRAB_COM_MARCA.includes(etapa)){
    const dias = trabDiasDesde(t.enviado_marca_em);
    const texto = dias == null ? "Com a marca" : dias <= 0 ? "Com a marca hoje" : `Com a marca há ${trabPlural(dias, "dia", "dias")}`;
    return { grupo: 3, ordem: -(dias || 0), faixa: "com_marca", comMarca: true, html: `<span class="trab-tag">${texto}</span>` };
  }
  const usaPostagem = etapa === "aguardando_postagem" && t.data_postagem;
  const data = usaPostagem ? t.data_postagem : t.data_entrega;
  if (!data) return { grupo: 4, ordem: 0, faixa: "sem_data", html: `<span class="trab-tag">Sem data</span>` };
  const d = trabDiasAte(data);
  if (d < 0){
    const texto = `${usaPostagem ? "Postagem atrasada" : "Atrasado"} ${trabPlural(-d, "dia", "dias")}`;
    return { grupo: 1, ordem: d, faixa: "atrasados", atrasado: true, html: `<span class="trab-tag atrasado">${texto}</span>` };
  }
  if (d <= 3){
    const texto = d === 0 ? (usaPostagem ? "Postagem hoje" : "Entrega hoje")
      : (usaPostagem ? `Postagem em ${trabPlural(d, "dia", "dias")}` : `Faltam ${trabPlural(d, "dia", "dias")}`);
    return { grupo: 2, ordem: d, faixa: "ate3", ate3: true, html: `<span class="trab-tag forte">${texto}</span>` };
  }
  const texto = usaPostagem ? `Postagem em ${d} dias` : `Faltam ${d} dias`;
  return { grupo: 2, ordem: d, faixa: "mais3", html: `<span class="trab-tag">${texto}</span>` };
}

/* ---------------------------- Trocar etapa (lista e topo da janela) ---------------------------- */
// Etapa clicável: abre a lista de etapas daquele tipo (UGC ou Influenciadora), na ordem.
function trabEtapaPickerHtml(t, onde){
  const atual = trabEtapa(t);
  const opcoes = TRAB_SEQ[trabTipo(t)].map(e =>
    `<button type="button" class="trab-etapa-opcao${e === atual ? " marcada" : ""}" data-trab-etapa-escolher="${e}" data-id="${t.id}">${e === atual ? "● " : ""}${TRAB_ETAPAS[e].nome}</button>`).join("");
  return `
    <span class="trab-etapa-picker ${onde}">
      <button type="button" class="trab-etapa-atual" data-trab-etapa-abrir title="Trocar etapa">${TRAB_ETAPAS[atual].nome} <span class="trab-filtro-icone">▾</span></button>
      <span class="trab-etapa-menu oculto">${opcoes}</span>
    </span>`;
}
function trabFecharMenusEtapa(){
  document.querySelectorAll(".trab-etapa-menu").forEach(m => m.classList.add("oculto"));
}

/* ---------------------------- Etiqueta de pagamento ---------------------------- */
function trabPagamentoVencido(t){
  const s = trabSituacao(t);
  return s !== "pago" && t.data_pagamento_prevista && trabDiasAte(t.data_pagamento_prevista) < 0;
}
function trabPagamentoHtml(t){
  const s = trabSituacao(t);
  if (s === "pago") return `<span class="trab-tag">Pago</span>`;
  const base = s === "parcial" ? "50% pago" : "Pendente";
  if (!t.data_pagamento_prevista) return `<span class="trab-tag">${base}</span>`;
  if (trabPagamentoVencido(t)) return `<span class="trab-tag atrasado">${s === "parcial" ? "50% · " : ""}Venceu ${trabDdmm(t.data_pagamento_prevista)}</span>`;
  return `<span class="trab-tag">${s === "parcial" ? "50% · vence" : "Vence"} ${trabDdmm(t.data_pagamento_prevista)}</span>`;
}
// Quanto ainda falta receber desse trabalho (50% pago = só a metade).
function trabFaltaReceber(t){
  const s = trabSituacao(t);
  const v = Number(t.valor) || 0;
  return s === "pago" ? 0 : s === "parcial" ? v - Math.round(v * 50) / 100 : v;
}

/* =========================================================================
   RENDER GERAL
   ========================================================================= */
function renderizarUgcCreator(){
  if (!document.getElementById("painelUgcCreator")) return;
  trabRenderBarras();
  if (trabEstado.vista === "kanban") trabRenderKanban(); else trabRenderLista();
  if (trabEstado.abertoId && trabEstado.modo === "ver") trabRenderJanela();
}

function trabRenderBarras(){
  const kanban = trabEstado.vista === "kanban";
  document.querySelectorAll("#trabVista button").forEach(b => b.classList.toggle("ativo", b.dataset.vista === trabEstado.vista));
  document.getElementById("trabAreaKanban").classList.toggle("oculto", !kanban);
  document.getElementById("trabAreaLista").classList.toggle("oculto", kanban);
  document.getElementById("trabBarraKanban").classList.toggle("oculto", !kanban);
  document.getElementById("trabBarraLista").classList.toggle("oculto", kanban);
  document.querySelectorAll("#trabSeletorTipo button").forEach(b => b.classList.toggle("ativo", b.dataset.tipo === trabEstado.tipoKanban));
}

/* ---------------------------- Kanban ---------------------------- */
function trabRenderKanban(){
  const quadro = document.getElementById("ugcQuadro");
  if (!quadro) return;
  const tipo = trabEstado.tipoKanban;
  // A coluna Arquivado não aparece no Kanban.
  const colunas = (tipo === "todos" ? TRAB_SEQ_TODOS : TRAB_SEQ[tipo]).filter(c => c !== "arquivado");
  quadro.innerHTML = colunas.map(chave => {
    const etapa = TRAB_ETAPAS[chave];
    const doCol = ugcCache
      .filter(t => trabEtapa(t) === chave && (tipo === "todos" || trabTipo(t) === tipo))
      .sort((a, b) => { const pa = trabPrazo(a), pb = trabPrazo(b); return pa.grupo - pb.grupo || pa.ordem - pb.ordem; });
    const soDe = tipo === "todos" && etapa.so ? `<span class="trab-so-de">só ${trabNomeTipo(etapa.so)}</span>` : "";
    return `
      <div class="trab-coluna">
        <div class="trab-coluna-topo"><span>${etapa.nome}${soDe}</span><span class="trab-coluna-cont dado-sensivel">${doCol.length}</span></div>
        <div class="trab-coluna-corpo">${doCol.length ? doCol.map(trabCardHtml).join("") : `<p class="trab-vazio">Sem trabalhos aqui.</p>`}</div>
      </div>`;
  }).join("");
}

function trabCardHtml(t){
  const seq = TRAB_SEQ[trabTipo(t)];
  const pos = seq.indexOf(trabEtapa(t));
  const ajustes = t.roteiro_ajustes_pedidos && trabEtapa(t) === "roteiro";
  return `
    <div class="trab-card" data-trab-abrir="${t.id}" tabindex="0" role="button" aria-label="Abrir trabalho de ${trabAttr(t.marca)}">
      <div class="trab-card-linha">${trabMarcaTrabalhoHtml(t)}<span class="trab-tipo">${trabTipo(t) === "influ" ? "INFLU" : "UGC"}</span></div>
      <div class="trab-card-linha"><span class="trab-valor dado-sensivel">${trabMoeda(t.valor)}</span>${ajustes ? `<span class="trab-tag forte">Ajustes pedidos</span>` : trabPrazo(t).html}</div>
      <div class="trab-card-linha">
        <span class="dado-sensivel">${trabPagamentoHtml(t)}</span>
        <span class="trab-setas">
          <button type="button" data-trab-mover="-1" data-id="${t.id}" ${pos <= 0 ? "disabled" : ""} aria-label="Etapa anterior" title="${pos > 0 ? trabAttr(TRAB_ETAPAS[seq[pos - 1]].nome) : ""}">←</button>
          <button type="button" data-trab-mover="1" data-id="${t.id}" ${pos >= seq.length - 2 ? "disabled" : ""} aria-label="Próxima etapa" title="${pos < seq.length - 2 ? trabAttr(TRAB_ETAPAS[seq[pos + 1]].nome) : ""}">→</button>
        </span>
      </div>
    </div>`;
}

/* ---------------------------- Lista ---------------------------- */
const TRAB_FAIXAS_ENTREGA = [
  ["atrasados", "Atrasados"], ["ate3", "Faltam 0 a 3 dias"], ["mais3", "Faltam mais de 3 dias"],
  ["com_marca", "Com a marca"], ["sem_data", "Sem data de entrega"], ["entregues", "Entregues / postados / concluídos"]
];
function trabFiltrosLigados(){
  const f = trabEstado.filtros;
  return !!(f.busca || f.tipo !== "todos" || f.etapas.size || f.entregas.size || f.pags.size || f.ordem || f.arquivados || f.aguardandoNf || f.comCustoAReceber);
}
// "Emite nota fiscal? Sim" e ainda sem nota vinculada (js/nf-trabalhos.js)
function trabAguardandoNf(t){ return t.emite_nf === true && !nftNotasDoTrabalho(t).length; }
function trabEhSoPendentes(){
  const f = trabEstado.filtros;
  return f.pags.size === 2 && f.pags.has("pendente") && f.pags.has("parcial") && f.ordem === "vence";
}

function trabListaFiltrada(){
  const f = trabEstado.filtros;
  const lista = ugcCache.filter(t => {
    const etapa = trabEtapa(t);
    const cliente = trabCliente(t);
    return (f.arquivados || etapa !== "arquivado") &&
      (!f.busca || trabSemAcento(cliente ? cliente.nome_marca : t.marca).includes(trabSemAcento(f.busca))) &&
      (f.tipo === "todos" || trabTipo(t) === f.tipo) &&
      (!f.etapas.size || f.etapas.has(etapa)) &&
      (!f.entregas.size || f.entregas.has(trabPrazo(t).faixa)) &&
      (!f.pags.size || f.pags.has(trabSituacao(t))) &&
      (!f.aguardandoNf || trabAguardandoNf(t)) && // atalho "Aguardando nota fiscal"
      (!f.comCustoAReceber || ctbTemCusto(t)); // "ver trabalhos" do Caixa do mês (js/custos-trabalho.js)
  });
  const venc = t => (trabSituacao(t) === "pago" || !t.data_pagamento_prevista) ? Infinity : trabDataISO(t.data_pagamento_prevista).getTime();
  if (f.ordem === "valor_desc") lista.sort((a, b) => (Number(b.valor) || 0) - (Number(a.valor) || 0));
  else if (f.ordem === "valor_asc") lista.sort((a, b) => (Number(a.valor) || 0) - (Number(b.valor) || 0));
  else if (f.ordem === "vence") lista.sort((a, b) => venc(a) - venc(b));
  else if (f.ordem === "entrega_longe") lista.sort((a, b) => { const pa = trabPrazo(a), pb = trabPrazo(b); return pa.grupo - pb.grupo || pb.ordem - pa.ordem; });
  else lista.sort((a, b) => { const pa = trabPrazo(a), pb = trabPrazo(b); return pa.grupo - pb.grupo || pa.ordem - pb.ordem; });
  return lista;
}

function trabRenderLista(){
  const corpo = document.getElementById("ugcListaCorpo");
  if (!corpo) return;
  const f = trabEstado.filtros;

  // Cabeçalho: cada título é um filtro e mostra o que está escolhido.
  const rotulo = (nome, valor, ligado, icone) =>
    `<span>${nome}</span>${ligado ? `<span class="trab-filtro-valor">· ${trabEsc(valor)}</span>` : ""}<span class="trab-filtro-icone">${icone}</span>`;
  const btn = k => document.querySelector(`#trabCabecalho [data-trab-menu="${k}"]`);
  btn("tipo").innerHTML = rotulo("Tipo", trabNomeTipo(f.tipo), f.tipo !== "todos", "▾");
  btn("tipo").classList.toggle("ligado", f.tipo !== "todos");
  btn("etapa").innerHTML = rotulo("Etapa atual", f.etapas.size === 1 ? TRAB_ETAPAS[[...f.etapas][0]].nome : `${f.etapas.size} etapas`, f.etapas.size > 0, "▾");
  btn("etapa").classList.toggle("ligado", f.etapas.size > 0);
  const entLigado = f.entregas.size > 0 || f.ordem === "entrega_longe";
  btn("entrega").innerHTML = rotulo("Entrega", [f.entregas.size ? `${f.entregas.size} faixa${f.entregas.size > 1 ? "s" : ""}` : "", f.ordem === "entrega_longe" ? "mais distante 1º" : ""].filter(Boolean).join(" · "), entLigado, "▾");
  btn("entrega").classList.toggle("ligado", entLigado);
  const valorLigado = f.ordem === "valor_desc" || f.ordem === "valor_asc";
  btn("valor").innerHTML = rotulo("Valor", f.ordem === "valor_desc" ? "maior 1º" : "menor 1º", valorLigado, "⇅");
  btn("valor").classList.toggle("ligado", valorLigado);
  const pagLigado = f.pags.size > 0 || f.ordem === "vence";
  btn("pag").innerHTML = rotulo("Pagamento", [f.pags.size ? TRAB_SITUACOES.filter(([k]) => f.pags.has(k)).map(([, n]) => n).join(", ") : "", f.ordem === "vence" ? "por vencimento" : ""].filter(Boolean).join(" · "), pagLigado, "▾");
  btn("pag").classList.toggle("ligado", pagLigado);
  document.getElementById("trabBusca").classList.toggle("ligado", !!f.busca);

  document.getElementById("trabBtnPendentes").classList.toggle("ativo", trabEhSoPendentes());
  document.getElementById("trabBtnAguardandoNf").classList.toggle("ativo", !!f.aguardandoNf);
  document.getElementById("trabBtnComCusto").classList.toggle("oculto", !f.comCustoAReceber);
  // Trabalhos que ainda não responderam "Emite nota fiscal?" (os que já existiam): card pra marcar
  const semResposta = ugcCache.filter(t => t.emite_nf == null && trabEtapa(t) !== "arquivado");
  document.getElementById("trabNfSemResposta").innerHTML = semResposta.length ? `
    <div class="trab-card-nf">
      <h3>Emite nota fiscal? Marque os trabalhos que já existiam</h3>
      <p class="ugc-nota-mini">Os que já tinham nota ficaram com "Sim" sozinhos. Este aviso some quando todos estiverem marcados.</p>
      ${semResposta.map(t => `<div class="trab-card-nf-linha"><span class="trab-card-nf-marca">${trabMarcaTrabalhoHtml(t)}</span><span class="trab-card-nf-info">${trabEsc(t.tipo_trabalho || "—")}</span><span class="trab-card-nf-info">${TRAB_ETAPAS[trabEtapa(t)].nome}</span><span class="trab-card-nf-info dado-sensivel">${trabMoeda(t.valor)}</span><span class="trab-card-nf-botoes"><button type="button" class="trab-chip" data-emite="sim" data-id="${t.id}">Sim</button><button type="button" class="trab-chip" data-emite="nao" data-id="${t.id}">Não</button></span></div>`).join("")}
    </div>` : "";
  const bArq = document.getElementById("trabBtnArquivados");
  bArq.classList.toggle("ativo", f.arquivados);
  bArq.textContent = f.arquivados ? "Esconder arquivados" : "Mostrar arquivados";
  document.getElementById("trabBtnLimpar").disabled = !trabFiltrosLigados();
  trabRenderMenus();

  const lista = trabListaFiltrada();

  // Resumo no topo (conta só o que está na lista agora)
  const prazos = lista.map(trabPrazo);
  const atrasados = prazos.filter(p => p.atrasado).length;
  const ate3 = prazos.filter(p => p.ate3).length;
  const comMarca = prazos.filter(p => p.comMarca).length;
  const falta = lista.reduce((s, t) => s + trabFaltaReceber(t), 0);
  const pagVencidos = lista.filter(trabPagamentoVencido).length;
  document.getElementById("trabResumo").innerHTML = [
    `<strong>${lista.length}</strong> ${lista.length === 1 ? "trabalho" : "trabalhos"}`,
    atrasados ? `<strong>${atrasados}</strong> ${atrasados === 1 ? "atrasado" : "atrasados"}` : "",
    ate3 ? `<strong>${ate3}</strong> ${ate3 === 1 ? "vence" : "vencem"} em até 3 dias` : "",
    comMarca ? `<strong>${comMarca}</strong> com a marca` : "",
    falta ? `falta receber <strong class="dado-sensivel">${trabMoeda(Math.round(falta * 100) / 100)}</strong>` : "",
    ctbResumoListaHtml(lista),
    pagVencidos ? trabPlural(pagVencidos, "pagamento vencido", "pagamentos vencidos") : ""
  ].filter(Boolean).join(" · ");

  corpo.innerHTML = lista.length ? lista.map(t => {
    const etapa = trabEtapa(t);
    const ajustes = t.roteiro_ajustes_pedidos && etapa === "roteiro" ? ` · <strong>ajustes pedidos</strong>` : "";
    return `
      <div class="trab-linha trab-grade${TRAB_FINAIS.includes(etapa) ? " fim" : ""}${etapa === "arquivado" ? " arquivado" : ""}" data-trab-abrir="${t.id}" data-id="${t.id}" tabindex="0" role="button">
        <span class="c-marca">${trabMarcaTrabalhoHtml(t)}</span>
        <span class="c-tipo"><span class="trab-tipo">${trabTipo(t) === "influ" ? "INFLU" : "UGC"}</span></span>
        <span class="c-etapa">${trabEtapaPickerHtml(t, "lista")}${ajustes}</span>
        <span class="c-entrega">${trabPrazo(t).html}</span>
        <span class="c-valor trab-valor dado-sensivel">${ctbValorListaHtml(t)}</span>
        <span class="c-pag dado-sensivel">${trabPagamentoHtml(t)}</span>
        <span class="c-seta">›</span>
      </div>`;
  }).join("") : `<p class="trab-vazio">${ugcCache.length ? "Nenhum trabalho com esses filtros." : "Nenhum trabalho cadastrado ainda."}</p>`;
}

function trabRenderMenus(){
  const f = trabEstado.filtros;
  const corpo = k => document.querySelector(`#trabCabecalho [data-trab-menu-corpo="${k}"]`);
  corpo("tipo").innerHTML = ["ugc", "influ", "todos"].map(t =>
    `<div class="trab-opcao${f.tipo === t ? " marcada" : ""}" data-trab-tipo-filtro="${t}">${f.tipo === t ? "● " : "○ "}${trabNomeTipo(t)}</div>`).join("");
  const etapasMenu = f.arquivados ? TRAB_SEQ_TODOS : TRAB_SEQ_TODOS.filter(e => e !== "arquivado");
  corpo("etapa").innerHTML = etapasMenu.map(e =>
    `<label><input type="checkbox" data-trab-etapa-filtro="${e}" ${f.etapas.has(e) ? "checked" : ""}>${TRAB_ETAPAS[e].nome}</label>`).join("");
  corpo("entrega").innerHTML =
    TRAB_FAIXAS_ENTREGA.map(([k, n]) => `<label><input type="checkbox" data-trab-entrega-filtro="${k}" ${f.entregas.has(k) ? "checked" : ""}>${n}</label>`).join("") +
    `<hr><div class="trab-opcao${!f.ordem ? " marcada" : ""}" data-trab-ordem="">Prazo mais próximo primeiro (padrão)</div>` +
    `<div class="trab-opcao${f.ordem === "entrega_longe" ? " marcada" : ""}" data-trab-ordem="entrega_longe">Prazo mais distante primeiro</div>`;
  corpo("valor").innerHTML = [["valor_desc", "Maior → menor"], ["valor_asc", "Menor → maior"], ["", "Sem ordenar (volta pro padrão)"]].map(([k, n]) =>
    `<div class="trab-opcao${k && f.ordem === k ? " marcada" : ""}" data-trab-ordem="${k}">${n}</div>`).join("");
  corpo("pag").innerHTML =
    TRAB_SITUACOES.map(([k, n]) => `<label><input type="checkbox" data-trab-pag-filtro="${k}" ${f.pags.has(k) ? "checked" : ""}>${n}</label>`).join("") +
    `<hr><label><input type="checkbox" id="trabOrdemVence" ${f.ordem === "vence" ? "checked" : ""}>Ordenar pela data de vencimento</label>`;
  document.querySelectorAll("#trabCabecalho [data-trab-menu-corpo]").forEach(m => m.classList.toggle("oculto", m.dataset.trabMenuCorpo !== trabEstado.menuAberto));
}

/* =========================================================================
   JANELA GRANDE DO TRABALHO
   ========================================================================= */
function trabAbrir(id){
  trabEstado.abertoId = id;
  trabEstado.modo = "ver";
  document.getElementById("trabJanela").classList.remove("oculto");
  trabRenderJanela();
}
function trabFecharJanela(){
  document.getElementById("trabJanela").classList.add("oculto");
  trabEstado.abertoId = null;
  trabEstado.modo = "ver";
  trabEstado.form = null;
  ugcClienteRapidoAtivo = false;
}

// Usado pelo pop-up de prazo e pelos avisos ("Ver trabalho"): abre a aba e a janela do trabalho.
function irParaTrabalhoUgc(id){
  if (typeof fecharModalPrazoEntregaUgc === "function") fecharModalPrazoEntregaUgc();
  trocarAba("ugc-creator");
  if (ugcCache.some(t => t.id === id)) trabAbrir(id);
}

function trabRenderJanela(){
  const t = ugcCache.find(x => x.id === trabEstado.abertoId);
  const caixa = document.getElementById("trabJanelaConteudo");
  if (!t){ trabFecharJanela(); return; }
  const etapa = trabEtapa(t);
  const tipo = trabTipo(t);
  const seq = TRAB_SEQ[tipo];
  const pos = seq.indexOf(etapa);
  const cliente = trabCliente(t);
  const prazo = trabPrazo(t);

  const linhas = [];
  const linha = (rotulo, valor) => { if (valor) linhas.push(`<span class="r">${rotulo}</span><span>${valor}</span>`); };
  linha("Entrega", `${t.data_entrega ? trabDdmm(t.data_entrega) + " · " : ""}${prazo.html}`);
  if (tipo === "influ") linha("Postagem", t.data_postagem ? trabDdmm(t.data_postagem) : "—");
  linha("O que foi fechado", trabEsc(t.tipo_trabalho || "—"));
  if (Array.isArray(t.formatos) && t.formatos.length) linha("Formato do vídeo", t.formatos.map(trabEsc).join(", "));
  if (tipo === "influ"){
    const plat = { instagram: "Instagram", tiktok: "TikTok", ambos: "Instagram e TikTok" }[t.plataforma];
    const pub = { reels: "Só Reels", reels_stories: "Reels + Stories" }[t.publicacao];
    linha("Plataforma", plat || "—");
    linha("Publicação", pub || "—");
    linha("Collab com a marca", t.collab ? "Sim" : "Não");
    if (t.collab && t.collab_combinado) linha("Combinado do collab", `<span class="trab-pre">${trabEsc(t.collab_combinado)}</span>`);
  }
  linha("Valor", `<span class="dado-sensivel">${trabMoeda(t.valor)}</span>`);
  linha("Origem do lead", trabEsc(t.origem === "Plataforma" ? `Plataforma${t.origem_plataforma ? " · " + t.origem_plataforma : ""}` : (t.origem || "—")));
  if (t.data_fechamento) linha("Fechado em", trabDdmm(t.data_fechamento));
  // Contrato agora tem seção própria na "pasta completa" (nftSecaoContratoHtml, js/nf-trabalhos.js)
  if (t.trafego_pago_fim) linha("Tráfego pago", `${t.trafego_pago_inicio ? trabDdmm(t.trafego_pago_inicio) + " até " : "até "}${trabDdmm(t.trafego_pago_fim)}`);

  const roteiroAprovado = t.roteiro_aprovado_marca_em
    ? `<p class="trab-aviso ok">✓ Roteiro aprovado pela marca em ${trabDdmm(new Date(t.roteiro_aprovado_marca_em).toISOString())}</p>` : "";
  const ajustes = t.roteiro_ajustes_pedidos
    ? `<p class="trab-aviso">✏️ <strong>Ajustes pedidos</strong> pela marca no roteiro. <button type="button" class="trab-link" data-trab-acao="ajustes-feitos">Marcar ajustes como feitos</button></p>` : "";

  caixa.innerHTML = `
    <button type="button" class="trab-fechar" data-trab-fechar aria-label="Fechar">&times;</button>
    <div class="trab-janela-topo">
      ${trabAvatarClienteHtml(cliente, t.marca, "grande")}
      <div class="trab-janela-titulo">
        <h2 class="dado-sensivel">${trabEsc(cliente ? cliente.nome_marca : t.marca)}</h2>
        <span class="trab-tipo">${trabNomeTipo(tipo).toUpperCase()}</span>
      </div>
    </div>

    <div class="trab-etapa-caixa">
      <span class="trab-etapa-rotulo">Etapa atual <span style="text-transform:none; letter-spacing:0; font-weight:400;">(clique pra trocar)</span></span>
      <strong>${trabEtapaPickerHtml(t, "caixa")}</strong>
      <div class="trab-etapa-botoes">
        ${pos > 0 ? `<button type="button" class="btn-fantasma" data-trab-mover="-1" data-id="${t.id}">← ${TRAB_ETAPAS[seq[pos - 1]].nome}</button>` : ""}
        ${pos < seq.length - 1 ? `<button type="button" class="ugc-btn" data-trab-mover="1" data-id="${t.id}">${TRAB_ETAPAS[seq[pos + 1]].nome} →</button>` : ""}
      </div>
    </div>
    ${roteiroAprovado}${ajustes}

    <div class="trab-info">${linhas.join("")}</div>

    ${/* "Pasta completa": marca, contrato e notas fiscais (js/nf-trabalhos.js) */ ""}
    ${nftSecaoMarcaHtml(t)}
    ${nftSecaoContratoHtml(t)}
    ${nftSecaoNotasHtml(t)}
    ${trabSecaoRoteirosHtml(t)}
    ${ctbSecaoHtml(t) /* custos do trabalho (js/custos-trabalho.js) */}
    ${trabSecaoPagamentoHtml(t)}
    ${trabSecaoEtapaHtml(t)}

    <div class="trab-gerenciar">
      <button type="button" class="ugc-btn-icone" data-trab-acao="editar">&#9998; Editar</button>
      <button type="button" class="ugc-btn-icone perigo" data-trab-acao="remover">&times; Remover</button>
    </div>`;
  trabLigarEventosJanela(caixa, t);
}

function trabSecaoPagamentoHtml(t){
  const s = trabSituacao(t);
  const cond = TRAB_CONDICOES.find(([k]) => k === t.pagamento_condicao);
  const condTexto = cond ? (cond[0] === "outro" ? (t.pagamento_condicao_outro || "Outro") : cond[1]) : "—";
  const lanc = t.negocio_lancamento_id ? `<p class="ugc-nota-mini">→ Sincronizado com o Financeiro PJ${t.negocio_lancamento_2_id ? " (em duas metades)" : ""}.</p>` : "";
  return `
    <div class="trab-secao">
      <h3>Pagamento</h3>
      <div class="trab-info">
        <span class="r">Condição</span><span>${trabEsc(condTexto)}</span>
        <span class="r">Situação</span><span class="dado-sensivel">${trabPagamentoHtml(t)}</span>
        <span class="r">Vencimento</span><span>${t.data_pagamento_prevista ? trabDdmm(t.data_pagamento_prevista) : "—"}</span>
        ${t.data_pago_parcial ? `<span class="r">Recebi os 50% em</span><span>${trabDdmm(t.data_pago_parcial)}</span>` : ""}
        ${s === "pago" && t.data_pago ? `<span class="r">Pago em</span><span>${trabDdmm(t.data_pago)}</span>` : ""}
      </div>
      <div class="trab-pag-botoes">
        <span class="trab-etapa-rotulo">Mudar situação:</span>
        <button type="button" class="trab-chip${s === "pendente" && t.negocio_lancamento_id ? " ativo" : ""}" data-trab-pag="pendente">A pagar</button>
        <button type="button" class="trab-chip${s === "parcial" ? " ativo" : ""}" data-trab-pag="parcial">50% pago</button>
        <button type="button" class="trab-chip${s === "pago" ? " ativo" : ""}" data-trab-pag="pago">Pago</button>
      </div>
      ${lanc}
    </div>`;
}

function trabRoteirosDo(trabalhoId){
  return (roteirosCache || []).filter(r => r.trabalho_id === trabalhoId)
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
}
function trabStatusRoteiroHtml(r){
  if (r.status === "aprovado") return `<span class="trab-tag forte">✓ Aprovado</span>`;
  if (r.status === "aguardando_ajustes") return `<span class="trab-tag forte">✏️ Ajustes pedidos</span>`;
  if (r.visualizado_em) return `<span class="trab-tag">Visualizado em ${trabDdmm(new Date(r.visualizado_em).toISOString())}</span>`;
  if (r.status === "rascunho") return `<span class="trab-tag">Rascunho</span>`;
  return `<span class="trab-tag">Aguardando</span>`;
}
function trabSecaoRoteirosHtml(t){
  const roteiros = trabRoteirosDo(t.id);
  const itens = roteiros.map(r => {
    const nome = (typeof rbTemaRoteiro === "function" ? rbTemaRoteiro(r, trabCliente(t) ? trabCliente(t).nome_marca : t.marca) : r.titulo) || [r.produto, r.categoria].filter(Boolean).join(" · ") || `Roteiro de ${r.created_at ? new Date(r.created_at).toLocaleDateString("pt-BR") : ""}`;
    // Link de gravação: só existe depois que a marca aprova (js/roteiro-blocos.js)
    const gravacao = typeof rbLinkGravacao === "function" ? rbLinkGravacao(r) : "";
    const alterado = r.alterado_apos_aprovacao && r.status !== "aprovado";
    return `
      <div class="trab-roteiro">
        <div class="trab-roteiro-info"><strong>${trabEsc(nome)}</strong>${trabStatusRoteiroHtml(r)}${(r.versao || 1) > 1 ? `<span class="trab-tag">Versão ${r.versao}</span>` : ""}${alterado ? `<span class="trab-tag atrasado">Alterado, aguardando nova aprovação</span>` : ""}${typeof rbGanchoEscolhidoHtml === "function" ? rbGanchoEscolhidoHtml(r) : ""}</div>
        <div class="trab-roteiro-acoes">
          ${r.link_token ? `<button type="button" class="btn-fantasma" data-trab-roteiro-link="${r.id}">🔗 Copiar link da marca</button>` : ""}
          <button type="button" class="btn-fantasma" data-trab-roteiro-abrir="${r.id}">Abrir roteiro</button>
        </div>
        <div class="trab-roteiro-acoes trab-roteiro-gravacao">
          ${gravacao
            ? `<a class="trab-botao-fino" href="${trabAttr(gravacao)}" target="_blank" rel="noopener">🎬 Abrir link de gravação</a><button type="button" class="trab-botao-fino" data-trab-roteiro-gravacao="${r.id}">Copiar link de gravação</button>`
            : `<button type="button" class="trab-botao-fino" disabled style="opacity:.45; cursor:not-allowed">🎬 Aguardando aprovação da marca</button>`}
        </div>
      </div>`;
  }).join("");
  return `
    <div class="trab-secao">
      <h3>Roteiros</h3>
      ${itens || `<p class="ugc-nota-mini">Nenhum roteiro ligado a esse trabalho ainda.</p>`}
      <button type="button" class="ugc-linha-add trab-novo-roteiro" data-trab-acao="novo-roteiro">+ Novo roteiro para este trabalho</button>
    </div>`;
}

// Conteúdo que já existia em cada etapa: briefing, roteiro escrito à mão, aprovação manual.
function trabSecaoEtapaHtml(t){
  const etapa = trabEtapa(t);
  const partes = [];
  partes.push(renderBriefingUgcHtml(t));
  if (etapa === "roteiro" || t.roteiro_texto){
    partes.push(`
      <div class="ugc-campo largo" style="margin-top:12px;">
        <label>Anotações do roteiro</label>
        <textarea class="ugc-roteiro" placeholder="Escreva o roteiro aqui (ou crie um roteiro completo na seção Roteiros acima)..." data-ugc-roteiro="${t.id}">${trabEsc(t.roteiro_texto || "")}</textarea>
      </div>`);
  }
  if (etapa === "roteiro" && !t.roteiro_aprovado){
    partes.push(`
      <div class="ugc-status-aprovacao">
        <span class="trab-tag">Roteiro aguardando aprovação</span>
        <button type="button" class="ugc-btn" data-trab-acao="aprovar-roteiro">Marcar roteiro como aprovado</button>
      </div>
      <p class="ugc-nota-mini">Se a marca aprovar pelo link, isso acontece sozinho e o trabalho vai pra Gravar.</p>`);
  }
  return `<div class="trab-secao"><h3>Briefing e conteúdo</h3>${partes.join("")}</div>`;
}

function trabLigarEventosJanela(caixa, t){
  caixa.querySelectorAll("[data-trab-fechar]").forEach(b => b.addEventListener("click", trabFecharJanela));
  caixa.querySelectorAll("[data-trab-mover]").forEach(b => b.addEventListener("click", () => trabMover(t.id, Number(b.dataset.trabMover))));
  caixa.querySelectorAll("[data-trab-pag]").forEach(b => b.addEventListener("click", () => trabMudarSituacao(t.id, b.dataset.trabPag)));
  caixa.querySelectorAll("[data-trab-ver-contrato]").forEach(b => b.addEventListener("click", () => abrirArquivoJuridico(t.contrato_arquivo_url)));
  // "Anexar contrato" da janela: abre o seletor de arquivo (o envio é o de sempre, enviarContratoUgc)
  caixa.querySelectorAll("[data-trab-anexar-contrato]").forEach(b => b.addEventListener("click", () => b.nextElementSibling.click()));
  caixa.querySelectorAll("[data-trab-roteiro-link]").forEach(b => b.addEventListener("click", () => trabCopiarLinkRoteiro(b.dataset.trabRoteiroLink)));
  caixa.querySelectorAll("[data-trab-roteiro-abrir]").forEach(b => b.addEventListener("click", () => trabAbrirRoteiro(b.dataset.trabRoteiroAbrir)));
  caixa.querySelectorAll("[data-trab-roteiro-gravacao]").forEach(b => b.addEventListener("click", () => {
    const r = roteirosCache.find(x => x.id === b.dataset.trabRoteiroGravacao);
    navigator.clipboard.writeText(rbLinkGravacao(r))
      .then(() => alert("Link de gravação copiado! Salva no celular pra abrir na hora de gravar."))
      .catch(() => alert("Não deu pra copiar automaticamente."));
  }));
  const acao = (nome, fn) => caixa.querySelectorAll(`[data-trab-acao="${nome}"]`).forEach(b => b.addEventListener("click", fn));
  acao("editar", () => trabAbrirForm(t.id));
  acao("remover", () => removerTrabalhoUgc(t.id));
  acao("novo-roteiro", () => trabNovoRoteiroPara(t.id));
  acao("aprovar-roteiro", () => aprovarRoteiroUgc(t.id));
  acao("ajustes-feitos", () => atualizarTrabalhoUgc(t.id, { roteiro_ajustes_pedidos: false }));
  caixa.querySelectorAll("[data-ugc-roteiro]").forEach(area => area.addEventListener("blur", () => salvarRoteiroUgc(area.dataset.ugcRoteiro, area.value)));
  // Nota fiscal, contrato e briefing: mesmos botões de antes.
  reatarEventosLinhasUgc(caixa);
  nftLigarEventosJanela(caixa, t); // marca, cartão CNPJ e notas fiscais (js/nf-trabalhos.js)
  ctbLigarEventosJanela(caixa, t); // custos (js/custos-trabalho.js)
}

// Botões herdados (briefing, nota fiscal, contrato) — mesmos data-acao de antes.
function reatarEventosLinhasUgc(container){
  container.querySelectorAll("[data-acao='ugc-salvar-briefing']").forEach(btn => {
    btn.addEventListener("click", () => {
      const input = container.querySelector(`[data-ugc-briefing-input="${btn.dataset.id}"]`);
      if (input && input.value.trim()) salvarBriefingUgc(btn.dataset.id, input.value.trim());
    });
  });
  reatarEventosBriefingUgc(container);
  container.querySelectorAll("[data-acao='ugc-nf-emitida']").forEach(btn => {
    btn.addEventListener("click", () => atualizarTrabalhoUgc(btn.dataset.id, { nf_status: "emitida" }));
  });
  container.querySelectorAll("[data-acao='ugc-nf-sem-emissao']").forEach(btn => {
    btn.addEventListener("click", () => atualizarTrabalhoUgc(btn.dataset.id, { nf_status: "sem_emissao" }));
  });
  container.querySelectorAll("[data-acao='ugc-nf-refazer']").forEach(btn => {
    btn.addEventListener("click", () => atualizarTrabalhoUgc(btn.dataset.id, { nf_status: null }));
  });
  container.querySelectorAll("[data-ugc-nf-input]").forEach(input => {
    input.addEventListener("change", (e) => { if (e.target.files[0]) enviarNotaFiscalUgc(input.dataset.ugcNfInput, e.target.files[0]); });
  });
  container.querySelectorAll("[data-acao='ugc-nf-abrir']").forEach(btn => {
    btn.addEventListener("click", () => {
      const item = ugcCache.find(t => t.id === btn.dataset.id);
      if (item?.nf_arquivo_url) abrirArquivoJuridico(item.nf_arquivo_url);
    });
  });
  container.querySelectorAll("[data-ugc-contrato-input]").forEach(input => {
    input.addEventListener("change", (e) => { if (e.target.files[0]) enviarContratoUgc(input.dataset.ugcContratoInput, e.target.files[0]); });
  });
  container.querySelectorAll("[data-acao='ugc-ver-contrato']").forEach(btn => {
    btn.addEventListener("click", () => {
      const item = ugcCache.find(t => t.id === btn.dataset.id);
      if (item?.contrato_arquivo_url) abrirArquivoJuridico(item.contrato_arquivo_url);
    });
  });
  container.querySelectorAll("[data-acao='ugc-remover-contrato']").forEach(btn => {
    btn.addEventListener("click", () => removerContratoUgc(btn.dataset.id));
  });
}

// Nota fiscal do trabalho. Ao anexar, cria/atualiza a linha em Administrativo > Notas Fiscais.
function renderNotaFiscalUgcHtml(item){
  if (!item.nf_status){
    return `
      <div class="ugc-campo largo" style="margin-top:10px;">
        <label>Nota fiscal desse trabalho</label>
        <div class="ugc-branch">
          <button type="button" data-acao="ugc-nf-emitida" data-id="${item.id}">NF emitida</button>
          <button type="button" data-acao="ugc-nf-sem-emissao" data-id="${item.id}">Sem emissão de NF</button>
        </div>
      </div>`;
  }
  if (item.nf_status === "sem_emissao"){
    return `
      <div class="trab-info" style="margin-top:10px;"><span class="r">Nota fiscal</span><span>Sem emissão</span></div>
      <button type="button" class="btn-fantasma" data-acao="ugc-nf-refazer" data-id="${item.id}">Marcar que emiti NF, afinal</button>`;
  }
  return `
    <div class="ugc-campo largo" style="margin-top:10px;">
      <label>Arquivo da nota fiscal</label>
      <label class="cliente-area-upload" for="ugcNfInput-${item.id}">
        <span class="icone-upload">📎</span>
        <span class="principal">${trabEsc(item.nf_arquivo_nome || "Anexar nota fiscal")}</span>
        <span>PDF ou imagem</span>
        <input type="file" id="ugcNfInput-${item.id}" data-ugc-nf-input="${item.id}" accept="application/pdf,image/*" class="oculto">
      </label>
      ${item.nf_arquivo_url ? `<div style="display:flex; justify-content:flex-end; margin-top:10px;"><button type="button" class="btn-fantasma" data-acao="ugc-nf-abrir" data-id="${item.id}">👁 Abrir arquivo</button></div>` : ""}
      <p class="ugc-nota-mini">Assim que anexar, ela também aparece em Administrativo → Notas Fiscais.</p>
    </div>`;
}

/* =========================================================================
   FORMULÁRIO (criar e editar)
   ========================================================================= */
function trabAbrirForm(id){
  const t = id ? ugcCache.find(x => x.id === id) : null;
  trabEstado.abertoId = t ? t.id : null;
  trabEstado.modo = t ? "editar" : "criar";
  trabEstado.form = {
    tipo: t ? trabTipo(t) : "ugc",
    origem: t ? (t.origem || "Inbound") : "Inbound",
    plataforma: t ? (t.plataforma || "instagram") : "instagram",
    publicacao: t ? (t.publicacao || "reels") : "reels",
    collab: t ? !!t.collab : false,
    contrato: t ? !!t.contrato_ativo : false,
    contratoNovo: null,      // arquivo escolhido agora (sobe pro Storage só ao salvar)
    contratoRemover: false,  // clicou em "Remover" (só apaga o vínculo ao salvar)
    formatos: new Set(t && Array.isArray(t.formatos) ? t.formatos : []),
    situacao: t ? trabSituacao(t) : "pendente",
    emiteNf: t ? (t.emite_nf === true ? "sim" : t.emite_nf === false ? "nao" : null) : null
  };
  document.getElementById("trabJanela").classList.remove("oculto");
  trabRenderForm(t);
  trabCarregarFormatos().then(() => { if (trabEstado.modo !== "ver") trabRenderFormatos(); });
}

function trabToggleHtml(id, opcoes, ativo){
  return `<div class="ugc-origem-toggle" id="${id}">${opcoes.map(([k, n]) => `<span data-valor="${k}" class="${k === ativo ? "ativo" : ""}">${n}</span>`).join("")}</div>`;
}

function trabRenderForm(t){
  const fm = trabEstado.form;
  const caixa = document.getElementById("trabJanelaConteudo");
  const v = (campo) => t && t[campo] != null ? trabAttr(t[campo]) : "";
  const etapaAtual = t ? trabEtapa(t) : "novo_lead";
  caixa.innerHTML = `
    <button type="button" class="trab-fechar" data-trab-fechar aria-label="Fechar">&times;</button>
    <div class="trab-janela-topo"><div class="trab-janela-titulo"><h2>${t ? "Editar trabalho" : "Novo trabalho"}</h2></div></div>

    <div class="ugc-form-grade">
      <div class="ugc-campo largo">
        <label>Cliente</label>
        <select id="ugcCampoClienteId"></select>
        ${t && !t.cliente_id ? `<p class="ugc-nota-mini">Trabalho antigo, ainda sem cliente vinculado — marca salva: "${trabEsc(t.marca)}". Selecione acima pra vincular (opcional).</p>` : ""}
      </div>

      <div class="ugc-campo largo">
        <label>Tipo</label>
        ${trabToggleHtml("trabFormTipo", [["ugc", "UGC"], ["influ", "Influenciadora"]], fm.tipo)}
        <p class="ugc-nota-mini" id="trabFormTipoNota">${fm.tipo === "ugc" ? "O vídeo é só entregue pra marca, não é postado no seu perfil." : "O conteúdo é postado no seu perfil."}</p>
      </div>

      ${t ? `
      <div class="ugc-campo largo">
        <label>Etapa atual</label>
        <select id="trabFormEtapa"></select>
      </div>` : ""}

      <div class="ugc-campo largo trab-bloco-influ${fm.tipo === "influ" ? "" : " oculto"}">
        <label>Plataforma</label>
        ${trabToggleHtml("trabFormPlataforma", [["instagram", "Instagram"], ["tiktok", "TikTok"], ["ambos", "Os dois"]], fm.plataforma)}
      </div>
      <div class="ugc-campo largo trab-bloco-influ${fm.tipo === "influ" ? "" : " oculto"}">
        <label>Publicação</label>
        ${trabToggleHtml("trabFormPublicacao", [["reels", "Só Reels"], ["reels_stories", "Reels + Stories"]], fm.publicacao)}
      </div>
      <div class="ugc-campo largo trab-bloco-influ${fm.tipo === "influ" ? "" : " oculto"}">
        <label>Collab com a marca</label>
        ${trabToggleHtml("trabFormCollab", [["sim", "Sim"], ["nao", "Não"]], fm.collab ? "sim" : "nao")}
      </div>
      <div class="ugc-campo largo trab-bloco-collab${fm.tipo === "influ" && fm.collab ? "" : " oculto"}">
        <label>Combinado do collab</label>
        <textarea id="trabFormCollabCombinado" rows="3" placeholder="Ex: entrego o arquivo sem marca d'água 7 dias depois de postar...">${t ? trabEsc(t.collab_combinado || "") : ""}</textarea>
      </div>

      <div class="ugc-campo largo">
        <label>O que foi fechado</label>
        <input type="text" id="ugcCampoTipo" placeholder="Ex: 2 vídeos, 3 fotos, 5 meses de ADS" value="${v("tipo_trabalho")}">
      </div>

      <div class="ugc-campo largo">
        <label>Formato do vídeo <span style="font-weight:400">(pode marcar mais de um)</span></label>
        <div class="trab-formatos" id="trabFormFormatos"></div>
        <div class="trab-formato-novo">
          <input type="text" id="trabFormFormatoNovo" placeholder="Novo formato (ex: Unboxing)">
          <button type="button" class="btn-fantasma" id="trabFormFormatoAdd">+ adicionar formato</button>
        </div>
      </div>

      <div class="ugc-campo largo">
        <label>Origem do lead</label>
        ${trabToggleHtml("ugcOrigemToggle", [["Inbound", "Inbound"], ["Outbound", "Outbound"], ["Plataforma", "Plataforma"]], fm.origem)}
      </div>
      <div class="ugc-campo largo${fm.origem === "Plataforma" ? "" : " oculto"}" id="trabFormPlataformaOrigemWrap">
        <label>Qual plataforma?</label>
        <input type="text" id="trabFormOrigemPlataforma" placeholder="Ex: Squid, Inbazz, BrandLovers..." value="${v("origem_plataforma")}">
      </div>

      <div class="ugc-campo"><label>Valor (R$)</label><input type="number" step="0.01" id="ugcCampoValor" placeholder="1200" value="${t && t.valor != null ? Number(t.valor) : ""}"></div>
      <div class="ugc-campo"><label>Data do fechamento</label><input type="date" id="ugcCampoDataFechamento" value="${v("data_fechamento")}"></div>
      <div class="ugc-campo"><label>Data de entrega do conteúdo</label><input type="date" id="ugcCampoDataEntrega" value="${v("data_entrega")}"></div>
      <div class="ugc-campo trab-bloco-influ${fm.tipo === "influ" ? "" : " oculto"}"><label>Data da postagem</label><input type="date" id="trabFormDataPostagem" value="${v("data_postagem")}"></div>
    </div>

    <div class="trab-secao">
      <h3>Pagamento</h3>
      <div class="ugc-form-grade" style="margin-top:4px;">
        <div class="ugc-campo">
          <label>Condição de pagamento</label>
          <select id="trabFormCondicao">
            <option value="">Selecione</option>
            ${TRAB_CONDICOES.map(([k, n]) => `<option value="${k}" ${t && t.pagamento_condicao === k ? "selected" : ""}>${n}</option>`).join("")}
          </select>
        </div>
        <div class="ugc-campo${t && t.pagamento_condicao === "outro" ? "" : " oculto"}" id="trabFormCondicaoOutroWrap">
          <label>Qual condição?</label>
          <input type="text" id="trabFormCondicaoOutro" value="${v("pagamento_condicao_outro")}" placeholder="Escreva a condição">
        </div>
        <div class="ugc-campo"><label>Data prevista de pagamento</label><input type="date" id="ugcCampoDataPagamento" value="${v("data_pagamento_prevista")}"></div>
        <div class="ugc-campo largo">
          <label>Situação</label>
          ${trabToggleHtml("trabFormSituacao", TRAB_SITUACOES, fm.situacao)}
        </div>
        <div class="ugc-campo largo">
          <label>Emite nota fiscal?</label>
          ${trabToggleHtml("trabFormEmiteNf", [["sim", "Sim"], ["nao", "Não"]], fm.emiteNf)}
          <p class="ugc-nota-mini">"Sim" faz o trabalho aparecer na lista de vínculo quando você cadastrar a nota em Administrativo → Notas Fiscais.</p>
        </div>
        <div class="ugc-campo${fm.situacao === "parcial" || (t && t.data_pago_parcial) ? "" : " oculto"}" id="trabFormDataParcialWrap">
          <label>Recebi os primeiros 50% em</label>
          <input type="date" id="trabFormDataParcial" value="${v("data_pago_parcial")}">
        </div>
        <div class="ugc-campo${fm.situacao === "pago" ? "" : " oculto"}" id="trabFormDataPagoWrap">
          <label>Data em que foi pago</label>
          <input type="date" id="trabFormDataPago" value="${v("data_pago")}">
        </div>
      </div>
      <p class="ugc-nota-mini">A situação mexe no Financeiro PJ: 50% pago divide o lançamento em duas metades (uma recebida, outra a receber).</p>
    </div>

    <div class="trab-secao">
      <h3>Contrato e tráfego pago</h3>
      <div class="ugc-form-grade" style="margin-top:4px;">
        <div class="ugc-campo largo">
          <label>Contrato ativo?</label>
          ${trabToggleHtml("ugcContratoAtivoToggle", [["sim", "Sim"], ["nao", "Não"]], fm.contrato ? "sim" : "nao")}
        </div>
        <!-- Arquivo do contrato: aparece com "Sim" (com "Não" só some — o arquivo salvo não é apagado) -->
        <div class="ugc-campo largo${fm.contrato ? "" : " oculto"}" id="trabFormContrato"></div>
        <input type="file" id="trabFormContratoInput" accept="application/pdf,image/*" class="oculto">
        <div class="ugc-campo"><label>Início do tráfego pago</label><input type="date" id="ugcCampoTrafegoInicio" value="${v("trafego_pago_inicio")}"></div>
        <div class="ugc-campo"><label>Fim do tráfego pago</label><input type="date" id="ugcCampoTrafegoFim" value="${v("trafego_pago_fim")}"></div>
      </div>
    </div>

    <div class="trab-form-rodape">
      <button type="button" class="btn-fantasma" data-trab-acao="cancelar">Cancelar</button>
      <button type="button" class="botao-add-tarefa" id="ugcBotaoAdicionar">${t ? "Salvar alterações" : "Adicionar trabalho"}</button>
    </div>`;

  // Cliente: seletor com a bolinha da logo
  const select = document.getElementById("ugcCampoClienteId");
  preencherSelectClienteUgc(select, t ? t.cliente_id : "");
  trabMelhorarSelectCliente(select, { comNovo: true, aoCadastrarNovo: () => { ugcClienteRapidoAtivo = true; } });

  trabRenderFormatos();
  if (t) trabPreencherEtapasForm(etapaAtual);
  trabLigarEventosForm(caixa, t);
  caixa.scrollTop = 0;
}

function trabPreencherEtapasForm(valor){
  const sel = document.getElementById("trabFormEtapa");
  if (!sel) return;
  const seq = TRAB_SEQ[trabEstado.form.tipo];
  const atual = seq.includes(valor) ? valor : (sel.value && seq.includes(sel.value) ? sel.value : seq[0]);
  sel.innerHTML = seq.map(e => `<option value="${e}" ${e === atual ? "selected" : ""}>${TRAB_ETAPAS[e].nome}</option>`).join("");
}

function trabRenderFormatos(){
  const caixa = document.getElementById("trabFormFormatos");
  if (!caixa || !trabEstado.form) return;
  const nomes = (trabFormatosCache || TRAB_FORMATOS_PADRAO.map(n => ({ nome: n }))).map(f => f.nome);
  // Formato salvo no trabalho que não está mais na lista continua aparecendo
  trabEstado.form.formatos.forEach(n => { if (!nomes.includes(n)) nomes.push(n); });
  caixa.innerHTML = nomes.map(n =>
    `<button type="button" class="trab-chip${trabEstado.form.formatos.has(n) ? " ativo" : ""}" data-trab-formato="${trabAttr(n)}">${trabEsc(n)}</button>`).join("");
  caixa.querySelectorAll("[data-trab-formato]").forEach(b => b.addEventListener("click", () => {
    const n = b.dataset.trabFormato;
    if (trabEstado.form.formatos.has(n)) trabEstado.form.formatos.delete(n); else trabEstado.form.formatos.add(n);
    b.classList.toggle("ativo");
  }));
}

async function trabCarregarFormatos(){
  if (trabFormatosCache) return trabFormatosCache;
  try {
    const { data, error } = await Auth.client.from("painel_ugc_formatos").select("*").order("ordem").order("nome");
    if (error) throw error;
    trabFormatosCache = data || [];
  } catch (e) {
    console.error("Erro ao carregar formatos de vídeo:", e);
    trabFormatosCache = TRAB_FORMATOS_PADRAO.map((nome, i) => ({ nome, ordem: i }));
  }
  return trabFormatosCache;
}

async function trabAdicionarFormato(){
  const input = document.getElementById("trabFormFormatoNovo");
  const nome = (input.value || "").trim();
  if (!nome) return;
  await trabCarregarFormatos();
  if (!trabFormatosCache.some(f => trabSemAcento(f.nome) === trabSemAcento(nome))){
    const ordem = trabFormatosCache.reduce((m, f) => Math.max(m, f.ordem || 0), 0) + 1;
    const { data, error } = await Auth.client.from("painel_ugc_formatos").insert({ nome, ordem }).select();
    if (error){ alert("Não deu pra salvar o formato novo: " + error.message); return; }
    trabFormatosCache = trabFormatosCache.concat(data);
  }
  const existente = trabFormatosCache.find(f => trabSemAcento(f.nome) === trabSemAcento(nome));
  trabEstado.form.formatos.add(existente ? existente.nome : nome);
  input.value = "";
  trabRenderFormatos();
}

function trabLigarEventosForm(caixa, t){
  const fm = trabEstado.form;
  caixa.querySelectorAll("[data-trab-fechar]").forEach(b => b.addEventListener("click", trabFecharJanela));
  caixa.querySelectorAll('[data-trab-acao="cancelar"]').forEach(b => b.addEventListener("click", () => {
    if (t){ trabEstado.modo = "ver"; trabEstado.form = null; trabRenderJanela(); } else trabFecharJanela();
  }));
  const toggle = (id, aoMudar) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.querySelectorAll("span").forEach(s => s.addEventListener("click", () => {
      el.querySelectorAll("span").forEach(x => x.classList.toggle("ativo", x === s));
      aoMudar(s.dataset.valor);
    }));
  };
  const mostrar = (seletor, sim) => caixa.querySelectorAll(seletor).forEach(el => el.classList.toggle("oculto", !sim));
  toggle("trabFormTipo", (v) => {
    fm.tipo = v;
    mostrar(".trab-bloco-influ", v === "influ");
    mostrar(".trab-bloco-collab", v === "influ" && fm.collab);
    document.getElementById("trabFormTipoNota").textContent = v === "ugc" ? "O vídeo é só entregue pra marca, não é postado no seu perfil." : "O conteúdo é postado no seu perfil.";
    trabPreencherEtapasForm(document.getElementById("trabFormEtapa")?.value);
  });
  toggle("trabFormPlataforma", (v) => { fm.plataforma = v; });
  toggle("trabFormEmiteNf", (v) => { fm.emiteNf = v; });
  toggle("trabFormPublicacao", (v) => { fm.publicacao = v; });
  toggle("trabFormCollab", (v) => { fm.collab = v === "sim"; mostrar(".trab-bloco-collab", fm.tipo === "influ" && fm.collab); });
  toggle("ugcOrigemToggle", (v) => { fm.origem = v; document.getElementById("trabFormPlataformaOrigemWrap").classList.toggle("oculto", v !== "Plataforma"); });
  toggle("ugcContratoAtivoToggle", (v) => {
    fm.contrato = v === "sim";
    document.getElementById("trabFormContrato").classList.toggle("oculto", !fm.contrato);
  });
  // Contrato: escolher / trocar arquivo (sobe pro Storage só quando salvar o trabalho)
  document.getElementById("trabFormContratoInput").addEventListener("change", (e) => {
    const arq = e.target.files[0];
    e.target.value = "";
    if (!arq) return;
    if (!/^(application\/pdf|image\/)/.test(arq.type)){ alert("Anexe o contrato em PDF ou imagem."); return; }
    fm.contratoNovo = arq;
    fm.contratoRemover = false;
    trabRenderContratoForm(t);
  });
  trabRenderContratoForm(t);
  toggle("trabFormSituacao", (v) => {
    fm.situacao = v;
    document.getElementById("trabFormDataParcialWrap").classList.toggle("oculto", !(v === "parcial" || document.getElementById("trabFormDataParcial").value));
    document.getElementById("trabFormDataPagoWrap").classList.toggle("oculto", v !== "pago");
    if (v === "parcial" && !document.getElementById("trabFormDataParcial").value) document.getElementById("trabFormDataParcial").value = trabHojeISO();
    if (v === "pago" && !document.getElementById("trabFormDataPago").value) document.getElementById("trabFormDataPago").value = trabHojeISO();
  });
  document.getElementById("trabFormCondicao").addEventListener("change", (e) => {
    document.getElementById("trabFormCondicaoOutroWrap").classList.toggle("oculto", e.target.value !== "outro");
  });
  document.getElementById("trabFormFormatoAdd").addEventListener("click", trabAdicionarFormato);
  document.getElementById("trabFormFormatoNovo").addEventListener("keydown", (e) => { if (e.key === "Enter"){ e.preventDefault(); trabAdicionarFormato(); } });
  document.getElementById("ugcBotaoAdicionar").addEventListener("click", () => t ? salvarEdicaoUgc(t.id) : criarTrabalhoUgc());
}

// Bloco do arquivo do contrato dentro do formulário.
function trabRenderContratoForm(t){
  const fm = trabEstado.form;
  const caixa = document.getElementById("trabFormContrato");
  if (!caixa || !fm) return;
  const salvo = t && t.contrato_arquivo_url && !fm.contratoRemover;
  const nome = fm.contratoNovo ? fm.contratoNovo.name : (salvo ? (t.contrato_arquivo_nome || "Contrato anexado") : "");
  caixa.innerHTML = `
    <label>Arquivo do contrato</label>
    ${nome ? `
      <div class="trab-contrato-arquivo">
        <span class="trab-contrato-nome">📎 ${trabEsc(nome)}${fm.contratoNovo ? ` <span class="ugc-nota-mini">(será salvo ao clicar em ${t ? "Salvar alterações" : "Adicionar trabalho"})</span>` : ""}</span>
        <div class="trab-contrato-botoes">
          <button type="button" class="btn-fantasma" data-contrato="ver">👁 Ver contrato</button>
          <button type="button" class="btn-fantasma" data-contrato="trocar">Trocar</button>
          <button type="button" class="btn-fantasma perigo" data-contrato="remover">🗑 Remover</button>
        </div>
      </div>` : `
      <button type="button" class="btn-fantasma trab-contrato-anexar" data-contrato="anexar">📎 Anexar contrato <span class="ugc-nota-mini">(PDF ou imagem)</span></button>`}
    <p class="ugc-nota-mini">O contrato anexado também aparece em Administrativo → Jurídico → Contratos.</p>`;
  const input = document.getElementById("trabFormContratoInput");
  caixa.querySelectorAll("[data-contrato]").forEach(b => b.addEventListener("click", () => {
    const acao = b.dataset.contrato;
    if (acao === "anexar" || acao === "trocar") input.click();
    if (acao === "ver"){
      if (fm.contratoNovo) window.open(URL.createObjectURL(fm.contratoNovo), "_blank");
      else if (t && t.contrato_arquivo_url) abrirArquivoJuridico(t.contrato_arquivo_url);
    }
    if (acao === "remover"){
      if (!confirm("Remover o contrato desse trabalho?")) return;
      fm.contratoNovo = null;
      fm.contratoRemover = !!(t && t.contrato_arquivo_url);
      trabRenderContratoForm(t);
    }
  }));
}

// Sobe o contrato escolhido no formulário e devolve os campos pra gravar no trabalho
// ({} = nada mudou; null = falhou o envio).
async function trabCamposContratoDoForm(){
  const fm = trabEstado.form;
  if (fm.contratoNovo){
    const enviado = await enviarArquivoJuridico(fm.contratoNovo, "contratos");
    if (!enviado) return null;
    return { contrato_arquivo_url: enviado.url, contrato_arquivo_nome: enviado.nome };
  }
  if (fm.contratoRemover) return { contrato_arquivo_url: null, contrato_arquivo_nome: null };
  return {};
}

function trabLerForm(){
  const fm = trabEstado.form;
  const val = (id) => { const el = document.getElementById(id); return el ? (el.value || "").trim() : ""; };
  const condicao = val("trabFormCondicao") || null;
  return {
    tipo: fm.tipo,
    plataforma: fm.tipo === "influ" ? fm.plataforma : null,
    publicacao: fm.tipo === "influ" ? fm.publicacao : null,
    collab: fm.tipo === "influ" ? fm.collab : false,
    collab_combinado: fm.tipo === "influ" && fm.collab ? (val("trabFormCollabCombinado") || null) : null,
    tipo_trabalho: val("ugcCampoTipo") || null,
    formatos: [...fm.formatos],
    origem: fm.origem,
    origem_plataforma: fm.origem === "Plataforma" ? (val("trabFormOrigemPlataforma") || null) : null,
    valor: parseFloat(val("ugcCampoValor")) || null,
    data_fechamento: val("ugcCampoDataFechamento") || null,
    data_entrega: val("ugcCampoDataEntrega") || null,
    data_postagem: fm.tipo === "influ" ? (val("trabFormDataPostagem") || null) : null,
    pagamento_condicao: condicao,
    pagamento_condicao_outro: condicao === "outro" ? (val("trabFormCondicaoOutro") || null) : null,
    data_pagamento_prevista: val("ugcCampoDataPagamento") || null,
    contrato_ativo: fm.contrato,
    emite_nf: fm.emiteNf === "sim" ? true : fm.emiteNf === "nao" ? false : null,
    trafego_pago_inicio: val("ugcCampoTrafegoInicio") || null,
    trafego_pago_fim: val("ugcCampoTrafegoFim") || null
  };
}

async function criarTrabalhoUgc(){
  const clienteId = document.getElementById("ugcCampoClienteId").value;
  if (!clienteId){ alert("Escolha o cliente (ou cadastre um novo) antes de adicionar o trabalho."); return; }
  const cliente = clientesCache.find(c => c.id === clienteId);
  const fm = trabEstado.form;
  const dados = { ...trabLerForm(), cliente_id: clienteId, marca: cliente ? cliente.nome_marca : "", etapa: "novo_lead", pagamento_situacao: "pendente" };
  const datas = { parcial: document.getElementById("trabFormDataParcial").value || null, pago: document.getElementById("trabFormDataPago").value || null };

  const botao = document.getElementById("ugcBotaoAdicionar");
  botao.disabled = true; botao.textContent = "Salvando...";
  const camposContrato = await trabCamposContratoDoForm();
  if (camposContrato === null){ botao.disabled = false; botao.textContent = "Adicionar trabalho"; return; } // erro no envio já avisado
  Object.assign(dados, camposContrato);
  const { data: inserido, error } = await Auth.client.from("painel_ugc_trabalhos").insert(dados).select();
  if (error || !inserido || !inserido[0]){
    botao.disabled = false; botao.textContent = "Adicionar trabalho";
    alert("Não deu pra salvar o trabalho: " + (error?.message || "tente de novo."));
    return;
  }
  ugcCache = ugcCache.concat(inserido);
  if (camposContrato.contrato_arquivo_url){ try { renderizarJuridico(); } catch (e) {} }
  // Daqui pra frente o trabalho JÁ ESTÁ SALVO: se algo falhar ao mostrar, avisa em vez de
  // deixar o botão preso em "Salvando..." (e ela não tenta salvar de novo, duplicando).
  try {
    // Já fechou pagando (50% ou tudo)? Lança no Financeiro PJ.
    if (fm.situacao !== "pendente") await trabAplicarSituacao(inserido[0].id, fm.situacao, datas);
    trabEstado.form = null;
    trabAbrir(inserido[0].id);
    renderizarUgcCreator();
  } catch (e) {
    console.error("Trabalho salvo, mas deu erro ao mostrar:", e);
    trabFecharJanela();
    try { renderizarUgcCreator(); } catch (e2) {}
    alert("O trabalho foi salvo, mas deu um erro ao abrir a janela dele. Atualize a página (F5) pra ver.");
  }
}

async function salvarEdicaoUgc(id){
  const atual = ugcCache.find(t => t.id === id);
  if (!atual) return;
  const fm = trabEstado.form;
  const clienteId = document.getElementById("ugcCampoClienteId").value || null;
  const cliente = clienteId ? clientesCache.find(c => c.id === clienteId) : null;
  const campos = { ...trabLerForm(), cliente_id: clienteId, marca: cliente ? cliente.nome_marca : atual.marca };
  const novaEtapa = document.getElementById("trabFormEtapa")?.value;
  if (novaEtapa && novaEtapa !== trabEtapa(atual)) campos.etapa = novaEtapa;
  // Indo pra "Aprovado, aguardando postagem" sem data da postagem: pede a data.
  if (campos.etapa === "aguardando_postagem" && !campos.data_postagem){
    const data = await trabPerguntarData("Quando vai ser a postagem?", "");
    if (data === null) return;
    if (data) campos.data_postagem = data;
  }
  const datas = { parcial: document.getElementById("trabFormDataParcial").value || null, pago: document.getElementById("trabFormDataPago").value || null };

  const botao = document.getElementById("ugcBotaoAdicionar");
  botao.disabled = true; botao.textContent = "Salvando...";
  const camposContrato = await trabCamposContratoDoForm();
  if (camposContrato === null){ botao.disabled = false; botao.textContent = "Salvar alterações"; return; }
  Object.assign(campos, camposContrato);
  const ok = await atualizarTrabalhoUgc(id, campos);
  if (ok && Object.keys(camposContrato).length) renderizarJuridico(); // Jurídico → Contratos
  if (!ok){ botao.disabled = false; botao.textContent = "Salvar alterações"; alert("Não deu pra salvar. Tenta de novo."); return; }

  const atualizado = ugcCache.find(t => t.id === id);
  const mudouSituacao = fm.situacao !== trabSituacao(atualizado);
  const mudouDatas = (fm.situacao === "parcial" && datas.parcial !== (atualizado.data_pago_parcial || null)) ||
                     (fm.situacao === "pago" && datas.pago !== (atualizado.data_pago || null));
  if (mudouSituacao || mudouDatas) await trabAplicarSituacao(id, fm.situacao, datas);

  trabEstado.modo = "ver";
  trabEstado.form = null;
  renderizarUgcCreator();
}

/* =========================================================================
   MUDAR DE ETAPA
   ========================================================================= */
async function trabMover(id, direcao){
  const t = ugcCache.find(x => x.id === id);
  if (!t) return;
  const seq = TRAB_SEQ[trabTipo(t)];
  const pos = seq.indexOf(trabEtapa(t));
  const nova = seq[pos + direcao];
  if (!nova) return;
  await trabMudarEtapa(id, nova);
}

async function trabMudarEtapa(id, etapa){
  const t = ugcCache.find(x => x.id === id);
  if (!t) return;
  const campos = { etapa };
  // Influenciadora indo pra "Aprovado, aguardando postagem": pede a data da postagem.
  if (etapa === "aguardando_postagem"){
    const data = await trabPerguntarData("Quando vai ser a postagem?", t.data_postagem || "");
    if (data === null) return; // cancelou
    if (data) campos.data_postagem = data;
  }
  await atualizarTrabalhoUgc(id, campos);
}

// Janelinha simples com um campo de data. Devolve "AAAA-MM-DD", "" (sem data) ou null (cancelou).
function trabPerguntarData(titulo, valorInicial, textoBotao){
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "trab-overlay trab-overlay-pergunta";
    overlay.innerHTML = `
      <div class="trab-pergunta" role="dialog" aria-modal="true">
        <h3>${trabEsc(titulo)}</h3>
        <input type="date" value="${trabAttr(valorInicial || "")}">
        <div class="trab-form-rodape">
          <button type="button" class="btn-fantasma" data-r="cancelar">Cancelar</button>
          <button type="button" class="botao-add-tarefa" data-r="ok">${trabEsc(textoBotao || "Salvar")}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const input = overlay.querySelector("input");
    input.focus();
    const fim = (v) => { overlay.remove(); resolve(v); };
    overlay.querySelector('[data-r="cancelar"]').addEventListener("click", () => fim(null));
    overlay.querySelector('[data-r="ok"]').addEventListener("click", () => fim(input.value || ""));
    overlay.addEventListener("click", (e) => { if (e.target === overlay) fim(null); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") fim(input.value || ""); if (e.key === "Escape") fim(null); });
  });
}

async function aprovarRoteiroUgc(id){
  const t = ugcCache.find(x => x.id === id);
  const campos = { roteiro_aprovado: true, roteiro_ajustes_pedidos: false };
  if (t && trabEtapa(t) === "roteiro") campos.etapa = "gravar";
  await atualizarTrabalhoUgc(id, campos);
}
// Compatibilidade com nomes antigos
async function avancarEtapaUgc(id){ return trabMover(id, 1); }
async function salvarRoteiroUgc(id, texto){ await atualizarTrabalhoUgc(id, { roteiro_texto: texto }); }
async function salvarBriefingUgc(id, url){ await atualizarTrabalhoUgc(id, { briefing_url: url }); }

/* =========================================================================
   SALVAR NO BANCO + SINCRONIA COM O FINANCEIRO PJ
   ========================================================================= */
async function atualizarTrabalhoUgc(id, campos){
  const { error } = await Auth.client.from("painel_ugc_trabalhos").update(campos).eq("id", id);
  if (error){ console.error("Erro ao salvar trabalho:", error); return false; }
  const registro = ugcCache.find(t => t.id === id);
  if (registro){
    Object.assign(registro, campos);
    // O gatilho do banco marca "enviado_marca_em"; aqui só espelha pra mostrar na hora.
    if (campos.etapa && TRAB_COM_MARCA.slice(0, 2).includes(campos.etapa)) registro.enviado_marca_em = new Date().toISOString();
    const camposLigados = ["marca", "tipo_trabalho", "valor", "data_pagamento_prevista"];
    if (registro.negocio_lancamento_id && camposLigados.some(c => c in campos)) await trabSincronizarLancamentos(registro);
  }
  renderizarUgcCreator();
  return true;
}

function trabDescricaoLancamento(t, sufixo){
  const base = t.tipo_trabalho ? `${t.marca} — ${t.tipo_trabalho}` : t.marca;
  return sufixo ? `${base} (${sufixo})` : base;
}
const trabMetade = (v) => Math.round((Number(v) || 0) * 50) / 100;

// Grava (cria ou atualiza) um lançamento. Se o id salvo não existe mais (apagado no
// Financeiro), cria um novo. Devolve o id ou null.
async function trabGravarLancamento(idAtual, dados, dataCriacao){
  const existe = idAtual && negocioCache.some(n => n.id === idAtual);
  if (existe){
    const { error } = await Auth.client.from("negocio_lancamentos").update(dados).eq("id", idAtual);
    if (error){ alert("Não deu pra atualizar o Financeiro PJ: " + error.message); return null; }
    const registro = negocioCache.find(n => n.id === idAtual);
    if (registro) Object.assign(registro, dados);
    return idAtual;
  }
  const { data, error } = await Auth.client.from("negocio_lancamentos")
    .insert({ tipo: "ganho", data: dataCriacao || trabHojeISO(), ...dados }).select();
  if (error || !data || !data[0]){ alert("Não deu pra lançar no Financeiro PJ: " + (error?.message || "")); return null; }
  negocioCache = negocioCache.concat(data);
  return data[0].id;
}
async function trabApagarLancamento(id){
  if (!id) return;
  const { error } = await Auth.client.from("negocio_lancamentos").delete().eq("id", id);
  if (!error) negocioCache = negocioCache.filter(n => n.id !== id);
}

// Mantém descrição/valor/data prevista dos lançamentos ligados em dia quando o trabalho muda.
async function trabSincronizarLancamentos(t){
  const s = trabSituacao(t);
  const dividido = !!t.negocio_lancamento_2_id;
  const d1 = { descricao: trabDescricaoLancamento(t, dividido ? "1ª metade" : null), valor: dividido ? trabMetade(t.valor) : t.valor };
  if (!dividido && s !== "pago") d1.data_prevista_recebimento = t.data_pagamento_prevista || null;
  await trabGravarLancamento(t.negocio_lancamento_id, d1);
  if (dividido){
    const d2 = { descricao: trabDescricaoLancamento(t, "2ª metade"), valor: (Number(t.valor) || 0) - trabMetade(t.valor) };
    if (s !== "pago") d2.data_prevista_recebimento = t.data_pagamento_prevista || null;
    await trabGravarLancamento(t.negocio_lancamento_2_id, d2);
  }
  renderizarTudoNegocio();
}

// Botões "A pagar" / "50% pago" / "Pago" da janela.
async function trabMudarSituacao(id, situacao){
  const t = ugcCache.find(x => x.id === id);
  if (!t) return;
  const datas = {};
  if (situacao === "parcial"){
    const d = await trabPerguntarData("Em que dia você recebeu os primeiros 50%?", t.data_pago_parcial || trabHojeISO(), "Confirmar");
    if (d === null) return;
    datas.parcial = d || trabHojeISO();
  }
  if (situacao === "pago"){
    const d = await trabPerguntarData("Em que dia o pagamento foi feito?", t.data_pago || trabHojeISO(), "Confirmar");
    if (d === null) return;
    datas.pago = d || trabHojeISO();
  }
  await trabAplicarSituacao(id, situacao, datas);
}

// Coração do pagamento. Muda só a etiqueta (nunca a coluna) e acerta o Financeiro PJ:
//  - Pendente: um lançamento "a receber" com o valor inteiro.
//  - 50% pago: dois lançamentos — 1ª metade recebida (na data em que recebeu) e
//    2ª metade a receber (na data prevista).
//  - Pago: a 2ª metade (ou o lançamento único) vira recebido, na data do pagamento.
async function trabAplicarSituacao(id, situacao, datas){
  const t = ugcCache.find(x => x.id === id);
  if (!t) return;
  datas = datas || {};
  const valor = Number(t.valor) || 0;
  const criacao = t.data_fechamento || trabHojeISO();
  const campos = { pagamento_situacao: situacao };

  if (situacao === "pendente"){
    if (t.negocio_lancamento_2_id){ await trabApagarLancamento(t.negocio_lancamento_2_id); campos.negocio_lancamento_2_id = null; }
    const id1 = await trabGravarLancamento(t.negocio_lancamento_id,
      { descricao: trabDescricaoLancamento(t), valor, recebido: false, data_prevista_recebimento: t.data_pagamento_prevista || null }, criacao);
    if (!id1) return;
    Object.assign(campos, { negocio_lancamento_id: id1, status_pagamento: "a_pagar", data_pago: null, data_pago_parcial: null });
  }

  if (situacao === "parcial"){
    const dataParcial = datas.parcial || t.data_pago_parcial || trabHojeISO();
    const id1 = await trabGravarLancamento(t.negocio_lancamento_id,
      { descricao: trabDescricaoLancamento(t, "1ª metade"), valor: trabMetade(valor), recebido: true, data: dataParcial, data_prevista_recebimento: null }, dataParcial);
    if (!id1) return;
    const id2 = await trabGravarLancamento(t.negocio_lancamento_2_id,
      { descricao: trabDescricaoLancamento(t, "2ª metade"), valor: valor - trabMetade(valor), recebido: false, data_prevista_recebimento: t.data_pagamento_prevista || null }, criacao);
    if (!id2) return;
    Object.assign(campos, { negocio_lancamento_id: id1, negocio_lancamento_2_id: id2, status_pagamento: "a_pagar", data_pago_parcial: dataParcial, data_pago: null });
  }

  if (situacao === "pago"){
    const dataPago = datas.pago || t.data_pago || trabHojeISO();
    if (t.negocio_lancamento_2_id && negocioCache.some(n => n.id === t.negocio_lancamento_2_id)){
      const id2 = await trabGravarLancamento(t.negocio_lancamento_2_id, { recebido: true, data: dataPago, data_prevista_recebimento: null }, dataPago);
      if (!id2) return;
    } else {
      const id1 = await trabGravarLancamento(t.negocio_lancamento_id,
        { descricao: trabDescricaoLancamento(t), valor, recebido: true, data: dataPago, data_prevista_recebimento: null }, dataPago);
      if (!id1) return;
      campos.negocio_lancamento_id = id1;
      campos.negocio_lancamento_2_id = null;
    }
    Object.assign(campos, { status_pagamento: "pago", data_pago: dataPago });
  }

  const { error } = await Auth.client.from("painel_ugc_trabalhos").update(campos).eq("id", id);
  if (error){ alert("O Financeiro PJ foi atualizado, mas não deu pra salvar a etiqueta do trabalho: " + error.message); return; }
  Object.assign(t, campos);
  renderizarUgcCreator();
  renderizarTudoNegocio();
  renderizarNotificacoesPopup();
}

// Compatibilidade: "A pagar" → Pendente, "Pago" → Pago.
async function marcarPagamentoUgc(id, status){
  return trabAplicarSituacao(id, status === "pago" ? "pago" : "pendente", { pago: trabHojeISO() });
}

// Chamado pelo Financeiro PJ quando o ✓ de "recebido" de um lançamento muda:
// acerta a etiqueta do trabalho ligado (sem mexer na coluna).
async function trabAoAlternarRecebido(lancamentoId, recebido){
  const t = ugcCache.find(x => x.negocio_lancamento_id === lancamentoId || x.negocio_lancamento_2_id === lancamentoId);
  if (!t) return;
  let situacao;
  if (t.negocio_lancamento_2_id){
    const r1 = !!(negocioCache.find(n => n.id === t.negocio_lancamento_id) || {}).recebido;
    const r2 = !!(negocioCache.find(n => n.id === t.negocio_lancamento_2_id) || {}).recebido;
    situacao = r1 && r2 ? "pago" : (r1 || r2) ? "parcial" : "pendente";
  } else {
    situacao = recebido ? "pago" : "pendente";
  }
  const campos = { pagamento_situacao: situacao, status_pagamento: situacao === "pago" ? "pago" : "a_pagar" };
  if (situacao === "pago" && !t.data_pago) campos.data_pago = trabHojeISO();
  if (situacao !== "pago") campos.data_pago = null;
  const { error } = await Auth.client.from("painel_ugc_trabalhos").update(campos).eq("id", t.id);
  if (!error){ Object.assign(t, campos); renderizarUgcCreator(); }
}

/* ---------------------------- Contrato, NF, remover ---------------------------- */
async function enviarContratoUgc(id, file){
  const enviado = await enviarArquivoJuridico(file, "contratos");
  if (!enviado) return;
  await atualizarTrabalhoUgc(id, { contrato_arquivo_url: enviado.url, contrato_arquivo_nome: enviado.nome });
  if (trabEstado.modo === "editar") trabAbrirForm(id);
  renderizarJuridico();
}

async function removerContratoUgc(id){
  if (!window.confirm("Remover o contrato anexado desse trabalho? Essa ação não pode ser desfeita.")) return;
  await atualizarTrabalhoUgc(id, { contrato_arquivo_url: null, contrato_arquivo_nome: null });
  if (trabEstado.modo === "editar") trabAbrirForm(id);
  renderizarJuridico();
}

async function enviarNotaFiscalUgc(id, file){
  const item = ugcCache.find(t => t.id === id);
  if (!item) return;
  const enviado = await enviarArquivoJuridico(file, "notas-fiscais");
  if (!enviado) return;
  const dadosNf = { data_emissao: formatarDataISO(new Date()), cliente_id: item.cliente_id || null, valor: item.valor, arquivo_url: enviado.url, arquivo_nome: enviado.nome };
  let notaFiscalId = item.nota_fiscal_id;
  if (notaFiscalId){
    const { error } = await Auth.client.from("painel_notas_fiscais").update(dadosNf).eq("id", notaFiscalId);
    if (error) return;
    const registro = notasFiscaisCache.find(n => n.id === notaFiscalId);
    if (registro) Object.assign(registro, dadosNf);
  } else {
    const { data: inserido, error } = await Auth.client.from("painel_notas_fiscais").insert(dadosNf).select();
    if (error || !inserido || !inserido[0]) return;
    notasFiscaisCache = notasFiscaisCache.concat(inserido);
    notaFiscalId = inserido[0].id;
  }
  await atualizarTrabalhoUgc(id, { nf_arquivo_url: enviado.url, nf_arquivo_nome: enviado.nome, nota_fiscal_id: notaFiscalId });
  renderizarNotasFiscais();
}

// Remove o trabalho e o que ele criou: lançamentos no Financeiro PJ e nota fiscal.
async function removerTrabalhoUgc(id){
  const item = ugcCache.find(t => t.id === id);
  if (!item) return;
  if (!window.confirm(`Remover o trabalho de "${item.marca}"? Se ele já tiver lançamento no Financeiro PJ ou nota fiscal ligada, eles também serão removidos. Essa ação não pode ser desfeita.`)) return;
  const { error } = await Auth.client.from("painel_ugc_trabalhos").delete().eq("id", id);
  if (error){ alert("Não deu pra remover. Tenta de novo."); return; }
  await trabApagarLancamento(item.negocio_lancamento_id);
  await trabApagarLancamento(item.negocio_lancamento_2_id);
  if (item.nota_fiscal_id){
    const { error: erroNf } = await Auth.client.from("painel_notas_fiscais").delete().eq("id", item.nota_fiscal_id);
    if (!erroNf){ notasFiscaisCache = notasFiscaisCache.filter(n => n.id !== item.nota_fiscal_id); renderizarNotasFiscais(); }
  }
  ctbAoRemoverTrabalho(id); // custos e saídas dos custos (o banco apaga junto)
  ugcCache = ugcCache.filter(t => t.id !== id);
  trabFecharJanela();
  renderizarUgcCreator();
  renderizarTudoNegocio();
  renderizarNotificacoesPopup();
}

/* ---------------------------- Roteiros ligados ---------------------------- */
function trabCopiarLinkRoteiro(roteiroId){
  const r = roteirosCache.find(x => x.id === roteiroId);
  if (!r || !r.link_token) return;
  navigator.clipboard.writeText(`${LINK_PUBLICO_ROTEIRO_BASE}${r.link_token}`)
    .then(() => alert("Link da marca copiado! É só colar no WhatsApp ou no e-mail."))
    .catch(() => alert("Não deu pra copiar automaticamente."));
}
function trabAbrirRoteiro(roteiroId){
  trabFecharJanela();
  trocarAba("roteiros");
  if (typeof trocarSubAbaRoteiro === "function") trocarSubAbaRoteiro("aprovacao");
  iniciarEdicaoRoteiro(roteiroId);
}
function trabNovoRoteiroPara(trabalhoId){
  const t = ugcCache.find(x => x.id === trabalhoId);
  if (!t) return;
  trabFecharJanela();
  trocarAba("roteiros");
  if (typeof trocarSubAbaRoteiro === "function") trocarSubAbaRoteiro("aprovacao");
  abrirFormNovoRoteiro();
  const selCliente = document.getElementById("roteiroCampoCliente");
  if (selCliente && t.cliente_id){
    selCliente.value = t.cliente_id;
    selCliente.dispatchEvent(new Event("change"));
  }
  preencherSelectTrabalhoRoteiro(t.id);
}

/* =========================================================================
   SELETOR DE CLIENTE COM A BOLINHA DA LOGO
   Melhora um <select> comum: o select continua existindo (escondido) e guardando
   o valor — quem lia select.value continua funcionando igual.
   ========================================================================= */
function trabMelhorarSelectCliente(select, opcoes){
  if (!select) return;
  opcoes = opcoes || {};
  let widget = select._trabWidget;
  if (!widget){
    widget = document.createElement("div");
    widget.className = "trab-sel";
    widget.innerHTML = `
      <button type="button" class="trab-sel-botao"></button>
      <div class="trab-sel-menu oculto">
        <input type="search" class="trab-sel-busca" placeholder="Buscar marca...">
        <div class="trab-sel-lista"></div>
      </div>`;
    select.insertAdjacentElement("afterend", widget);
    select.classList.add("trab-sel-escondido");
    select._trabWidget = widget;
    const botao = widget.querySelector(".trab-sel-botao");
    const menu = widget.querySelector(".trab-sel-menu");
    const busca = widget.querySelector(".trab-sel-busca");
    botao.addEventListener("click", (e) => {
      e.stopPropagation();
      const abrir = menu.classList.contains("oculto");
      document.querySelectorAll(".trab-sel-menu").forEach(m => m.classList.add("oculto"));
      if (abrir){ menu.classList.remove("oculto"); busca.value = ""; widget._renderLista(); busca.focus(); }
    });
    busca.addEventListener("input", () => widget._renderLista());
    busca.addEventListener("click", (e) => e.stopPropagation());
    document.addEventListener("click", (e) => { if (!widget.contains(e.target)) menu.classList.add("oculto"); });
    // Quando o painel reescreve as opções (ex.: cliente novo cadastrado), atualiza o botão.
    new MutationObserver(() => widget._renderBotao()).observe(select, { childList: true, subtree: true, attributes: true });
    select.addEventListener("change", () => widget._renderBotao());
  }
  widget._opcoes = opcoes;
  widget._renderBotao = () => {
    const c = select.value ? (clientesCache || []).find(x => x.id === select.value) : null;
    const textoOpcao = select.selectedOptions[0] ? select.selectedOptions[0].textContent : "";
    widget.querySelector(".trab-sel-botao").innerHTML = select.value
      ? `${trabMarcaHtml(c, textoOpcao)}<span class="trab-sel-seta">▾</span>`
      : `<span class="trab-sel-vazio">${trabEsc(textoOpcao || "Selecione o cliente")}</span><span class="trab-sel-seta">▾</span>`;
  };
  widget._renderLista = () => {
    const termo = trabSemAcento(widget.querySelector(".trab-sel-busca").value);
    const opts = [...select.options].filter(o => o.value);
    const filtradas = opts.filter(o => !termo || trabSemAcento(o.textContent).includes(termo));
    const lista = widget.querySelector(".trab-sel-lista");
    lista.innerHTML =
      (widget._opcoes.comNovo ? `<button type="button" class="trab-sel-item novo" data-novo>+ cadastrar cliente novo</button>` : "") +
      (widget._opcoes.permitirVazio ? `<button type="button" class="trab-sel-item" data-valor="">${trabEsc(select.options[0]?.textContent || "Nenhum")}</button>` : "") +
      (filtradas.length ? filtradas.map(o => {
        const c = (clientesCache || []).find(x => x.id === o.value);
        return `<button type="button" class="trab-sel-item${o.value === select.value ? " marcado" : ""}" data-valor="${trabAttr(o.value)}">${trabMarcaHtml(c, o.textContent)}</button>`;
      }).join("") : `<p class="trab-vazio">Nenhum cliente encontrado.</p>`);
    lista.querySelectorAll("[data-valor]").forEach(b => b.addEventListener("click", (e) => {
      e.stopPropagation();
      select.value = b.dataset.valor;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      widget.querySelector(".trab-sel-menu").classList.add("oculto");
    }));
    const novo = lista.querySelector("[data-novo]");
    if (novo) novo.addEventListener("click", (e) => {
      e.stopPropagation();
      widget.querySelector(".trab-sel-menu").classList.add("oculto");
      if (widget._opcoes.aoCadastrarNovo) widget._opcoes.aoCadastrarNovo();
      abrirModalCliente(null);
    });
  };
  widget._renderBotao();
}

/* =========================================================================
   LOGO NO CADASTRO DO CLIENTE (modal da aba Clientes, usado em todo lugar)
   ========================================================================= */
let trabLogoClienteAtual = null; // URL da logo no formulário de cliente aberto

function trabLogoClientePreencher(cliente){
  trabLogoClienteAtual = cliente ? (cliente.logo_url || null) : null;
  trabLogoClienteRender();
}
function trabLogoClienteValor(){ return trabLogoClienteAtual; }
function trabLogoClienteRender(){
  const nome = (document.getElementById("clienteCampoMarca")?.value || "").trim() || "?";
  const prev = document.getElementById("clienteLogoPrevia");
  if (!prev) return;
  prev.innerHTML = trabAvatarHtml(nome, trabLogoClienteAtual, "enorme");
  document.getElementById("clienteLogoBotao").textContent = trabLogoClienteAtual ? "Trocar logo" : "Enviar logo (PNG ou JPG)";
  document.getElementById("clienteLogoTirar").classList.toggle("oculto", !trabLogoClienteAtual);
}
async function trabLogoClienteEnviar(file){
  if (!file) return;
  if (!/^image\/(png|jpe?g)$/i.test(file.type)){ alert("Envie a logo em PNG ou JPG."); return; }
  const botao = document.getElementById("clienteLogoBotao");
  botao.disabled = true; botao.textContent = "Enviando...";
  const caminho = `logos/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
  const { error } = await Auth.client.storage.from("roteiros-midia").upload(caminho, file, { upsert: false });
  botao.disabled = false;
  if (error){ alert("Não deu pra enviar a logo agora: " + error.message); trabLogoClienteRender(); return; }
  trabLogoClienteAtual = Auth.client.storage.from("roteiros-midia").getPublicUrl(caminho).data.publicUrl;
  trabLogoClienteRender();
}
function trabConfigurarLogoCliente(){
  const input = document.getElementById("clienteLogoInput");
  if (!input) return;
  document.getElementById("clienteLogoBotao").addEventListener("click", () => input.click());
  input.addEventListener("change", (e) => { trabLogoClienteEnviar(e.target.files[0]); e.target.value = ""; });
  document.getElementById("clienteLogoTirar").addEventListener("click", () => { trabLogoClienteAtual = null; trabLogoClienteRender(); });
  document.getElementById("clienteCampoMarca").addEventListener("input", trabLogoClienteRender);
}

/* =========================================================================
   EVENTOS (chamado uma vez por configurarEventosDeInterface)
   ========================================================================= */
function configurarEventosTrabalhos(){
  trabInjetarEstilos();
  ctbInjetarEstilos();
  trabConfigurarLogoCliente();

  document.querySelectorAll("#trabVista button").forEach(b => b.addEventListener("click", () => {
    trabEstado.vista = b.dataset.vista;
    if (trabEstado.vista === "kanban") trabEstado.tipoKanban = "ugc"; // Kanban sempre começa em UGC
    trabEstado.menuAberto = null;
    renderizarUgcCreator();
  }));
  document.querySelectorAll("#trabSeletorTipo button").forEach(b => b.addEventListener("click", () => {
    trabEstado.tipoKanban = b.dataset.tipo;
    renderizarUgcCreator();
  }));
  document.getElementById("trabBotaoNovo").addEventListener("click", () => trabAbrirForm(null));

  // Etapa clicável (lista e topo da janela). Roda na fase de "captura" pra que clicar na
  // etapa da lista NÃO abra a janela do trabalho junto.
  document.addEventListener("click", (e) => {
    const abrir = e.target.closest("[data-trab-etapa-abrir]");
    if (abrir){
      e.stopPropagation();
      const menu = abrir.nextElementSibling;
      const estavaAberto = !menu.classList.contains("oculto");
      trabFecharMenusEtapa();
      if (!estavaAberto) menu.classList.remove("oculto");
      return;
    }
    const opcao = e.target.closest("[data-trab-etapa-escolher]");
    if (opcao){
      e.stopPropagation();
      trabFecharMenusEtapa();
      if (!opcao.classList.contains("marcada")) trabMudarEtapa(opcao.dataset.id, opcao.dataset.trabEtapaEscolher);
      return;
    }
    if (!e.target.closest(".trab-etapa-picker")) trabFecharMenusEtapa();
  }, true);

  // Abrir trabalho (lista e kanban) e setinhas do card
  ["ugcListaCorpo", "ugcQuadro"].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener("click", (e) => {
      const seta = e.target.closest("[data-trab-mover]");
      if (seta){ e.stopPropagation(); trabMover(seta.dataset.id, Number(seta.dataset.trabMover)); return; }
      // Celular (sem mouse): tocar no valor mostra/esconde o lucro real em vez de abrir o trabalho
      const val = e.target.closest("[data-ctb-dica]");
      if (val && window.matchMedia("(hover: none)").matches){
        e.stopPropagation();
        const ja = val.classList.contains("mostrar");
        el.querySelectorAll(".ctb-valor.mostrar").forEach(x => x.classList.remove("mostrar"));
        if (!ja) val.classList.add("mostrar");
        return;
      }
      const alvo = e.target.closest("[data-trab-abrir]");
      if (alvo) trabAbrir(alvo.dataset.trabAbrir);
    });
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const alvo = e.target.closest("[data-trab-abrir]");
      if (alvo && e.target === alvo) trabAbrir(alvo.dataset.trabAbrir);
    });
  });

  // Filtros do cabeçalho da lista
  const cab = document.getElementById("trabCabecalho");
  cab.addEventListener("click", (e) => {
    const f = trabEstado.filtros;
    const b = e.target.closest("[data-trab-menu]");
    if (b){ trabEstado.menuAberto = trabEstado.menuAberto === b.dataset.trabMenu ? null : b.dataset.trabMenu; trabRenderMenus(); return; }
    const op = e.target.closest("[data-trab-tipo-filtro]");
    if (op){ f.tipo = op.dataset.trabTipoFiltro; trabEstado.menuAberto = null; trabRenderLista(); return; }
    const ord = e.target.closest("[data-trab-ordem]");
    if (ord){ f.ordem = ord.dataset.trabOrdem || null; trabEstado.menuAberto = null; trabRenderLista(); }
  });
  cab.addEventListener("change", (e) => {
    const f = trabEstado.filtros;
    const el = e.target;
    const alterna = (set, v) => el.checked ? set.add(v) : set.delete(v);
    if (el.dataset.trabEtapaFiltro) alterna(f.etapas, el.dataset.trabEtapaFiltro);
    else if (el.dataset.trabEntregaFiltro) alterna(f.entregas, el.dataset.trabEntregaFiltro);
    else if (el.dataset.trabPagFiltro) alterna(f.pags, el.dataset.trabPagFiltro);
    else if (el.id === "trabOrdemVence") f.ordem = el.checked ? "vence" : (f.ordem === "vence" ? null : f.ordem);
    else return;
    trabRenderLista(); // menu continua aberto pra marcar mais de uma opção
  });
  document.getElementById("trabBusca").addEventListener("input", (e) => { trabEstado.filtros.busca = e.target.value.trim(); trabRenderLista(); });
  document.addEventListener("click", (e) => {
    if (trabEstado.menuAberto && !e.target.closest("#trabCabecalho .trab-filtro")){ trabEstado.menuAberto = null; trabRenderMenus(); }
  });

  document.getElementById("trabBtnPendentes").addEventListener("click", () => {
    const f = trabEstado.filtros;
    if (trabEhSoPendentes()){ f.pags.clear(); f.ordem = null; }
    else { f.pags = new Set(["pendente", "parcial"]); f.ordem = "vence"; }
    trabRenderLista();
  });
  // Filtro que vem do "ver trabalhos" do Caixa do mês: o ✕ desliga (e tira o "a receber" junto)
  document.getElementById("trabBtnComCusto").addEventListener("click", () => {
    const f = trabEstado.filtros;
    f.comCustoAReceber = false;
    f.pags.clear();
    trabRenderLista();
  });
  document.getElementById("trabBtnAguardandoNf").addEventListener("click", () => {
    trabEstado.filtros.aguardandoNf = !trabEstado.filtros.aguardandoNf;
    trabRenderLista();
  });
  // Card "Emite nota fiscal? Marque os trabalhos que já existiam": Sim/Não em cada um
  document.getElementById("trabNfSemResposta").addEventListener("click", (e) => {
    const b = e.target.closest("[data-emite]");
    if (b) atualizarTrabalhoUgc(b.dataset.id, { emite_nf: b.dataset.emite === "sim" });
  });
  document.getElementById("trabBtnArquivados").addEventListener("click", () => {
    const f = trabEstado.filtros;
    f.arquivados = !f.arquivados;
    if (!f.arquivados) f.etapas.delete("arquivado");
    trabRenderLista();
  });
  document.getElementById("trabBtnLimpar").addEventListener("click", () => {
    trabEstado.filtros = trabFiltrosVazios();
    document.getElementById("trabBusca").value = "";
    trabEstado.menuAberto = null;
    trabRenderLista();
  });

  // Fechar a janela: X, clique fora, Esc (se o cadastro de cliente não estiver aberto por cima)
  const janela = document.getElementById("trabJanela");
  janela.addEventListener("click", (e) => { if (e.target === janela) trabFecharJanela(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (trabEstado.menuAberto){ trabEstado.menuAberto = null; trabRenderMenus(); }
    const modalCliente = document.getElementById("modalCliente");
    if (!janela.classList.contains("oculto") && (!modalCliente || modalCliente.classList.contains("oculto")) && !document.querySelector(".trab-overlay-pergunta")) trabFecharJanela();
  });
}

/* =========================================================================
   ESTILOS (só desta aba)
   ========================================================================= */
function trabInjetarEstilos(){
  if (document.getElementById("trabEstilos")) return;
  const css = `
  /* Moldura branca igual à Prévia 5 (no painel o fundo da página é bege, então sem
     ela as colunas bege do Kanban e o cabeçalho da lista sumiam no fundo) */
  .trab-moldura{ background:var(--branco); border:1px solid var(--borda); border-radius:14px; padding:20px 20px 16px; }
  .trab-barra{ display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
  .trab-barra-lado{ display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  .trab-seletor{ display:inline-flex; border:1px solid var(--coral); border-radius:999px; overflow:hidden; background:var(--branco); }
  .trab-seletor button{ border:0; background:var(--branco); color:var(--coral); font:inherit; font-size:.82rem; font-weight:600; padding:7px 16px; cursor:pointer; }
  .trab-seletor button + button{ border-left:1px solid var(--coral); }
  .trab-seletor button.ativo{ background:var(--coral); color:var(--branco); }
  .trab-btn-novo{ font:inherit; font-size:.82rem; font-weight:600; padding:7px 14px; border-radius:8px; border:1px dashed var(--coral); background:var(--branco); color:var(--coral); cursor:pointer; }
  .trab-btn-filtro{ font:inherit; font-size:.8rem; font-weight:600; padding:7px 14px; border-radius:999px; border:1px solid var(--borda); background:var(--branco); color:var(--grafite); cursor:pointer; }
  .trab-btn-filtro.ativo{ border-color:var(--coral); background:rgba(0,0,128,.06); color:var(--coral); }
  .trab-btn-limpar{ font:inherit; font-size:.8rem; font-weight:600; padding:7px 10px; border:0; background:none; color:var(--coral); text-decoration:underline; cursor:pointer; }
  .trab-btn-limpar:disabled{ color:var(--borda); text-decoration:none; cursor:default; }

  .trab-marca-bloco{ display:flex; align-items:center; gap:8px; min-width:0; }
  .trab-marca-nome{ font-weight:600; color:#1A1A1A; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .trab-avatar{ width:26px; height:26px; border-radius:50%; flex-shrink:0; object-fit:cover; border:1px solid #E4DED8; background:#ECEAE7; display:inline-flex; align-items:center; justify-content:center; font-size:.62rem; font-weight:700; color:#5A5550; letter-spacing:.02em; font-style:normal; }
  .trab-avatar.grande{ width:46px; height:46px; font-size:.9rem; }
  .trab-avatar.enorme{ width:72px; height:72px; font-size:1.2rem; }
  .trab-avatar.mini{ width:20px; height:20px; font-size:.52rem; }

  .trab-tag{ display:inline-flex; align-items:center; gap:5px; font-size:.74rem; color:var(--texto-suave); white-space:nowrap; }
  .trab-tag.forte{ color:#1A1A1A; font-weight:700; }
  .trab-tag.atrasado{ color:#1A1A1A; font-weight:600; }
  .trab-tag.atrasado::before{ content:""; width:7px; height:7px; border-radius:50%; background:var(--vermelho); flex-shrink:0; }
  .trab-tipo{ font-size:.64rem; font-weight:700; letter-spacing:.04em; padding:2px 7px; border-radius:999px; border:1px solid #D6D0CA; color:var(--texto-suave); flex-shrink:0; }
  .trab-valor{ font-weight:600; font-size:.82rem; white-space:nowrap; }
  .trab-vazio{ font-size:.8rem; color:var(--texto-suave); text-align:center; padding:16px 0; margin:0; }

  /* Kanban */
  .trab-quadro-scroll{ overflow-x:auto; padding-bottom:8px; -webkit-overflow-scrolling:touch; }
  .trab-quadro{ display:flex; gap:12px; min-width:max-content; align-items:flex-start; }
  .trab-coluna{ width:224px; flex-shrink:0; background:var(--creme); border-radius:12px; padding:10px; }
  .trab-coluna-topo{ display:flex; justify-content:space-between; align-items:flex-start; gap:8px; font-size:.78rem; font-weight:600; color:var(--coral); padding:2px 4px 10px; min-height:42px; }
  .trab-so-de{ display:block; font-size:.64rem; font-weight:500; color:var(--texto-suave); margin-top:2px; }
  .trab-coluna-cont{ background:var(--branco); border:1px solid var(--borda); border-radius:999px; padding:1px 8px; font-size:.72rem; color:var(--texto-suave); flex-shrink:0; }
  .trab-coluna-corpo{ display:flex; flex-direction:column; gap:8px; min-height:60px; }
  .trab-card{ height:112px; border-radius:10px; padding:10px 10px 8px; display:flex; flex-direction:column; justify-content:space-between; cursor:pointer; border:1px solid #E4DED8; background:var(--branco); transition:box-shadow .15s; }
  .trab-card:hover, .trab-card:focus-visible{ box-shadow:0 3px 10px rgba(0,0,0,.07); outline:none; }
  .trab-card-linha{ display:flex; justify-content:space-between; align-items:center; gap:6px; min-width:0; }
  /* Nome da marca no card nunca corta: quebra em até 2 linhas; nome comprido fica um pouco menor */
  .trab-card .trab-marca-nome{ font-size:.88rem; white-space:normal; line-height:1.15; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
  .trab-card .trab-marca-nome.longo{ font-size:.8rem; }
  .trab-linha .trab-marca-nome{ white-space:normal; line-height:1.2; overflow-wrap:anywhere; }
  .trab-setas{ display:flex; gap:4px; flex-shrink:0; }
  .trab-setas button{ width:26px; height:24px; border-radius:6px; border:1px solid var(--borda); background:var(--branco); color:var(--grafite); font-size:.8rem; line-height:1; cursor:pointer; padding:0; }
  .trab-setas button:hover:not(:disabled){ border-color:var(--coral); color:var(--coral); }
  .trab-setas button:disabled{ opacity:.3; cursor:default; }

  /* Lista */
  .trab-card-nf{ border:1px solid #C9A66B; background:#FFF8E8; border-radius:12px; padding:14px 16px; margin-bottom:12px; }
  .trab-card-nf h3{ font-family:'Fraunces', serif; font-size:1rem; color:#6b5326; margin:0 0 2px; }
  .trab-card-nf-linha{ display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,1.4fr) 120px 80px auto; gap:10px; align-items:center; padding:8px 0; border-top:1px solid #EAD9B5; font-size:.84rem; }
  .trab-card-nf-info{ color:var(--texto-suave); font-size:.8rem; }
  .trab-card-nf-botoes{ display:flex; gap:6px; }
  @media (max-width:760px){ .trab-card-nf-linha{ grid-template-columns:minmax(0,1fr) auto; } .trab-card-nf-linha .trab-card-nf-info{ display:none; } }
  .trab-resumo{ font-size:.84rem; color:var(--texto-suave); margin:0 0 10px; }
  .trab-resumo strong{ color:#1A1A1A; }
  .trab-lista{ border:1px solid var(--borda); border-radius:12px; background:var(--branco); }
  .trab-grade{ display:grid; grid-template-columns:minmax(0,1.5fr) 100px minmax(0,1.5fr) 140px 100px 140px 12px; align-items:center; gap:12px; }
  .trab-linha{ padding:11px 16px; border-top:1px solid #ECE7E2; font-size:.86rem; cursor:pointer; background:var(--branco); }
  .trab-linha:last-child{ border-radius:0 0 12px 12px; }
  .trab-linha:hover, .trab-linha:focus-visible{ background:#FBF9F7; outline:none; }
  .trab-linha.fim{ color:var(--texto-suave); }
  .trab-linha.arquivado{ opacity:.6; }
  .trab-linha .c-etapa{ font-size:.82rem; }
  .trab-linha .c-seta{ color:var(--texto-suave); }
  .trab-cabecalho{ background:var(--creme); padding:8px 16px; border-radius:12px 12px 0 0; }
  .trab-filtro{ position:relative; min-width:0; }
  /* O botão tem 1px de borda + 8px de folga: puxa 9px pra esquerda pra o texto do título
     começar exatamente onde começa o conteúdo da coluna nas linhas de baixo */
  .trab-filtro-btn{ width:calc(100% + 9px); margin-left:-9px; display:flex; align-items:center; gap:5px; font:inherit; font-size:.72rem; font-weight:600; color:var(--texto-suave); text-transform:uppercase; letter-spacing:.05em; background:none; border:1px solid transparent; border-radius:8px; padding:6px 8px; cursor:pointer; text-align:left; }
  .trab-filtro-btn:hover{ border-color:var(--borda); background:var(--branco); }
  .trab-filtro-btn.ligado{ color:var(--coral); background:var(--branco); border-color:var(--coral); }
  .trab-filtro-icone{ font-size:.7rem; opacity:.7; }
  .trab-filtro-valor{ text-transform:none; letter-spacing:0; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .trab-busca{ width:100%; font:inherit; font-size:.8rem; padding:6px 10px; border:1px solid var(--borda); border-radius:8px; background:var(--branco); }
  .trab-busca:focus, .trab-busca.ligado{ outline:none; border-color:var(--coral); }
  .trab-menu{ position:absolute; top:calc(100% + 4px); left:0; z-index:50; min-width:240px; background:var(--branco); border:1px solid var(--borda); border-radius:10px; box-shadow:0 8px 24px rgba(0,0,0,.12); padding:8px; }
  .trab-menu.dir{ left:auto; right:0; }
  .trab-menu label, .trab-opcao{ display:flex; align-items:center; gap:8px; font-size:.84rem; padding:7px 8px; border-radius:6px; cursor:pointer; text-transform:none; letter-spacing:0; font-weight:400; color:var(--grafite); }
  .trab-menu label:hover, .trab-opcao:hover{ background:var(--creme); }
  .trab-opcao.marcada{ color:var(--coral); font-weight:600; }
  .trab-menu hr{ border:0; border-top:1px solid var(--borda); margin:6px 0; }

  /* Janela grande */
  .trab-overlay{ position:fixed; inset:0; background:rgba(26,24,22,.5); display:flex; align-items:center; justify-content:center; z-index:2900; padding:20px; }
  .trab-overlay-pergunta{ z-index:3200; }
  .trab-janela{ background:var(--branco); border-radius:16px; width:100%; max-width:640px; max-height:92vh; overflow:auto; padding:24px; position:relative; }
  .trab-fechar{ position:absolute; top:14px; right:14px; border:0; background:none; font-size:1.5rem; cursor:pointer; color:var(--texto-suave); line-height:1; }
  .trab-janela-topo{ display:flex; align-items:center; gap:12px; padding-right:34px; margin-bottom:14px; }
  .trab-janela-titulo{ display:flex; flex-direction:column; align-items:flex-start; gap:4px; min-width:0; }
  .trab-janela-titulo h2{ font-size:1.3rem; color:#1A1A1A; margin:0; }
  .trab-janela-sub{ display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  /* Etapa clicável */
  .trab-etapa-picker{ position:relative; display:inline-block; }
  .trab-etapa-atual{ font:inherit; font-size:inherit; color:inherit; background:none; border:1px solid transparent; border-radius:8px; padding:3px 6px; margin-left:-7px; cursor:pointer; text-align:left; line-height:1.3; }
  .trab-etapa-atual:hover, .trab-etapa-atual:focus-visible{ border-color:var(--borda); background:var(--branco); outline:none; }
  .trab-etapa-picker.topo .trab-etapa-atual{ margin-left:0; font-size:.8rem; font-weight:600; color:var(--coral); border-color:var(--coral); border-radius:999px; padding:2px 10px; }
  .trab-etapa-menu{ position:absolute; top:calc(100% + 4px); left:-7px; z-index:60; min-width:260px; background:var(--branco); border:1px solid var(--borda); border-radius:10px; box-shadow:0 8px 24px rgba(0,0,0,.14); padding:6px; display:flex; flex-direction:column; }
  .trab-etapa-picker.topo .trab-etapa-menu{ left:0; }
  /* Botão azul cheio, fino (Ver / Anexar contrato e a etapa clicável da janela).
     Tamanho controlado por 3 variáveis — mexer aqui muda os dois botões juntos. */
  :root{ --trab-fino-letra: .74rem; --trab-fino-altura: 2px; --trab-fino-largura: 10px; }
  .trab-botao-fino, .trab-etapa-picker.caixa .trab-etapa-atual{
    font:inherit; font-size:var(--trab-fino-letra); font-weight:600; line-height:1.25;
    color:var(--branco); background:var(--coral); border:1px solid var(--coral); border-radius:999px;
    padding:var(--trab-fino-altura) var(--trab-fino-largura); margin-left:0; cursor:pointer;
    /* escrita (ícone + texto) centralizada dentro do botão */
    display:inline-flex; align-items:center; justify-content:center; gap:4px; vertical-align:middle;
  }
  /* "Ver/Anexar contrato" um pouco mais afastado do "Ativo ·" */
  .trab-contrato-linha{ display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap; }
  .trab-contrato-seta{ display:inline-flex; align-items:center; line-height:1; color:var(--texto-suave); }
  .trab-botao-fino:hover, .trab-botao-fino:focus-visible,
  .trab-etapa-picker.caixa .trab-etapa-atual:hover, .trab-etapa-picker.caixa .trab-etapa-atual:focus-visible{
    background:var(--coral-escuro, #00004d); border-color:var(--coral-escuro, #00004d); color:var(--branco); outline:none;
  }
  .trab-etapa-picker.caixa .trab-etapa-atual .trab-filtro-icone{ opacity:.85; }
  .trab-etapa-picker.caixa .trab-etapa-menu{ left:0; }
  .trab-etapa-opcao{ font-weight:400 !important; }
  .trab-etapa-opcao.marcada{ font-weight:600 !important; }
  .trab-etapa-opcao{ font:inherit; font-size:.84rem; text-align:left; padding:7px 9px; border:0; border-radius:6px; background:none; color:var(--grafite); cursor:pointer; }
  .trab-etapa-opcao:hover{ background:var(--creme); }
  .trab-etapa-opcao.marcada{ color:var(--coral); font-weight:600; }
  /* Arquivo do contrato no formulário */
  .trab-contrato-arquivo{ display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; background:var(--creme); border:1px solid var(--borda); border-radius:10px; padding:10px 12px; }
  .trab-contrato-nome{ font-size:.86rem; overflow-wrap:anywhere; }
  .trab-contrato-botoes{ display:flex; gap:8px; flex-wrap:wrap; }
  .trab-contrato-anexar{ align-self:flex-start; }
  .trab-etapa-caixa{ background:var(--creme); border-radius:12px; padding:12px 14px; display:flex; flex-direction:column; gap:6px; margin-bottom:10px; }
  .trab-etapa-rotulo{ font-size:.72rem; font-weight:600; color:var(--texto-suave); text-transform:uppercase; letter-spacing:.05em; }
  .trab-etapa-botoes{ display:flex; gap:8px; flex-wrap:wrap; margin-top:4px; }
  .trab-aviso{ font-size:.84rem; margin:6px 0; color:#1A1A1A; }
  .trab-aviso.ok{ color:var(--verde); font-weight:600; }
  .trab-link{ border:0; background:none; color:var(--coral); font:inherit; font-size:.82rem; text-decoration:underline; cursor:pointer; padding:0 0 0 4px; }
  .trab-info{ display:grid; grid-template-columns:160px 1fr; gap:8px 14px; font-size:.86rem; margin:12px 0; }
  .trab-info .r{ color:var(--texto-suave); }
  .trab-pre{ white-space:pre-wrap; }
  .trab-secao{ border-top:1px solid #ECE7E2; padding-top:14px; margin-top:16px; }
  .trab-secao h3{ font-family:'Fraunces', serif; font-size:1rem; color:var(--coral); margin:0 0 8px; }
  .trab-pag-botoes{ display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin:6px 0; }
  .trab-chip{ font:inherit; font-size:.8rem; padding:6px 12px; border-radius:999px; border:1px solid var(--borda); background:var(--branco); color:var(--grafite); cursor:pointer; }
  .trab-chip.ativo{ border-color:var(--coral); background:var(--coral); color:var(--branco); }
  .trab-roteiro{ display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding:10px 0; border-bottom:1px solid #F0EBE6; }
  .trab-roteiro-info{ display:flex; flex-direction:column; gap:3px; font-size:.86rem; }
  .trab-roteiro-acoes{ display:flex; gap:8px; flex-wrap:wrap; }
  .trab-roteiro-gravacao{ flex-basis:100%; }
  .trab-roteiro-gravacao .trab-botao-fino{ margin-left:0; text-decoration:none; }
  .trab-novo-roteiro{ margin-top:10px; }
  .trab-gerenciar{ display:flex; justify-content:flex-end; gap:8px; border-top:1px solid #ECE7E2; padding-top:14px; margin-top:18px; }
  .trab-form-rodape{ display:flex; justify-content:flex-end; gap:10px; margin-top:18px; }
  .trab-formatos{ display:flex; flex-wrap:wrap; gap:6px; }
  .trab-formato-novo{ display:flex; gap:8px; margin-top:8px; }
  .trab-formato-novo input{ flex:1; }
  .trab-pergunta{ background:var(--branco); border-radius:14px; padding:20px; width:100%; max-width:360px; }
  .trab-pergunta h3{ font-family:'Fraunces', serif; font-size:1.05rem; color:var(--coral); margin:0 0 12px; }
  .trab-pergunta input{ width:100%; font:inherit; padding:9px 12px; border:1px solid var(--borda); border-radius:10px; }

  /* Seletor de cliente com logo */
  .trab-sel-escondido{ display:none !important; }
  .trab-sel{ position:relative; }
  .trab-sel-botao{ width:100%; display:flex; justify-content:space-between; align-items:center; gap:8px; font:inherit; font-size:.88rem; padding:8px 12px; border-radius:10px; border:1px solid var(--borda); background:var(--creme); color:var(--grafite); cursor:pointer; text-align:left; min-height:40px; }
  .trab-sel-botao:focus{ outline:none; border-color:var(--coral); }
  .trab-sel-vazio{ color:var(--texto-suave); }
  .trab-sel-seta{ color:var(--texto-suave); font-size:.75rem; }
  .trab-sel-menu{ position:absolute; top:calc(100% + 4px); left:0; right:0; z-index:60; background:var(--branco); border:1px solid var(--borda); border-radius:10px; box-shadow:0 8px 24px rgba(0,0,0,.12); padding:8px; }
  .trab-sel-busca{ width:100%; font:inherit; font-size:.84rem; padding:7px 10px; border:1px solid var(--borda); border-radius:8px; margin-bottom:6px; }
  .trab-sel-lista{ max-height:260px; overflow:auto; display:flex; flex-direction:column; }
  .trab-sel-item{ display:flex; align-items:center; font:inherit; font-size:.86rem; padding:7px 8px; border:0; border-radius:6px; background:none; cursor:pointer; text-align:left; color:var(--grafite); }
  .trab-sel-item:hover{ background:var(--creme); }
  .trab-sel-item.marcado{ background:rgba(0,0,128,.06); }
  .trab-sel-item.novo{ color:var(--coral); font-weight:600; }

  /* Logo no cadastro do cliente */
  .cliente-logo-campo{ display:flex; align-items:center; gap:14px; margin-bottom:6px; }
  .cliente-logo-acoes{ display:flex; flex-direction:column; align-items:flex-start; gap:6px; }

  @media (max-width: 760px){
    .trab-moldura{ padding:14px 12px; }
    .trab-coluna{ width:204px; }
    .trab-filtro-btn{ width:100%; margin-left:0; }
    .trab-cabecalho.trab-grade{ display:flex; flex-wrap:wrap; gap:6px; padding:10px; }
    .trab-cabecalho .trab-filtro{ flex:1 1 45%; }
    .trab-cabecalho .trab-filtro.f-marca{ flex-basis:100%; }
    .trab-cabecalho .vazio-col{ display:none; }
    .trab-menu{ min-width:210px; }
    .trab-linha.trab-grade{ grid-template-columns:minmax(0,1fr) auto; grid-template-areas:"marca entrega" "etapa valor" "tipo pag"; row-gap:5px; padding:12px; }
    .trab-linha .c-marca{ grid-area:marca; }
    .trab-linha .c-entrega{ grid-area:entrega; justify-self:end; }
    .trab-linha .c-etapa{ grid-area:etapa; }
    .trab-linha .c-valor{ grid-area:valor; justify-self:end; }
    .trab-linha .c-tipo{ grid-area:tipo; }
    .trab-linha .c-pag{ grid-area:pag; justify-self:end; }
    .trab-linha .c-seta{ display:none; }
    .trab-overlay{ padding:10px; align-items:flex-end; }
    .trab-janela{ padding:18px 16px; max-height:94vh; border-radius:16px 16px 0 0; }
    .trab-info{ grid-template-columns:120px 1fr; }
    .trab-barra{ align-items:stretch; }
  }`;
  const el = document.createElement("style");
  el.id = "trabEstilos";
  el.textContent = css;
  document.head.appendChild(el);
}

/* ---------------------------- Briefing (mesmo de antes, veio do painel.html) ---------------------------- */
// ---------- Briefing do trabalho: link, texto colado e arquivos anexados ----------
// Os três podem existir juntos. Arquivos vão pro bucket privado "documentos-juridicos"
// (pasta briefings/) e ficam listados em briefing_arquivos ([{ url, nome }]).
const ugcBriefingAba = new Map();      // id do trabalho -> "link" | "texto" | "arquivo"
const ugcBriefingTextoAberto = new Set();

function renderBriefingUgcHtml(item){
  const aba = ugcBriefingAba.get(item.id) || "link";
  const arquivos = Array.isArray(item.briefing_arquivos) ? item.briefing_arquivos : [];
  const textoAberto = ugcBriefingTextoAberto.has(item.id);
  const salvos = [];
  if (item.briefing_url){
    const href = /^https?:\/\//i.test(item.briefing_url) ? item.briefing_url : `https://${item.briefing_url}`;
    salvos.push(`<div class="ugc-briefing-salvo"><span>🔗</span><span class="txt">${escaparHtmlMarcas(item.briefing_url)}</span><a href="${escaparHtmlMarcas(href).replace(/"/g, "&quot;")}" target="_blank" rel="noopener">abrir</a><button type="button" class="ugc-briefing-x" data-acao="ugc-briefing-remover" data-tipo="link" data-id="${item.id}" aria-label="Remover link">×</button></div>`);
  }
  if (item.briefing_texto){
    salvos.push(`<div class="ugc-briefing-salvo${textoAberto ? " aberto" : ""}"><span>📝</span><span class="txt">${escaparHtmlMarcas(item.briefing_texto)}</span><button type="button" class="ugc-briefing-link" data-acao="ugc-briefing-ver-texto" data-id="${item.id}">${textoAberto ? "recolher" : "ver tudo"}</button><button type="button" class="ugc-briefing-x" data-acao="ugc-briefing-remover" data-tipo="texto" data-id="${item.id}" aria-label="Remover texto">×</button></div>`);
  }
  arquivos.forEach((a, i) => {
    salvos.push(`<div class="ugc-briefing-salvo"><span>📎</span><span class="txt">${escaparHtmlMarcas(a.nome || "arquivo")}</span><button type="button" class="ugc-briefing-link" data-acao="ugc-briefing-abrir-arquivo" data-id="${item.id}" data-indice="${i}">abrir</button><button type="button" class="ugc-briefing-x" data-acao="ugc-briefing-remover" data-tipo="arquivo" data-indice="${i}" data-id="${item.id}" aria-label="Remover arquivo">×</button></div>`);
  });

  return `
    <div class="ugc-briefing">
      <span class="rotulo-briefing">Briefing</span>
      <div class="ugc-briefing-abas">
        <button type="button" class="${aba === "link" ? "ativo" : ""}" data-acao="ugc-briefing-aba" data-aba="link" data-id="${item.id}">🔗 Link</button>
        <button type="button" class="${aba === "texto" ? "ativo" : ""}" data-acao="ugc-briefing-aba" data-aba="texto" data-id="${item.id}">📝 Colar texto</button>
        <button type="button" class="${aba === "arquivo" ? "ativo" : ""}" data-acao="ugc-briefing-aba" data-aba="arquivo" data-id="${item.id}">📎 Anexar arquivo</button>
      </div>
      ${aba === "link" ? `
        <div class="ugc-input-briefing"><input type="text" placeholder="Cole o link do briefing" data-ugc-briefing-input="${item.id}" value="${escaparHtmlMarcas(item.briefing_url || "").replace(/"/g, "&quot;")}"><button type="button" class="ugc-btn" data-acao="ugc-salvar-briefing" data-id="${item.id}">Salvar</button></div>` : ""}
      ${aba === "texto" ? `
        <div class="ugc-input-briefing ugc-briefing-coluna"><textarea placeholder="Cole aqui o texto do briefing que a marca mandou (e-mail, WhatsApp, documento...)" data-ugc-briefing-texto="${item.id}">${escaparHtmlMarcas(item.briefing_texto || "")}</textarea><button type="button" class="ugc-btn" data-acao="ugc-briefing-salvar-texto" data-id="${item.id}">Salvar texto</button></div>` : ""}
      ${aba === "arquivo" ? `
        <div class="ugc-input-briefing"><input type="file" data-ugc-briefing-arquivo="${item.id}"><button type="button" class="ugc-btn" data-acao="ugc-briefing-anexar" data-id="${item.id}">Anexar</button></div>` : ""}
      ${salvos.length ? `<div class="ugc-briefing-salvos">${salvos.join("")}</div>` : ""}
    </div>`;
}

function reatarEventosBriefingUgc(container){
  container.querySelectorAll("[data-acao='ugc-briefing-aba']").forEach(btn => {
    btn.addEventListener("click", () => {
      ugcBriefingAba.set(btn.dataset.id, btn.dataset.aba);
      ugcAbertos.add(btn.dataset.id);
      renderizarUgcCreator();
    });
  });
  container.querySelectorAll("[data-acao='ugc-briefing-ver-texto']").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      if (ugcBriefingTextoAberto.has(id)) ugcBriefingTextoAberto.delete(id); else ugcBriefingTextoAberto.add(id);
      ugcAbertos.add(id);
      renderizarUgcCreator();
    });
  });
  container.querySelectorAll("[data-acao='ugc-briefing-salvar-texto']").forEach(btn => {
    btn.addEventListener("click", async () => {
      const area = container.querySelector(`[data-ugc-briefing-texto="${btn.dataset.id}"]`);
      ugcAbertos.add(btn.dataset.id);
      await atualizarTrabalhoUgc(btn.dataset.id, { briefing_texto: area.value.trim() || null });
    });
  });
  container.querySelectorAll("[data-acao='ugc-briefing-anexar']").forEach(btn => {
    btn.addEventListener("click", async () => {
      const input = container.querySelector(`[data-ugc-briefing-arquivo="${btn.dataset.id}"]`);
      const arquivo = input?.files?.[0];
      if (!arquivo){ alert("Escolha um arquivo primeiro."); return; }
      btn.disabled = true;
      btn.textContent = "Enviando...";
      const enviado = await enviarArquivoJuridico(arquivo, "briefings");
      if (!enviado){ btn.disabled = false; btn.textContent = "Anexar"; return; }
      const item = ugcCache.find(t => t.id === btn.dataset.id);
      const lista = (Array.isArray(item?.briefing_arquivos) ? item.briefing_arquivos : []).concat([{ url: enviado.url, nome: enviado.nome }]);
      ugcAbertos.add(btn.dataset.id);
      await atualizarTrabalhoUgc(btn.dataset.id, { briefing_arquivos: lista });
    });
  });
  container.querySelectorAll("[data-acao='ugc-briefing-abrir-arquivo']").forEach(btn => {
    btn.addEventListener("click", () => {
      const item = ugcCache.find(t => t.id === btn.dataset.id);
      const arq = (item?.briefing_arquivos || [])[Number(btn.dataset.indice)];
      if (arq) abrirArquivoJuridico(arq.url);
    });
  });
  container.querySelectorAll("[data-acao='ugc-briefing-remover']").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const item = ugcCache.find(t => t.id === id);
      if (!item) return;
      const nomes = { link: "o link do briefing", texto: "o texto do briefing", arquivo: "esse arquivo" };
      if (!confirm(`Remover ${nomes[btn.dataset.tipo]}?`)) return;
      ugcAbertos.add(id);
      if (btn.dataset.tipo === "link") return atualizarTrabalhoUgc(id, { briefing_url: null });
      if (btn.dataset.tipo === "texto") return atualizarTrabalhoUgc(id, { briefing_texto: null });
      const lista = (item.briefing_arquivos || []).slice();
      const [removido] = lista.splice(Number(btn.dataset.indice), 1);
      const ok = await atualizarTrabalhoUgc(id, { briefing_arquivos: lista });
      if (ok && removido?.url) Auth.client.storage.from("documentos-juridicos").remove([removido.url]);
    });
  });
}

