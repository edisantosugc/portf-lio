/* =========================================================================
   js/nf-trabalhos.js — Notas fiscais ligadas aos trabalhos + "pasta completa"

   Carregado ANTES do script principal do painel.html (script comum, como
   js/trabalhos.js). Nomes novos começam com "nft"/"NFT_".

   - A nota fiscal fica guardada num lugar só: Administrativo → Notas Fiscais
     (tabela painel_notas_fiscais). Ela aponta pro trabalho (trabalho_id).
     UMA nota por trabalho (pedido dela, 28/11): trabalho que já tem nota some da
     lista de vínculo, e a janela esconde vincular/subir quando já tem nota.
   - Notas Fiscais: "Vincular a um trabalho" no cadastro e coluna "Trabalho" na
     lista (vincular / trocar / desvincular a qualquer hora).
   - Janela do trabalho = pasta completa: dados da marca (+ cartão CNPJ),
     contrato, notas fiscais (vincular existente / subir nova), roteiros, pagamento.
   - Cadastro do cliente: campo Cartão CNPJ (anexar / ver / trocar / remover),
     no bucket privado documentos-juridicos (pasta cartoes-cnpj/).
   ========================================================================= */

let nftFormTrabalhoId = null; // trabalho escolhido no cadastro de nota nova

/* ---------------------------- utilitários ---------------------------- */
function nftNomeTrabalho(t){
  if (!t) return "";
  return t.tipo_trabalho ? t.tipo_trabalho : `Trabalho de ${t.marca || ""}`;
}
function nftDataTrabalho(t){
  const iso = t.data_fechamento || (t.created_at || "").slice(0, 10);
  return iso ? formatarDataCurta(iso) : "—";
}
function nftTrabalhosDaMarca(clienteId){
  // Todos os trabalhos da marca, inclusive concluídos e arquivados (mais recentes primeiro)
  return ugcCache.filter(t => t.cliente_id === clienteId)
    .sort((a, b) => (b.data_fechamento || b.created_at || "").localeCompare(a.data_fechamento || a.created_at || ""));
}
function nftNotasDoTrabalho(t){
  return notasFiscaisCache.filter(n => n.trabalho_id === t.id || (t.nota_fiscal_id && n.id === t.nota_fiscal_id))
    .sort((a, b) => (a.data_emissao || "").localeCompare(b.data_emissao || ""));
}

