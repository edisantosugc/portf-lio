/* =========================================================================
   ABA PORTFÓLIO > "ATUALIZAÇÃO DO PORTFÓLIO"
   Planejador dos vídeos pra reestruturar o portfólio de UGC. Mesma base do
   Cronograma de Conteúdos (js/cronograma.js), adaptada: sem Dia da semana,
   sem métricas, com nicho/produto/marca/data comemorativa e roteiro em blocos.
   Tabela: portfolio_cronograma (ver portfolio_cronograma.sql). Regras que o
   BANCO garante sozinho:
   - status "No portfólio" => lista "No portfólio" (data de hoje se não vier data);
   - sai do "No portfólio" => volta pro FIM da Grade (e a data de entrada é limpa);
   - ideia nova => fim da Grade; fora isso a posição nunca muda sozinha.
   Não existe apagar: pra tirar uma ideia, status "Descartado".
   NADA aqui publica no portfólio público (/portfolio): "No portfólio" é só controle.
   A lista de nichos fica em assistente_config ("portfolio_cron_nichos") e é
   editada pelo botão "Editar nichos".
   ========================================================================= */
(function(){
  const TABELA = "portfolio_cronograma";
  const CHAVE_NICHOS = "portfolio_cron_nichos";
  const NICHOS_PADRAO = ["Pet", "Fitness", "Casa e Decoração", "Beleza e Autocuidado", "Tech", "Moda", "Alimentos e Bebidas", "Serviços", "Outro"];
  const DATAS = ["Carnaval", "Dia do Consumidor", "Páscoa", "Dia das Mães", "Festa Junina", "Dia dos Namorados", "Dia dos Pais", "Dia do Cliente", "Halloween", "Black Friday", "Natal", "Réveillon"];
  const FORMATOS = ["Falado pra câmera", "Narração por cima dos takes", "Unboxing", "Tutorial/Passo a passo", "Review/Depoimento", "Antes e depois", "Novelinha/Esquete", "ASMR", "Outro"];
  const TEM_PRODUTO = ["Sim", "Preciso comprar", "Preciso pedir pra marca"];
  const STATUS = ["Ideia", "Produto pendente", "Roteiro pronto", "A gravar", "Gravado (falta editar)", "Editado", "No portfólio", "Descartado"];
  const LISTA_PORT = "No portfólio";

  const estado = {
    carregado: false, carregando: false,
    itens: [], nichos: NICHOS_PADRAO.slice(),
    lista: "Grade",
    filtroNicho: "", filtroData: "", filtroStatus: "",
    mostrarDescartados: false,
    abertos: new Set(),
    editandoObs: null,
    colando: null            // { id, resultado } enquanto a janela "Colar roteiro" está aberta
  };

  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const celular = () => window.matchMedia("(max-width: 700px)").matches;
  const vazioNulo = (v) => String(v ?? "").trim() === "" ? null : v;

  function hojeISO(){
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  const ABREV_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  function dataCurta(iso){
    if (!iso) return "";
    const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    const ano = a === new Date().getFullYear() ? "" : `/${String(a).slice(2)}`;
    return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}${ano} · ${ABREV_SEMANA[new Date(a, m - 1, d).getDay()]}`;
  }
  const ddmm = (iso) => { const [, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}`; };
  function linkSeguro(url){
    const u = String(url || "").trim();
    if (!/^https:\/\//i.test(u) || u.length > 2000) return "";
    try { new URL(u); return u; } catch (e) { return ""; }
  }
  const atrasada = (it) => it.lista === "Grade" && it.data_prevista && it.data_prevista < hojeISO() && it.status !== "Descartado";
  const temRoteiro = (it) => it.roteiro && Array.isArray(it.roteiro.blocos) && it.roteiro.blocos.length > 0;

  // Lista de opções de um select: inclui o valor atual mesmo se ele saiu da lista (ex.: nicho removido)
  function opcoes(lista, atual, vazio){
    const todos = atual && !lista.includes(atual) ? [...lista, atual] : lista;
    return (vazio !== undefined ? `<option value="">${esc(vazio)}</option>` : "") +
      todos.map(o => `<option value="${esc(o)}"${o === atual ? " selected" : ""}>${esc(o)}</option>`).join("");
  }

  /* ------------------------------ Dados ------------------------------ */
  async function carregar(forcar){
    const raiz = $("pcronRaiz");
    if (!raiz || estado.carregando) return;
    if (estado.carregado && !forcar){ renderizar(); return; }
    estado.carregando = true;
    raiz.innerHTML = `<p class="cron-vazio">Carregando…</p>`;
    try {
      let tudo = [], inicio = 0;
      while (true) {
        const { data, error } = await Auth.client.from(TABELA).select("*").order("posicao", { ascending: true }).range(inicio, inicio + 999);
        if (error) throw error;
        tudo = tudo.concat(data || []);
        if (!data || data.length < 1000) break;
        inicio += 1000;
      }
      estado.itens = tudo;
      await carregarNichos();
      estado.carregado = true;
      renderizar();
    } catch (erro) {
      console.error("Atualização do portfólio: erro ao carregar", erro);
      raiz.innerHTML = `<p class="cron-vazio">Não deu pra carregar agora. <button type="button" class="btn-fantasma" data-pcron="recarregar">Tentar de novo</button></p>`;
    } finally {
      estado.carregando = false;
    }
  }

  async function carregarNichos(){
    try {
      const { data, error } = await Auth.client.from("assistente_config").select("valor").eq("chave", CHAVE_NICHOS).maybeSingle();
      if (!error && data && Array.isArray(data.valor) && data.valor.length) estado.nichos = data.valor.map(String);
    } catch (e) { /* fica a lista padrão */ }
  }

  async function salvar(id, campos){
    const { data, error } = await Auth.client.from(TABELA).update(campos).eq("id", id).select();
    if (error || !data || !data.length){
      console.error("Atualização do portfólio: erro ao salvar", error);
      alert("Não deu pra salvar a mudança. Tenta de novo — nada foi perdido.");
      renderizarLista();
      return null;
    }
    const i = estado.itens.findIndex(x => x.id === id);
    if (i >= 0) estado.itens[i] = data[0];
    renderizar();
    return data[0];
  }

  /* --------------------------- Listas visíveis --------------------------- */
  const gradeOrdenada = () => estado.itens.filter(x => x.lista === "Grade").sort((a, b) => a.posicao - b.posicao);
  const filtroLigado = () => !!(estado.filtroNicho || estado.filtroData || estado.filtroStatus);

  function itensVisiveis(){
    let lista = estado.lista === "Grade"
      ? gradeOrdenada()
      : estado.itens.filter(x => x.lista === LISTA_PORT).sort((a, b) =>
          String(b.data_portfolio || "").localeCompare(String(a.data_portfolio || "")) || String(b.created_at).localeCompare(String(a.created_at)));
    if (estado.filtroStatus) lista = lista.filter(x => x.status === estado.filtroStatus);
    else if (!estado.mostrarDescartados) lista = lista.filter(x => x.status !== "Descartado");
    if (estado.filtroNicho) lista = lista.filter(x => x.nicho === estado.filtroNicho);
    if (estado.filtroData) lista = lista.filter(x => x.data_comemorativa === estado.filtroData);
    return lista;
  }

  /* ------------------------------ Telas ------------------------------ */
  function contadorNichos(){
    const no = estado.itens.filter(x => x.lista === LISTA_PORT);
    const conta = (n) => no.filter(x => x.nicho === n).length;
    const extras = [...new Set(no.map(x => x.nicho).filter(n => n && !estado.nichos.includes(n)))];
    const semNicho = no.filter(x => !x.nicho).length;
    const itens = [...estado.nichos, ...extras].map(n => ({ n, q: conta(n) }));
    if (semNicho) itens.push({ n: "Sem nicho", q: semNicho });
    return `<div class="pcron-contador" aria-label="Vídeos no portfólio por nicho">
      <span class="pcron-contador-rotulo">No portfólio por nicho</span>
      ${itens.map(x => `<span class="pcron-chip${x.q ? "" : " zero"}">${esc(x.n)} <b>${x.q}</b></span>`).join("")}
    </div>`;
  }

  function renderizar(){
    const raiz = $("pcronRaiz");
    if (!raiz) return;
    const nGrade = estado.itens.filter(x => x.lista === "Grade" && x.status !== "Descartado").length;
    const nPort = estado.itens.filter(x => x.lista === LISTA_PORT).length;
    const nAtrasadas = estado.itens.filter(atrasada).length;
    const nDescartados = estado.itens.filter(x => x.lista === estado.lista && x.status === "Descartado").length;
    raiz.innerHTML = `
      <div class="cron-topo">
        <div class="ig-subabas-mini cron-listas">
          <button type="button" class="sub-aba-btn${estado.lista === "Grade" ? " ativo" : ""}" data-pcron="lista" data-lista="Grade">Grade <span class="contagem-subaba">${nGrade}</span>${nAtrasadas ? ` <span class="cron-badge-atrasada" title="Ideias com a data prevista vencida">⏰ ${nAtrasadas}</span>` : ""}</button>
          <button type="button" class="sub-aba-btn${estado.lista === LISTA_PORT ? " ativo" : ""}" data-pcron="lista" data-lista="${LISTA_PORT}">No portfólio <span class="contagem-subaba">${nPort}</span></button>
        </div>
        <div class="pcron-topo-botoes">
          <button type="button" class="btn-fantasma" data-pcron="editar-nichos">Editar nichos</button>
          <button type="button" class="botao-add-tarefa" data-pcron="nova">+ Nova ideia</button>
        </div>
      </div>
      ${contadorNichos()}
      <div class="cron-filtros">
        <label>Nicho<select data-pcron="filtro-nicho">${opcoes(estado.nichos, estado.filtroNicho, "Todos")}</select></label>
        <label>Data comemorativa<select data-pcron="filtro-data">${opcoes(DATAS, estado.filtroData, "Todas")}</select></label>
        <label>Status<select data-pcron="filtro-status">${opcoes(STATUS, estado.filtroStatus, "Todos")}</select></label>
        ${estado.filtroStatus ? "" : `<label class="cron-check"><input type="checkbox" data-pcron="mostrar-descartados"${estado.mostrarDescartados ? " checked" : ""}> Mostrar descartados (${nDescartados})</label>`}
      </div>
      <div id="pcronLista"></div>`;
    renderizarLista();
  }

  function renderizarLista(){
    const alvo = $("pcronLista");
    if (!alvo) return;
    const lista = itensVisiveis();
    if (!lista.length){
      alvo.innerHTML = `<p class="cron-vazio">${filtroLigado() ? "Nada encontrado com esses filtros." : estado.lista === "Grade" ? "Nenhuma ideia ainda. Clique em \"+ Nova ideia\"." : "Nenhum vídeo no portfólio ainda."}</p>`;
      return;
    }
    alvo.innerHTML = celular() ? lista.map(cartaoCelular).join("") : tabelaComputador(lista);
  }

  // ---------- Computador: linhas finas ----------
  function tabelaComputador(lista){
    const grade = estado.lista === "Grade";
    return `<div class="cron-tabela pcron-tabela${grade ? "" : " pcron-port"}">
      <div class="cron-linha pcron-linha cron-cabecalho">
        <span></span><span>${grade ? "Data prevista" : "Entrou em"}</span><span>Ideia</span><span>Nicho</span><span>Produto</span><span>Formato</span><span>Status</span><span></span>
      </div>
      ${lista.map(it => linhaComputador(it, grade)).join("")}
    </div>`;
  }

  function linhaComputador(it, grade){
    const aberto = estado.abertos.has(it.id);
    const data = grade ? it.data_prevista : it.data_portfolio;
    return `
      <div class="cron-bloco${it.status === "Descartado" ? " descartado" : ""}${aberto ? " aberto" : ""}" data-id="${it.id}"${grade ? ` data-arrastavel="1"` : ""}>
        <div class="cron-linha pcron-linha" data-pcron="alternar" data-id="${it.id}">
          <span class="cron-alca"${grade ? ` draggable="true" title="Arraste pra mudar a ordem"` : ""}>${grade ? "⋮⋮" : ""}</span>
          <span class="pcron-data${data ? "" : " vazia"}">${data ? esc(dataCurta(data)) : "—"}</span>
          <span class="pcron-txt pcron-titulo" title="${esc(it.titulo)}">${esc(it.titulo)}</span>
          <span class="pcron-txt" title="${esc(it.nicho)}">${esc(it.nicho) || '<span class="cron-placeholder">—</span>'}</span>
          <span class="pcron-txt" title="${esc(it.produto)}">${esc(it.produto) || '<span class="cron-placeholder">—</span>'}</span>
          <span class="pcron-txt" title="${esc(it.formato)}">${esc(it.formato) || '<span class="cron-placeholder">—</span>'}</span>
          <select class="pcron-status" data-pcron="campo" data-campo="status" data-id="${it.id}" aria-label="Status">${opcoes(STATUS, it.status)}</select>
          <span class="pcron-acoes">
            ${linkSeguro(it.link_roteiro) ? `<a class="pcron-icone" href="${esc(linkSeguro(it.link_roteiro))}" target="_blank" rel="noopener noreferrer" title="Abrir o roteiro (nova aba)">📄</a>` : ""}
            ${temRoteiro(it) ? `<span class="pcron-icone" title="Tem roteiro escrito (abra a ideia pra ver)">📝</span>` : ""}
            ${linkSeguro(it.link_video) ? `<a class="pcron-icone" href="${esc(linkSeguro(it.link_video))}" target="_blank" rel="noopener noreferrer" title="Abrir o vídeo final">🎬</a>` : ""}
            ${atrasada(it) ? `<span class="cron-badge-atrasada" title="A data prevista já passou e o vídeo ainda não entrou no portfólio">⏰ atrasada</span>` : ""}
            <span class="cron-ver-mais">${aberto ? "▾ fechar" : "▸ abrir"}</span>
          </span>
        </div>
        ${aberto ? `<div class="cron-detalhes pcron-detalhes">${detalhes(it)}</div>` : ""}
      </div>`;
  }

  // ---------- Celular: cartões compactos ----------
  function cartaoCelular(it){
    const aberto = estado.abertos.has(it.id);
    const grade = estado.lista === "Grade";
    const data = grade ? it.data_prevista : it.data_portfolio;
    return `
      <div class="cron-cartao${it.status === "Descartado" ? " descartado" : ""}${aberto ? " aberto" : ""}" data-id="${it.id}">
        <div class="cron-cartao-topo">
          <button type="button" class="cron-cartao-resumo" data-pcron="alternar" data-id="${it.id}" aria-expanded="${aberto}">
            ${data ? `<span class="cron-data-curta">${esc(ddmm(data))}</span>` : ""}
            <span class="cron-cartao-ideia">${esc(it.titulo)}</span>
            ${linkSeguro(it.link_roteiro) ? `<span class="cron-tem-link" title="Tem link do roteiro">📄</span>` : ""}
            ${temRoteiro(it) ? `<span class="cron-tem-link" title="Tem roteiro escrito">📝</span>` : ""}
            <span class="pcron-etiqueta">${esc(it.status)}</span>
            ${atrasada(it) ? `<span class="cron-badge-atrasada" title="Atrasada">⏰</span>` : ""}
          </button>
          ${grade ? `<span class="cron-setas">
            <button type="button" data-pcron="subir" data-id="${it.id}" aria-label="Subir">↑</button>
            <button type="button" data-pcron="descer" data-id="${it.id}" aria-label="Descer">↓</button>
          </span>` : ""}
        </div>
        ${aberto ? `<div class="cron-detalhes pcron-detalhes">${detalhes(it)}</div>` : ""}
      </div>`;
  }

  // ---------- Card aberto: todos os campos ----------
  function campoSelect(it, campo, rotulo, lista, vazio){
    return `<label>${esc(rotulo)}<select data-pcron="campo" data-campo="${campo}" data-id="${it.id}">${opcoes(lista, it[campo] || "", vazio)}</select></label>`;
  }
  function campoTexto(it, campo, rotulo, extra){
    return `<label${extra && extra.largo ? ` class="pcron-largo"` : ""}>${esc(rotulo)}<input type="${extra && extra.tipo || "text"}" value="${esc(it[campo] || "")}" data-pcron="campo" data-campo="${campo}" data-id="${it.id}"${extra && extra.placeholder ? ` placeholder="${esc(extra.placeholder)}"` : ""}${extra && extra.tipo === "url" ? ` inputmode="url"` : ""}></label>`;
  }

  function detalhes(it){
    const link = linkSeguro(it.link_video);
    const linkRot = linkSeguro(it.link_roteiro);
    const editandoObs = estado.editandoObs === it.id;
    return `
      ${atrasada(it) ? `<div><span class="cron-badge-atrasada">⏰ atrasada: a data prevista (${esc(ddmm(it.data_prevista))}) já passou</span></div>` : ""}
      <div class="pcron-campos">
        ${campoTexto(it, "titulo", "Título da ideia", { largo: true })}
        ${campoSelect(it, "nicho", "Nicho", estado.nichos, "—")}
        ${campoTexto(it, "produto", "Produto", { placeholder: "Ex.: depiladora recarregável" })}
        ${campoTexto(it, "marca", "Marca (opcional)")}
        ${campoSelect(it, "data_comemorativa", "Data comemorativa (opcional)", DATAS, "—")}
        ${campoSelect(it, "formato", "Formato", FORMATOS, "—")}
        ${campoSelect(it, "tem_produto", "Tenho o produto?", TEM_PRODUTO, "—")}
        ${campoSelect(it, "status", "Status", STATUS)}
        ${campoTexto(it, "data_prevista", "Data prevista (opcional)", { tipo: "date" })}
        ${it.lista === LISTA_PORT ? campoTexto(it, "data_portfolio", "Entrou no portfólio em", { tipo: "date" }) : ""}
        <label class="pcron-largo">Link do roteiro (opcional)
          <span class="pcron-link-linha">
            <input type="url" inputmode="url" placeholder="https://…" value="${esc(it.link_roteiro || "")}" data-pcron="campo-link" data-campo="link_roteiro" data-id="${it.id}">
            ${linkRot ? `<a class="btn-fantasma" href="${esc(linkRot)}" target="_blank" rel="noopener noreferrer">📄 Abrir</a>` : ""}
          </span>
        </label>
        <label class="pcron-largo">Link do vídeo final (opcional)
          <span class="pcron-link-linha">
            <input type="url" inputmode="url" placeholder="https://…" value="${esc(it.link_video || "")}" data-pcron="campo-link" data-campo="link_video" data-id="${it.id}">
            ${link ? `<a class="btn-fantasma" href="${esc(link)}" target="_blank" rel="noopener noreferrer">🎬 Abrir</a>` : ""}
          </span>
        </label>
      </div>

      <div class="pcron-secao">
        <div class="pcron-secao-topo">
          <span class="cron-detalhes-rotulo">Roteiro</span>
          <span class="pcron-secao-botoes">
            ${temRoteiro(it) ? `<button type="button" class="btn-fantasma" data-pcron="roteiro-copiar" data-id="${it.id}">Copiar</button>` : ""}
            <button type="button" class="btn-fantasma" data-pcron="roteiro-colar" data-id="${it.id}">📋 ${temRoteiro(it) ? "Editar / colar de novo" : "Colar roteiro"}</button>
          </span>
        </div>
        ${roteiroHtml(it)}
      </div>

      <div class="pcron-secao">
        <div class="cron-detalhes-rotulo">Observações</div>
        ${editandoObs
          ? `<textarea class="cron-obs-editar" id="pcronObsTexto-${it.id}" rows="12">${esc(it.observacoes || "")}</textarea>
             <div class="cron-botoes">
               <button type="button" class="btn-fantasma" data-pcron="obs-cancelar" data-id="${it.id}">Cancelar</button>
               <button type="button" class="botao-add-tarefa" data-pcron="obs-salvar" data-id="${it.id}">Salvar observações</button>
             </div>`
          : `<div class="cron-obs-texto">${it.observacoes ? esc(it.observacoes) : '<span class="cron-placeholder">Sem observações.</span>'}</div>
             <div class="cron-botoes">
               <button type="button" class="btn-fantasma" data-pcron="obs-editar" data-id="${it.id}">Editar observações</button>
             </div>`}
      </div>`;
  }

  function roteiroHtml(it){
    if (!temRoteiro(it)) return `<p class="cron-placeholder pcron-sem-roteiro">Sem roteiro ainda. Use "📋 Colar roteiro": ele separa sozinho em blocos.</p>`;
    const r = it.roteiro;
    return `<div class="pcron-roteiro">
      ${r.titulo ? `<div class="pcron-rot-titulo">${esc(r.titulo)}</div>` : ""}
      ${r.texto_tela_inicial ? `<div class="pcron-rot-campo"><span>Texto na tela</span><p>${esc(r.texto_tela_inicial)}</p></div>` : ""}
      <ol class="pcron-rot-blocos">
        ${r.blocos.map(b => `<li>
          <strong>${esc(b.titulo || "(sem nome)")}</strong>
          ${b.cena ? `<div class="pcron-rot-campo"><span>Cena</span><p>${esc(b.cena)}</p></div>` : ""}
          <div class="pcron-rot-campo"><span>Fala</span><p>${esc(b.fala) || "—"}</p></div>
          ${b.tela ? `<div class="pcron-rot-campo"><span>Tela</span><p>${esc(b.tela)}</p></div>` : ""}
        </li>`).join("")}
      </ol>
      ${r.legenda ? `<div class="pcron-rot-campo"><span>Legenda</span><p>${esc(r.legenda)}</p></div>` : ""}
    </div>`;
  }

  /* ------------------------------ Ações ------------------------------ */
  async function mudarCampo(el){
    const id = el.dataset.id, campo = el.dataset.campo;
    const it = estado.itens.find(x => x.id === id);
    if (!it) return;
    let valor = el.value;
    if (campo === "titulo" && !valor.trim()){ alert("O título da ideia não pode ficar vazio."); el.value = it.titulo; return; }
    if (campo === "data_portfolio" && !valor){ alert("A data em que entrou no portfólio não pode ficar vazia."); el.value = it.data_portfolio || ""; return; }
    valor = campo === "titulo" ? valor.trim() : vazioNulo(valor);
    if ((it[campo] ?? null) === valor) return;
    const campos = { [campo]: valor };
    if (campo === "status" && valor === LISTA_PORT) estado.abertos.delete(id);   // vai pra outra lista
    if (campo === "status" && it.status === LISTA_PORT && valor !== LISTA_PORT) estado.abertos.delete(id);
    el.disabled = true;
    await salvar(id, campos);
  }

  async function mudarLink(el){
    const campo = el.dataset.campo === "link_roteiro" ? "link_roteiro" : "link_video";
    const it = estado.itens.find(x => x.id === el.dataset.id);
    const valor = el.value.trim();
    if (valor && !linkSeguro(valor)){
      alert(`O link ${campo === "link_roteiro" ? "do roteiro" : "do vídeo"} precisa começar com https:// (copie o endereço completo).`);
      el.value = (it && it[campo]) || "";
      return;
    }
    if (it && valor !== (it[campo] || "")) await salvar(it.id, { [campo]: valor || null });
  }

  // Coloca "id" antes/depois de "alvoId" na Grade, mexendo só na posição do item movido
  async function moverPara(id, alvoId, lado){
    if (id === alvoId) return;
    const grade = gradeOrdenada().filter(x => x.id !== id);
    const i = grade.findIndex(x => x.id === alvoId);
    if (i < 0) return;
    let nova;
    if (lado === "antes"){
      const anterior = grade[i - 1];
      nova = anterior ? (anterior.posicao + grade[i].posicao) / 2 : grade[i].posicao - 1;
    } else {
      const seguinte = grade[i + 1];
      nova = seguinte ? (grade[i].posicao + seguinte.posicao) / 2 : grade[i].posicao + 1;
    }
    const it = estado.itens.find(x => x.id === id);
    const anteriorPos = it.posicao;
    it.posicao = nova;            // mostra na hora
    renderizarLista();
    const ok = await salvar(id, { posicao: nova });
    if (!ok){ it.posicao = anteriorPos; renderizarLista(); }
  }

  function subirDescer(id, direcao){
    const visiveis = itensVisiveis();
    const i = visiveis.findIndex(x => x.id === id);
    const vizinho = visiveis[direcao === "subir" ? i - 1 : i + 1];
    if (vizinho) moverPara(id, vizinho.id, direcao === "subir" ? "antes" : "depois");
  }

  /* ------------------------------ Nova ideia ------------------------------ */
  function abrirNova(){
    const j = janela("pcronJanelaNova", `
      <h2>Nova ideia</h2>
      <div class="pcron-campos">
        <label class="pcron-largo">Título da ideia *<input type="text" id="pcronNovaTitulo" maxlength="500"></label>
        <label>Nicho<select id="pcronNovaNicho">${opcoes(estado.nichos, estado.filtroNicho, "—")}</select></label>
        <label>Produto<input type="text" id="pcronNovaProduto" placeholder="Ex.: depiladora recarregável"></label>
        <label>Marca (opcional)<input type="text" id="pcronNovaMarca"></label>
        <label>Data comemorativa (opcional)<select id="pcronNovaData">${opcoes(DATAS, estado.filtroData, "—")}</select></label>
        <label>Formato<select id="pcronNovaFormato">${opcoes(FORMATOS, "", "—")}</select></label>
        <label>Tenho o produto?<select id="pcronNovaTem">${opcoes(TEM_PRODUTO, "", "—")}</select></label>
        <label>Status<select id="pcronNovaStatus">${opcoes(STATUS.filter(s => s !== LISTA_PORT && s !== "Descartado"), "Ideia")}</select></label>
        <label>Data prevista (opcional)<input type="date" id="pcronNovaPrevista"></label>
        <label class="pcron-largo">Link do roteiro (opcional)<input type="url" inputmode="url" id="pcronNovaLinkRot" placeholder="https://…"></label>
        <label class="pcron-largo">Link do vídeo final (opcional)<input type="url" inputmode="url" id="pcronNovaLink" placeholder="https://…"></label>
        <label class="pcron-largo">Observações<textarea id="pcronNovaObs" rows="5"></textarea></label>
      </div>
      <p class="cron-dica">Entra no fim da Grade. O roteiro escrito você cola depois, abrindo a ideia (ou pede pro Claude salvar direto pelo conector).</p>
      <div class="pcron-janela-rodape">
        <button type="button" class="btn-fantasma" data-pcj="fechar">Cancelar</button>
        <button type="button" class="botao-add-tarefa" data-pcj="salvar-nova">Salvar ideia</button>
      </div>`);
    j.querySelector("#pcronNovaTitulo").focus();
  }

  async function salvarNova(botao){
    const titulo = $("pcronNovaTitulo").value.trim();
    if (!titulo){ alert("Escreve o título da ideia."); $("pcronNovaTitulo").focus(); return; }
    const link = $("pcronNovaLink").value.trim();
    if (link && !linkSeguro(link)){ alert("O link do vídeo precisa começar com https://"); $("pcronNovaLink").focus(); return; }
    const linkRot = $("pcronNovaLinkRot").value.trim();
    if (linkRot && !linkSeguro(linkRot)){ alert("O link do roteiro precisa começar com https://"); $("pcronNovaLinkRot").focus(); return; }
    const linha = {
      titulo,
      nicho: vazioNulo($("pcronNovaNicho").value),
      produto: vazioNulo($("pcronNovaProduto").value),
      marca: vazioNulo($("pcronNovaMarca").value),
      data_comemorativa: vazioNulo($("pcronNovaData").value),
      formato: vazioNulo($("pcronNovaFormato").value),
      tem_produto: vazioNulo($("pcronNovaTem").value),
      status: $("pcronNovaStatus").value,
      data_prevista: $("pcronNovaPrevista").value || null,
      link_video: link || null,
      ...(linkRot ? { link_roteiro: linkRot } : {}),
      observacoes: vazioNulo($("pcronNovaObs").value)
    };
    botao.disabled = true; botao.textContent = "Salvando…";
    const { data, error } = await Auth.client.from(TABELA).insert(linha).select();
    botao.disabled = false; botao.textContent = "Salvar ideia";
    if (error || !data || !data.length){
      console.error("Atualização do portfólio: erro ao criar", error);
      alert("Não deu pra salvar a ideia. Tenta de novo — nada foi perdido.");
      return;
    }
    estado.itens.push(data[0]);
    fecharJanela();
    estado.lista = "Grade";
    renderizar();
  }

  /* ------------------------------ Editar nichos ------------------------------ */
  function abrirNichos(){
    const j = janela("pcronJanelaNichos", `
      <h2>Editar nichos</h2>
      <p class="cron-dica" style="margin-top:0">Um nicho por linha. Pode incluir, tirar ou mudar a ordem. As ideias que já usam um nicho removido continuam com ele.</p>
      <textarea id="pcronNichosTexto" rows="12" spellcheck="false">${esc(estado.nichos.join("\n"))}</textarea>
      <div class="pcron-janela-rodape">
        <button type="button" class="btn-fantasma" data-pcj="fechar">Cancelar</button>
        <button type="button" class="botao-add-tarefa" data-pcj="salvar-nichos">Salvar nichos</button>
      </div>`);
    j.querySelector("#pcronNichosTexto").focus();
  }

  async function salvarNichos(botao){
    const lista = [...new Set($("pcronNichosTexto").value.split("\n").map(l => l.trim()).filter(Boolean))].slice(0, 60);
    if (!lista.length){ alert("Deixe pelo menos um nicho."); return; }
    botao.disabled = true; botao.textContent = "Salvando…";
    const { error } = await Auth.client.from("assistente_config").upsert({ chave: CHAVE_NICHOS, valor: lista }, { onConflict: "chave" });
    botao.disabled = false; botao.textContent = "Salvar nichos";
    if (error){ console.error("Atualização do portfólio: erro ao salvar nichos", error); alert("Não deu pra salvar os nichos. Tenta de novo."); return; }
    estado.nichos = lista;
    if (estado.filtroNicho && !lista.includes(estado.filtroNicho)) estado.filtroNicho = "";
    fecharJanela();
    renderizar();
  }

  /* ------------------------------ Colar roteiro ------------------------------ */
  // Usa o MESMO leitor da aba Roteiros (separarRoteiroQualquer / separarHtmlDaPagina /
  // roteiroParaTexto, em js/roteiro-blocos.js). Aqui não tem link de aprovação.
  function abrirColar(id){
    const it = estado.itens.find(x => x.id === id);
    if (!it) return;
    estado.colando = { id, resultado: null };
    const textoAtual = temRoteiro(it) && window.roteiroParaTexto ? roteiroParaTexto(it.roteiro) : "";
    const j = janela("pcronJanelaColar", `
      <h2>Colar roteiro</h2>
      <div id="pcronColarPasso1">
        <p class="cron-dica" style="margin-top:0"><strong>Pode colar direto da página do seu roteiro</strong> (selecionar tudo + copiar): eu separo os blocos sozinha. Ou use o formato abaixo: <strong>##</strong> começa um bloco novo; CENA e TELA são opcionais.</p>
        <textarea id="pcronColarTexto" rows="14" spellcheck="false" placeholder="TÍTULO: ...
TEXTO NA TELA: ...

## Gancho
CENA: ...
FALA: ...
TELA: ...

## Próximo bloco
FALA: ...">${esc(textoAtual)}</textarea>
        <div class="pcron-janela-rodape">
          <button type="button" class="btn-fantasma" data-pcj="fechar">Cancelar</button>
          <button type="button" class="botao-add-tarefa" data-pcj="separar">Separar em blocos →</button>
        </div>
      </div>
      <div id="pcronColarPasso2" class="oculto">
        <p class="cron-dica" style="margin-top:0">Confira como ficou antes de usar. Nada foi salvo ainda.</p>
        <div id="pcronColarResultado"></div>
        <div class="pcron-janela-rodape">
          <button type="button" class="btn-fantasma" data-pcj="voltar">← Voltar e corrigir o texto</button>
          <button type="button" class="botao-add-tarefa" data-pcj="usar">Salvar roteiro</button>
        </div>
      </div>`);
    const area = j.querySelector("#pcronColarTexto");
    area.focus();
    area.addEventListener("paste", (e) => {
      const html = e.clipboardData && e.clipboardData.getData("text/html");
      if (!html || !window.separarHtmlDaPagina) return;
      let r = null;
      try { r = separarHtmlDaPagina(html); } catch (erro) { console.error("Não deu pra ler a formatação colada:", erro); }
      if (!r || !r.blocos.length) return;   // deixa colar o texto normal
      e.preventDefault();
      area.value = roteiroParaTexto(r);
      separarColado();
    });
  }

  function separarColado(){
    if (!window.separarRoteiroQualquer){ alert("O leitor de roteiro não carregou. Atualize a página e tente de novo."); return; }
    const c = separarRoteiroQualquer($("pcronColarTexto").value);
    estado.colando.resultado = c;
    const usar = document.querySelector('#pcronJanelaColar [data-pcj="usar"]');
    usar.disabled = !c.blocos.length;
    $("pcronColarResultado").innerHTML = `
      ${(c.avisos || []).map(a => `<div class="pcron-aviso">⚠️ ${esc(a)}</div>`).join("") || (c.blocos.length ? `<div class="pcron-ok">✓ Tudo separado certinho: ${c.blocos.length} ${c.blocos.length === 1 ? "bloco" : "blocos"}${c.legenda ? " + legenda" : ""}.</div>` : "")}
      ${c.blocos.length ? roteiroHtml({ roteiro: c }) : `<div class="pcron-aviso">⚠️ Não achei nenhum bloco. Confira se cada bloco começa com "## " ou se o texto veio da página do roteiro.</div>`}`;
    $("pcronColarPasso1").classList.add("oculto");
    $("pcronColarPasso2").classList.remove("oculto");
  }

  async function usarColado(botao){
    const c = estado.colando && estado.colando.resultado;
    if (!c || !c.blocos.length) return;
    const roteiro = {
      titulo: c.titulo || "", texto_tela_inicial: c.texto_tela_inicial || "",
      blocos: c.blocos.map(b => ({ titulo: b.titulo || "", cena: b.cena || "", fala: b.fala || "", tela: b.tela || "" })),
      legenda: c.legenda || ""
    };
    botao.disabled = true; botao.textContent = "Salvando…";
    const id = estado.colando.id;
    const ok = await salvar(id, { roteiro });
    botao.disabled = false; botao.textContent = "Salvar roteiro";
    if (!ok) return;
    estado.abertos.add(id);
    fecharJanela();
    renderizarLista();
  }

  async function copiarRoteiro(id, botao){
    const it = estado.itens.find(x => x.id === id);
    if (!it || !temRoteiro(it)) return;
    try { await navigator.clipboard.writeText(roteiroParaTexto(it.roteiro)); botao.textContent = "Copiado!"; setTimeout(() => { botao.textContent = "Copiar"; }, 2000); }
    catch (e) { alert("Não deu pra copiar sozinho. Abra \"Editar / colar de novo\" e copie com Ctrl+C."); }
  }

  /* ------------------------------ Janelas ------------------------------ */
  function janela(id, html){
    fecharJanela();
    const fundo = document.createElement("div");
    fundo.className = "ugc-modal-overlay pcron-overlay";
    fundo.id = id;
    fundo.setAttribute("role", "dialog");
    fundo.setAttribute("aria-modal", "true");
    fundo.innerHTML = `<div class="pcron-janela">${html}</div>`;
    document.body.appendChild(fundo);
    fundo.addEventListener("click", (e) => {
      if (e.target === fundo) return fecharJanela();
      const b = e.target.closest("[data-pcj]");
      if (!b) return;
      const acao = b.dataset.pcj;
      if (acao === "fechar") fecharJanela();
      else if (acao === "salvar-nova") salvarNova(b);
      else if (acao === "salvar-nichos") salvarNichos(b);
      else if (acao === "separar") separarColado();
      else if (acao === "voltar"){ $("pcronColarPasso1").classList.remove("oculto"); $("pcronColarPasso2").classList.add("oculto"); }
      else if (acao === "usar") usarColado(b);
    });
    return fundo;
  }
  function fecharJanela(){
    document.querySelectorAll(".pcron-overlay").forEach(x => x.remove());
    estado.colando = null;
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.querySelector(".pcron-overlay")) fecharJanela(); });

  /* ------------------------------ Eventos ------------------------------ */
  function ligarEventos(){
    const raiz = $("pcronRaiz");
    if (!raiz) return;

    raiz.addEventListener("click", async (e) => {
      // Clicar em campo, select ou link (ex.: status na linha) não abre nem fecha a linha
      if (e.target.closest("select, input, textarea, a")) return;
      const el = e.target.closest("[data-pcron]");
      if (!el) return;
      const acao = el.dataset.pcron, id = el.dataset.id;
      if (acao === "lista"){ estado.lista = el.dataset.lista; renderizar(); }
      else if (acao === "nova") abrirNova();
      else if (acao === "editar-nichos") abrirNichos();
      else if (acao === "recarregar") carregar(true);
      else if (acao === "alternar"){
        if (e.target.closest(".cron-alca")) return;
        estado.abertos.has(id) ? estado.abertos.delete(id) : estado.abertos.add(id);
        if (estado.editandoObs === id && !estado.abertos.has(id)) estado.editandoObs = null;
        renderizarLista();
      }
      else if (acao === "subir" || acao === "descer") subirDescer(id, acao);
      else if (acao === "roteiro-colar") abrirColar(id);
      else if (acao === "roteiro-copiar") copiarRoteiro(id, el);
      else if (acao === "obs-editar"){ estado.editandoObs = id; renderizarLista(); const t = $(`pcronObsTexto-${id}`); if (t) t.focus(); }
      else if (acao === "obs-cancelar"){ estado.editandoObs = null; renderizarLista(); }
      else if (acao === "obs-salvar"){
        const valor = $(`pcronObsTexto-${id}`).value;
        el.disabled = true;
        estado.editandoObs = null;
        await salvar(id, { observacoes: valor.trim() === "" ? null : valor });
      }
    });

    raiz.addEventListener("change", (e) => {
      const el = e.target;
      const acao = el.dataset.pcron;
      if (acao === "campo") mudarCampo(el);
      else if (acao === "campo-link") mudarLink(el);
      else if (acao === "filtro-nicho"){ estado.filtroNicho = el.value; renderizar(); }
      else if (acao === "filtro-data"){ estado.filtroData = el.value; renderizar(); }
      else if (acao === "filtro-status"){ estado.filtroStatus = el.value; renderizar(); }
      else if (acao === "mostrar-descartados"){ estado.mostrarDescartados = el.checked; renderizar(); }
    });

    // ---------- Arrastar linhas (computador, só na Grade) ----------
    let arrastando = null;
    raiz.addEventListener("dragstart", (e) => {
      const alca = e.target.closest && e.target.closest(".cron-alca[draggable='true']");
      if (!alca) return;
      const bloco = alca.closest(".cron-bloco");
      arrastando = bloco.dataset.id;
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", arrastando); e.dataTransfer.setDragImage(bloco, 12, 12); } catch (erro) {}
      bloco.classList.add("arrastando");
    });
    const limparMarcas = () => raiz.querySelectorAll(".solta-antes, .solta-depois").forEach(x => x.classList.remove("solta-antes", "solta-depois"));
    raiz.addEventListener("dragover", (e) => {
      if (!arrastando) return;
      const bloco = e.target.closest(".cron-bloco[data-arrastavel]");
      if (!bloco || bloco.dataset.id === arrastando){ limparMarcas(); return; }
      e.preventDefault();
      const r = bloco.getBoundingClientRect();
      const antes = e.clientY < r.top + Math.min(r.height, 40) / 2;
      limparMarcas();
      bloco.classList.add(antes ? "solta-antes" : "solta-depois");
    });
    raiz.addEventListener("drop", (e) => {
      if (!arrastando) return;
      const bloco = e.target.closest(".cron-bloco[data-arrastavel]");
      e.preventDefault();
      const id = arrastando;
      arrastando = null;
      if (!bloco || bloco.dataset.id === id){ limparMarcas(); return; }
      const lado = bloco.classList.contains("solta-antes") ? "antes" : "depois";
      limparMarcas();
      moverPara(id, bloco.dataset.id, lado);
    });
    raiz.addEventListener("dragend", () => {
      arrastando = null;
      limparMarcas();
      raiz.querySelectorAll(".arrastando").forEach(x => x.classList.remove("arrastando"));
    });

    // Celular ↔ computador: redesenha quando cruza o tamanho
    let eraCelular = celular();
    window.addEventListener("resize", () => {
      if (celular() !== eraCelular){ eraCelular = celular(); if (estado.carregado) renderizarLista(); }
    });
  }

  /* --------------------- Sub-abas da aba Portfólio --------------------- */
  // "Análise" = tudo o que já existia (não muda nada). "Atualização do portfólio" = este cronograma.
  function trocarSubAba(qual){
    const atualizacao = qual === "atualizacao";
    document.querySelectorAll("#subAbasPortfolio .sub-aba-btn").forEach(b => b.classList.toggle("ativo", b.dataset.subabaPort === qual));
    $("portSubAnalise").classList.toggle("oculto", atualizacao);
    $("portSubAtualizacao").classList.toggle("oculto", !atualizacao);
    // O filtro de período (7d/30d/90d) é só da Análise
    const filtro = $("filtroPeriodo");
    if (filtro) filtro.classList.toggle("oculto", atualizacao);
    if (atualizacao) carregar();
  }
  window.subAbaPortfolioAtualizacaoAberta = () => { const s = $("portSubAtualizacao"); return !!s && !s.classList.contains("oculto"); };
  window.carregarAtualizacaoPortfolio = () => carregar();

  /* ------------------------------ Estilos ------------------------------ */
  function injetarEstilos(){
    if ($("pcronEstilos")) return;
    const s = document.createElement("style");
    s.id = "pcronEstilos";
    s.textContent = `
      #subAbasPortfolio{ margin-bottom:18px; }
      .pcron-topo-botoes{ display:flex; gap:8px; flex-wrap:wrap; }
      .pcron-contador{ display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-bottom:12px; font-size:.78rem; }
      .pcron-contador-rotulo{ font-size:.7rem; font-weight:700; text-transform:uppercase; letter-spacing:.05em; color:var(--texto-suave); margin-right:4px; }
      .pcron-chip{ padding:3px 10px; border-radius:999px; border:1px solid var(--borda); background:var(--branco); color:var(--grafite); white-space:nowrap; }
      .pcron-chip b{ font-weight:700; margin-left:2px; }
      .pcron-chip.zero{ color:var(--texto-suave); background:transparent; }
      .pcron-linha{ grid-template-columns: 22px 104px minmax(0,2fr) minmax(0,.9fr) minmax(0,1.1fr) minmax(0,1fr) 168px 150px; cursor:pointer; }
      .pcron-tabela .cron-cabecalho{ cursor:default; }
      .pcron-port .pcron-linha{ grid-template-columns: 0 104px minmax(0,2fr) minmax(0,.9fr) minmax(0,1.1fr) minmax(0,1fr) 168px 150px; }
      .pcron-data{ font-size:.8rem; font-weight:600; color:var(--grafite); white-space:nowrap; }
      .pcron-data.vazia{ color:var(--texto-suave); font-weight:500; opacity:.7; }
      .pcron-txt{ white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; color:var(--grafite); }
      .pcron-titulo{ font-weight:600; }
      .pcron-status{
        font-family:'Outfit', sans-serif; font-size:.74rem; font-weight:600; padding:4px 8px; border-radius:999px; width:100%; min-width:0;
        border:1px solid var(--borda); background:var(--creme); color:var(--grafite); cursor:pointer; text-overflow:ellipsis;
      }
      .pcron-status:focus{ outline:none; border-color:var(--coral); }
      .pcron-acoes{ display:flex; align-items:center; justify-content:flex-end; gap:6px; min-width:0; white-space:nowrap; }
      .pcron-icone{ text-decoration:none; font-size:.9rem; line-height:1; }
      .pcron-etiqueta{ font-size:.68rem; font-weight:600; padding:3px 9px; border-radius:999px; border:1px solid var(--borda); background:var(--creme); color:var(--grafite); white-space:nowrap; flex-shrink:0; max-width:40%; overflow:hidden; text-overflow:ellipsis; }
      .pcron-detalhes{ gap:16px; cursor:default; }
      .pcron-campos{ display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:10px 14px; }
      .pcron-campos label{ display:flex; flex-direction:column; gap:4px; font-size:.74rem; font-weight:600; color:var(--texto-suave); min-width:0; }
      .pcron-campos .pcron-largo{ grid-column:1 / -1; }
      .pcron-campos input, .pcron-campos select, .pcron-campos textarea, #pcronNichosTexto, #pcronColarTexto{
        font-family:'Outfit', sans-serif; font-size:.86rem; padding:7px 9px; border-radius:9px; border:1px solid var(--borda);
        background:var(--creme); color:var(--grafite); width:100%; min-width:0; box-sizing:border-box;
      }
      .pcron-campos input:focus, .pcron-campos select:focus, .pcron-campos textarea:focus, #pcronNichosTexto:focus, #pcronColarTexto:focus{ outline:none; border-color:var(--coral); }
      .pcron-link-linha{ display:flex; gap:8px; align-items:center; }
      .pcron-link-linha a{ text-decoration:none; white-space:nowrap; }
      .pcron-secao{ display:flex; flex-direction:column; gap:8px; border-top:1px solid var(--borda); padding-top:12px; }
      .pcron-secao-topo{ display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; }
      .pcron-secao-botoes{ display:flex; gap:8px; flex-wrap:wrap; }
      .pcron-sem-roteiro{ font-size:.86rem; margin:0; }
      .pcron-roteiro{ background:var(--creme); border-radius:10px; padding:12px 14px; display:flex; flex-direction:column; gap:10px; max-height:70vh; overflow-y:auto; }
      .pcron-rot-titulo{ font-family:'Fraunces', serif; font-weight:600; font-size:1rem; color:var(--grafite); }
      .pcron-rot-blocos{ margin:0; padding-left:20px; display:flex; flex-direction:column; gap:10px; }
      .pcron-rot-blocos li{ font-size:.86rem; color:var(--grafite); }
      .pcron-rot-blocos li > strong{ display:block; margin-bottom:4px; }
      .pcron-rot-campo{ display:flex; flex-direction:column; gap:1px; margin-bottom:4px; }
      .pcron-rot-campo > span{ font-size:.66rem; font-weight:700; text-transform:uppercase; letter-spacing:.05em; color:var(--texto-suave); }
      .pcron-rot-campo > p{ margin:0; white-space:pre-wrap; overflow-wrap:anywhere; font-size:.86rem; line-height:1.5; color:var(--grafite); }
      .pcron-overlay{ z-index:9000; }
      .pcron-janela{
        background:var(--branco); border-radius:16px; padding:22px; width:min(720px, 94vw); max-height:90vh; overflow-y:auto;
        box-shadow:0 20px 60px rgba(0,0,0,.25); display:flex; flex-direction:column; gap:12px; box-sizing:border-box;
      }
      .pcron-janela h2{ font-family:'Fraunces', serif; font-size:1.2rem; margin:0; color:var(--grafite); }
      .pcron-janela textarea{ resize:vertical; line-height:1.5; }
      .pcron-janela-rodape{ display:flex; justify-content:flex-end; gap:10px; flex-wrap:wrap; margin-top:6px; }
      .pcron-janela .botao-add-tarefa:disabled{ opacity:.45; cursor:not-allowed; }
      .pcron-aviso{ font-size:.82rem; color:#8A5A00; background:#FFF4D6; border-radius:8px; padding:6px 10px; margin-bottom:6px; }
      .pcron-ok{ font-size:.82rem; color:var(--verde); font-weight:600; margin-bottom:6px; }
      @media (max-width: 700px){
        .pcron-topo-botoes{ width:100%; }
        .pcron-topo-botoes > *{ flex:1 1 auto; }
        .pcron-campos{ grid-template-columns:1fr; }
        .pcron-janela{ padding:16px; }
        .pcron-link-linha{ flex-direction:column; align-items:stretch; }
      }
    `;
    document.head.appendChild(s);
  }

  function iniciar(){
    injetarEstilos();
    ligarEventos();
    const barra = $("subAbasPortfolio");
    if (barra) barra.addEventListener("click", (e) => {
      const b = e.target.closest("[data-subaba-port]");
      if (b) trocarSubAba(b.dataset.subabaPort);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