/* ---------------------------- janelinha de escolha ---------------------------- */
// Lista simples por cima de tudo. itens: [{ id, html }]. Devolve o id escolhido, "" (desvincular) ou null (cancelou).
function nftEscolher(titulo, itens, opcoes){
  opcoes = opcoes || {};
  return new Promise(resolve => {
    const el = document.createElement("div");
    el.className = "trab-overlay trab-overlay-pergunta";
    el.innerHTML = `
      <div class="nft-escolher" role="dialog" aria-modal="true">
        <h3>${trabEsc(titulo)}</h3>
        ${opcoes.texto ? `<p class="ugc-nota-mini" style="margin-bottom:8px">${opcoes.texto}</p>` : ""}
        <div class="nft-lista">${itens.length ? itens.map(i => `<button type="button" class="nft-opcao${i.id === opcoes.atual ? " marcada" : ""}" data-id="${trabAttr(i.id)}">${i.html}</button>`).join("")
          : `<p class="trab-vazio">${trabEsc(opcoes.vazio || "Nada pra escolher.")}</p>`}</div>
        <div class="trab-form-rodape">
          ${opcoes.atual ? `<button type="button" class="btn-fantasma perigo" data-r="tirar">Desvincular</button>` : ""}
          <button type="button" class="btn-fantasma" data-r="cancelar">Cancelar</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    const fim = (v) => { el.remove(); resolve(v); };
    el.addEventListener("click", (e) => {
      if (e.target === el) return fim(null);
      const o = e.target.closest("[data-id]");
      if (o) return fim(o.dataset.id);
      const r = e.target.closest("[data-r]");
      if (r) fim(r.dataset.r === "tirar" ? "" : null);
    });
  });
}

// Uma nota fiscal por trabalho: trabalho que já tem nota NÃO aparece na lista
// (a não ser o próprio trabalho da nota que está sendo trocada — nfIdAtual).
function nftItensTrabalho(clienteId, nfIdAtual){
  // Só trabalhos com "Emite nota fiscal? Sim" (o "Não" nunca aparece)
  return nftTrabalhosDaMarca(clienteId)
    .filter(t => t.emite_nf === true || nftNotasDoTrabalho(t).some(n => n.id === nfIdAtual))
    .filter(t => !nftNotasDoTrabalho(t).some(n => n.id !== nfIdAtual))
    .map(t => ({
    id: t.id,
    html: `<span class="nft-opcao-nome">${trabEsc(nftNomeTrabalho(t))}</span>
           <span class="nft-opcao-info">${TRAB_ETAPAS[trabEtapa(t)].nome}</span>
           <span class="nft-opcao-info">${trabMoeda(t.valor)}</span>
           <span class="nft-opcao-info">${nftDataTrabalho(t)}</span>`
  }));
}

/* ---------------------------- Notas Fiscais (Administrativo) ---------------------------- */
// Cadastro de nota nova: campo "Vincular a um trabalho"
function nftRenderVinculoForm(){
  const caixa = document.getElementById("nfCampoTrabalhoWrap");
  if (!caixa) return;
  const t = nftFormTrabalhoId ? ugcCache.find(x => x.id === nftFormTrabalhoId) : null;
  caixa.innerHTML = t
    ? `<div class="nft-vinculo"><span><strong>${trabEsc(nftNomeTrabalho(t))}</strong> · ${TRAB_ETAPAS[trabEtapa(t)].nome} · ${trabMoeda(t.valor)}</span>
         <span class="nft-vinculo-botoes"><button type="button" class="trab-botao-fino" data-nft="form-escolher">Trocar</button><button type="button" class="trab-link" data-nft="form-tirar">Desvincular</button></span></div>`
    : `<button type="button" class="trab-botao-fino" data-nft="form-escolher">🔗 Vincular a um trabalho</button>`;
}
async function nftFormEscolher(){
  const clienteId = document.getElementById("nfCampoCliente").value;
  if (!clienteId){ alert("Escolha o cliente primeiro — a lista mostra os trabalhos dessa marca."); return; }
  const id = await nftEscolher("Vincular a qual trabalho?", nftItensTrabalho(clienteId, null),
    { atual: nftFormTrabalhoId, vazio: "Nenhum trabalho dessa marca aguardando nota.", texto: "Trabalhos dessa marca com “Emite nota fiscal? Sim” e ainda sem nota (inclusive concluídos e arquivados)." });
  if (id === null) return;
  nftFormTrabalhoId = id || null;
  nftRenderVinculoForm();
}

// Coluna "Trabalho" na lista de notas
function nftCelulaTrabalhoHtml(nf){
  const t = nf.trabalho_id ? ugcCache.find(x => x.id === nf.trabalho_id) : null;
  return t
    ? `<span class="nft-celula"><button type="button" class="trab-link" data-nft="abrir-trabalho" data-trabalho="${t.id}">${trabEsc(nftNomeTrabalho(t))}</button><button type="button" class="nft-lapis" data-nft="lista-escolher" data-nf="${nf.id}" title="Trocar de trabalho" aria-label="Trocar trabalho">✎</button><button type="button" class="trab-link" data-nft="lista-desvincular" data-nf="${nf.id}">Desvincular</button></span>`
    : `<button type="button" class="trab-botao-fino" data-nft="lista-escolher" data-nf="${nf.id}">🔗 Vincular</button>`;
}
async function nftListaEscolher(nfId){
  const nf = notasFiscaisCache.find(n => n.id === nfId);
  if (!nf) return;
  if (!nf.cliente_id){ alert("Essa nota não tem cliente. Os trabalhos aparecem por marca — fale comigo se precisar vincular uma nota sem cliente."); return; }
  const id = await nftEscolher(`Vincular a NF ${nf.numero || ""} a qual trabalho?`, nftItensTrabalho(nf.cliente_id, nf.id),
    { atual: nf.trabalho_id, vazio: "Nenhum trabalho dessa marca aguardando nota.", texto: "Trabalhos dessa marca com “Emite nota fiscal? Sim” e ainda sem nota." });
  if (id === null) return;
  await nftVincular(nfId, id || null);
}

async function nftVincular(nfId, trabalhoId){
  const { error } = await Auth.client.from("painel_notas_fiscais").update({ trabalho_id: trabalhoId }).eq("id", nfId);
  if (error){ alert("Não deu pra vincular agora: " + error.message); return false; }
  const nf = notasFiscaisCache.find(n => n.id === nfId);
  if (nf) nf.trabalho_id = trabalhoId;
  // Vínculo antigo (trabalho → nota) não pode "segurar" a nota no trabalho anterior
  const antigo = ugcCache.find(t => t.nota_fiscal_id === nfId && t.id !== trabalhoId);
  if (antigo) await atualizarTrabalhoUgc(antigo.id, { nota_fiscal_id: null });
  if (trabalhoId){
    const t = ugcCache.find(x => x.id === trabalhoId);
    if (t && t.emite_nf !== true) await atualizarTrabalhoUgc(trabalhoId, { emite_nf: true });
  }
  renderizarNotasFiscais();
  renderizarUgcCreator();
  return true;
}

/* ---------------------------- Janela do trabalho: pasta completa ---------------------------- */
function nftSecaoMarcaHtml(t){
  const c = trabCliente(t);
  if (!c) return `
    <div class="trab-secao"><h3>🏢 Marca</h3>
      <p class="ugc-nota-mini">Esse trabalho ainda não está ligado a um cliente cadastrado. Clique em Editar e escolha o cliente pra ver os dados da marca aqui.</p></div>`;
  const linha = (r, v) => v ? `<span class="r">${r}</span><span class="dado-sensivel">${v}</span>` : "";
  const contato = [c.contato_nome, c.contato_telefone].filter(Boolean).map(trabEsc).join(" · ");
  return `
    <div class="trab-secao"><h3>🏢 Marca</h3>
      <div class="trab-info" style="margin:0">
        ${linha("Razão social", trabEsc(c.razao_social || ""))}
        ${linha("CNPJ", trabEsc(c.cnpj || ""))}
        ${linha("Contato", contato)}
        ${linha("E-mail", trabEsc(c.contato_email || ""))}
        <span class="r">Cartão CNPJ</span><span>${c.cartao_cnpj_url
          ? `<button type="button" class="trab-botao-fino" data-nft="ver-cartao">👁 Ver cartão CNPJ</button>`
          : `<span class="ugc-nota-mini">Não anexado — <button type="button" class="trab-link" data-nft="editar-cliente">anexar no cadastro do cliente</button></span>`}</span>
      </div>
      ${!c.razao_social && !c.cnpj && !c.contato_email ? `<p class="ugc-nota-mini" style="margin-top:6px">Cadastro da marca incompleto — <button type="button" class="trab-link" data-nft="editar-cliente">completar</button>.</p>` : `<p class="ugc-nota-mini" style="margin-top:6px">Puxado do cadastro do cliente. <button type="button" class="trab-link" data-nft="editar-cliente">Editar cliente</button></p>`}
    </div>`;
}

function nftSecaoContratoHtml(t){
  return `
    <div class="trab-secao"><h3>📄 Contrato</h3>
      ${t.contrato_arquivo_url
        ? `<div class="nft-doc"><span>${trabEsc(t.contrato_arquivo_nome || "Contrato")}${t.contrato_ativo ? ` <span class="nft-selo">Ativo</span>` : ""}</span><button type="button" class="trab-botao-fino" data-trab-ver-contrato="${t.id}">👁 Ver contrato</button></div>`
        : `<p class="ugc-nota-mini">${t.contrato_ativo ? "Contrato ativo, mas sem arquivo anexado." : "Nenhum contrato anexado."} ${t.contrato_ativo ? `<button type="button" class="trab-link" data-trab-anexar-contrato>📎 Anexar contrato</button><input type="file" accept="application/pdf,image/*" class="oculto" data-ugc-contrato-input="${t.id}">` : ""}</p>`}
    </div>`;
}

function nftSecaoNotasHtml(t){
  const notas = nftNotasDoTrabalho(t);
  return `
    <div class="trab-secao"><h3>🧾 Notas fiscais</h3>
      ${/* Estados: Emitida (tem nota) · Pendente (Sim, sem nota) · Sem nota fiscal (Não) · ainda não respondido */ ""}
      ${notas.map(n => `
        <div class="nft-doc">
          <span><strong>Nota fiscal: emitida</strong> · nº ${trabEsc(n.numero || "s/ nº")} · ${n.data_emissao ? formatarDataCurta(n.data_emissao) : "—"} · <span class="dado-sensivel">${trabMoeda(n.valor)}</span></span>
          <span class="nft-vinculo-botoes">
            ${n.arquivo_url ? `<button type="button" class="trab-botao-fino" data-nft="ver-nota" data-nf="${n.id}">👁 Ver nota</button>` : `<span class="ugc-nota-mini">sem arquivo</span>`}
            <button type="button" class="trab-link" data-nft="desvincular-nota" data-nf="${n.id}">Desvincular</button>
          </span>
        </div>`).join("") || (t.emite_nf === false
          ? `<p class="ugc-nota-mini"><strong>Sem nota fiscal</strong> (marcado "Não" — muda em Editar ou <button type="button" class="trab-link" data-nft="emite-sim">marcar Sim</button>).</p>`
          : t.emite_nf === true
            ? `<p><span class="trab-tag forte">Nota fiscal: pendente</span> <span class="ugc-nota-mini">(emite nota, mas ainda não tem nenhuma vinculada)</span></p>`
            : `<p class="ugc-nota-mini"><strong>Emite nota fiscal?</strong> ainda não marcado — <button type="button" class="trab-chip" data-nft="emite-sim">Sim</button> <button type="button" class="trab-chip" data-nft="emite-nao">Não</button></p>`)}
      ${notas.length || t.emite_nf !== true ? "" : `
      <div class="nft-acoes">
        <button type="button" class="trab-botao-fino" data-nft="vincular-existente">🔗 Vincular nota que já existe</button>
        <button type="button" class="trab-botao-fino" data-nft="subir-nova">📎 Subir nova nota</button>
      </div>`}
      <div class="nft-nova oculto" id="nftNovaNota">
        <div class="ugc-form-grade" style="margin-top:8px">
          <div class="ugc-campo"><label>Número da NF</label><input type="text" id="nftNovaNumero" placeholder="Ex: 000124"></div>
          <div class="ugc-campo"><label>Data de emissão</label><input type="date" id="nftNovaData" value="${trabHojeISO()}"></div>
          <div class="ugc-campo"><label>Valor</label><input type="number" step="0.01" id="nftNovaValor" value="${t.valor != null ? Number(t.valor) : ""}"></div>
          <div class="ugc-campo"><label>Arquivo (PDF ou imagem)</label><input type="file" id="nftNovaArquivo" accept="application/pdf,image/*"></div>
        </div>
        <div class="trab-form-rodape" style="margin-top:10px">
          <button type="button" class="btn-fantasma" data-nft="nova-cancelar">Cancelar</button>
          <button type="button" class="botao-add-tarefa" data-nft="nova-salvar">Salvar nota</button>
        </div>
        <p class="ugc-nota-mini">Fica guardada em Administrativo → Notas Fiscais, já vinculada a este trabalho.</p>
      </div>
    </div>`;
}

async function nftSalvarNotaNova(t, botao){
  const data = document.getElementById("nftNovaData").value;
  if (!data){ alert("Escolha a data de emissão."); return; }
  const arquivo = document.getElementById("nftNovaArquivo").files[0] || null;
  botao.disabled = true; botao.textContent = "Salvando...";
  let enviado = null;
  if (arquivo){
    enviado = await enviarArquivoJuridico(arquivo, "notas-fiscais");
    if (!enviado){ botao.disabled = false; botao.textContent = "Salvar nota"; return; }
  }
  const valor = parseFloat(document.getElementById("nftNovaValor").value);
  const dados = {
    data_emissao: data,
    numero: document.getElementById("nftNovaNumero").value.trim() || null,
    cliente_id: t.cliente_id || null,
    valor: isNaN(valor) ? null : valor,
    arquivo_url: enviado?.url || null,
    arquivo_nome: enviado?.nome || null,
    trabalho_id: t.id
  };
  const { data: inserido, error } = await Auth.client.from("painel_notas_fiscais").insert(dados).select();
  if (error || !inserido){ botao.disabled = false; botao.textContent = "Salvar nota"; alert("Não deu pra salvar a nota agora: " + (error?.message || "")); return; }
  notasFiscaisCache = notasFiscaisCache.concat(inserido);
  if (t.emite_nf !== true) await atualizarTrabalhoUgc(t.id, { emite_nf: true });
  renderizarNotasFiscais();
  renderizarUgcCreator();
}

async function nftVincularExistente(t){
  // Uma nota por trabalho: só aparecem notas dessa marca que ainda não estão em nenhum trabalho
  const livres = notasFiscaisCache
    .filter(n => (!t.cliente_id || n.cliente_id === t.cliente_id) && !n.trabalho_id && !ugcCache.some(x => x.nota_fiscal_id === n.id))
    .sort((a, b) => (b.data_emissao || "").localeCompare(a.data_emissao || ""));
  const itens = livres.map(n => {
    return { id: n.id, html: `<span class="nft-opcao-nome">NF ${trabEsc(n.numero || "s/ nº")}</span>
      <span class="nft-opcao-info">${n.data_emissao ? formatarDataCurta(n.data_emissao) : "—"}</span>
      <span class="nft-opcao-info">${trabMoeda(n.valor)}</span>
      <span class="nft-opcao-info">sem trabalho</span>` };
  });
  const id = await nftEscolher("Qual nota vincular a este trabalho?", itens,
    { vazio: "Não há notas dessa marca sem trabalho em Administrativo → Notas Fiscais.", texto: "Notas dessa marca que ainda não estão vinculadas a nenhum trabalho." });
  if (!id) return;
  await nftVincular(id, t.id);
}

// Eventos das seções novas da janela (chamado por trabLigarEventosJanela)
function nftLigarEventosJanela(caixa, t){
  caixa.querySelectorAll("[data-nft]").forEach(b => b.addEventListener("click", async () => {
    const acao = b.dataset.nft;
    if (acao === "ver-cartao"){ const c = trabCliente(t); if (c && c.cartao_cnpj_url) abrirArquivoJuridico(c.cartao_cnpj_url); }
    if (acao === "editar-cliente" && t.cliente_id) abrirModalCliente(t.cliente_id);
    if (acao === "ver-nota"){ const n = notasFiscaisCache.find(x => x.id === b.dataset.nf); if (n && n.arquivo_url) abrirArquivoJuridico(n.arquivo_url); }
    if (acao === "desvincular-nota"){ if (confirm("Desvincular essa nota deste trabalho? Ela continua em Administrativo → Notas Fiscais.")) await nftVincular(b.dataset.nf, null); }
    if (acao === "vincular-existente") await nftVincularExistente(t);
    if (acao === "emite-sim") await atualizarTrabalhoUgc(t.id, { emite_nf: true });
    if (acao === "emite-nao") await atualizarTrabalhoUgc(t.id, { emite_nf: false });
    if (acao === "subir-nova"){ const f = document.getElementById("nftNovaNota"); f.classList.toggle("oculto"); if (!f.classList.contains("oculto")) document.getElementById("nftNovaNumero").focus(); }
    if (acao === "nova-cancelar") document.getElementById("nftNovaNota").classList.add("oculto");
    if (acao === "nova-salvar") await nftSalvarNotaNova(t, b);
  }));
}

/* ---------------------------- Cartão CNPJ no cadastro do cliente ---------------------------- */
let nftCartaoAtual = null; // { url, nome } no formulário de cliente aberto

function nftCartaoPreencher(cliente){
  nftCartaoAtual = cliente && cliente.cartao_cnpj_url ? { url: cliente.cartao_cnpj_url, nome: cliente.cartao_cnpj_nome || "Cartão CNPJ" } : null;
  nftCartaoRender();
}
function nftCartaoValor(){ return { cartao_cnpj_url: nftCartaoAtual ? nftCartaoAtual.url : null, cartao_cnpj_nome: nftCartaoAtual ? nftCartaoAtual.nome : null }; }
function nftCartaoRender(){
  const caixa = document.getElementById("clienteCartaoCnpj");
  if (!caixa) return;
  caixa.innerHTML = nftCartaoAtual
    ? `<div class="nft-vinculo"><span>📎 ${trabEsc(nftCartaoAtual.nome)}</span>
         <span class="nft-vinculo-botoes"><button type="button" class="trab-botao-fino" data-cartao="ver">👁 Ver</button><button type="button" class="trab-botao-fino" data-cartao="trocar">Trocar</button><button type="button" class="trab-link" data-cartao="tirar">Remover</button></span></div>`
    : `<button type="button" class="trab-botao-fino" data-cartao="anexar">📎 Anexar cartão CNPJ (PDF ou imagem)</button>`;
}
function nftConfigurarCartaoCliente(){
  const caixa = document.getElementById("clienteCartaoCnpj");
  const input = document.getElementById("clienteCartaoCnpjInput");
  if (!caixa || !input) return;
  caixa.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cartao]");
    if (!b) return;
    if (b.dataset.cartao === "anexar" || b.dataset.cartao === "trocar") input.click();
    if (b.dataset.cartao === "ver" && nftCartaoAtual) abrirArquivoJuridico(nftCartaoAtual.url);
    if (b.dataset.cartao === "tirar" && confirm("Remover o cartão CNPJ desse cliente? (Só vale depois de salvar o cliente.)")){ nftCartaoAtual = null; nftCartaoRender(); }
  });
  input.addEventListener("change", async (e) => {
    const arq = e.target.files[0];
    e.target.value = "";
    if (!arq) return;
    if (!/^(application\/pdf|image\/)/.test(arq.type)){ alert("Anexe o cartão CNPJ em PDF ou imagem."); return; }
    caixa.innerHTML = `<span class="ugc-nota-mini">Enviando...</span>`;
    const enviado = await enviarArquivoJuridico(arq, "cartoes-cnpj");
    if (enviado) nftCartaoAtual = { url: enviado.url, nome: enviado.nome };
    nftCartaoRender();
  });
}

/* ---------------------------- eventos (uma vez) ---------------------------- */
function configurarEventosNfTrabalhos(){
  nftInjetarEstilos();
  nftConfigurarCartaoCliente();
  const wrap = document.getElementById("nfCampoTrabalhoWrap");
  if (wrap){
    wrap.addEventListener("click", (e) => {
      const b = e.target.closest("[data-nft]");
      if (!b) return;
      if (b.dataset.nft === "form-escolher") nftFormEscolher();
      if (b.dataset.nft === "form-tirar"){ nftFormTrabalhoId = null; nftRenderVinculoForm(); }
    });
    // trocou o cliente da nota: o trabalho escolhido (de outra marca) sai
    document.getElementById("nfCampoCliente").addEventListener("change", () => {
      const t = nftFormTrabalhoId ? ugcCache.find(x => x.id === nftFormTrabalhoId) : null;
      if (t && t.cliente_id !== document.getElementById("nfCampoCliente").value){ nftFormTrabalhoId = null; nftRenderVinculoForm(); }
    });
    nftRenderVinculoForm();
  }
  const corpo = document.getElementById("nfTabelaCorpo");
  if (corpo) corpo.addEventListener("click", (e) => {
    const b = e.target.closest("[data-nft]");
    if (!b) return;
    if (b.dataset.nft === "lista-escolher") nftListaEscolher(b.dataset.nf);
    if (b.dataset.nft === "lista-desvincular" && confirm("Desvincular essa nota do trabalho? O trabalho volta a aparecer como aguardando nota.")) nftVincular(b.dataset.nf, null);
    if (b.dataset.nft === "abrir-trabalho") irParaTrabalhoUgc(b.dataset.trabalho);
  });
}

function nftInjetarEstilos(){
  if (document.getElementById("nftEstilos")) return;
  const el = document.createElement("style");
  el.id = "nftEstilos";
  el.textContent = `
  .nft-escolher{ background:var(--branco); border-radius:14px; padding:20px; width:100%; max-width:560px; max-height:86vh; overflow:auto; }
  .nft-escolher h3{ font-family:'Fraunces', serif; font-size:1.05rem; color:var(--coral); margin:0 0 6px; }
  .nft-lista{ display:flex; flex-direction:column; border:1px solid var(--borda); border-radius:12px; overflow:hidden; }
  .nft-opcao{ display:grid; grid-template-columns:minmax(0,1fr) auto auto auto; gap:12px; align-items:center; text-align:left; font-family:'Outfit',sans-serif; font-size:.85rem; padding:10px 12px; border:0; border-top:1px solid #ECE7E2; background:var(--branco); cursor:pointer; color:var(--grafite); }
  .nft-opcao:first-child{ border-top:0; }
  .nft-opcao:hover{ background:#FBF9F7; }
  .nft-opcao.marcada{ background:rgba(0,0,128,.06); }
  .nft-opcao-nome{ font-weight:600; overflow-wrap:anywhere; }
  .nft-opcao-info{ font-size:.78rem; color:var(--texto-suave); white-space:nowrap; }
  .nft-vinculo{ display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; border:1px solid var(--borda); border-radius:10px; padding:8px 12px; background:var(--creme); font-size:.86rem; }
  .nft-vinculo-botoes{ display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  .nft-vinculo-botoes .trab-botao-fino{ margin-left:0; }
  .nft-celula{ display:inline-flex; align-items:center; gap:6px; }
  .nft-lapis{ border:0; background:none; cursor:pointer; color:var(--texto-suave); font-size:.85rem; }
  .nft-doc{ display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding:8px 0; border-bottom:1px solid #F0EBE6; font-size:.86rem; }
  .nft-doc:last-of-type{ border-bottom:0; }
  .nft-doc .trab-botao-fino{ margin-left:0; }
  .nft-selo{ font-size:.66rem; font-weight:700; color:var(--verde); border:1px solid var(--verde); border-radius:999px; padding:1px 8px; margin-left:4px; }
  .nft-acoes{ display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:10px; }
  .nft-acoes .trab-botao-fino{ margin-left:0; }
  @media (max-width:640px){ .nft-opcao{ grid-template-columns:minmax(0,1fr) auto; } .nft-opcao .nft-opcao-info:nth-of-type(2), .nft-opcao .nft-opcao-info:nth-of-type(4){ display:none; } }`;
  document.head.appendChild(el);
}
