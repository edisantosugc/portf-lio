// supabase/functions/send-roteiro-email/index.ts
//
// Manda um e-mail pra Edi quando uma marca aprova ou pede ajuste num roteiro,
// pelo link público (roteiro.html). Chamada só pelo gatilho do banco
// (trigger_notificar_resposta_roteiro, em cima de painel_roteiros_respostas),
// autenticada pelo mesmo x-sched-key que o send-push e o send-briefing-email já usam
// — nunca é chamada direto do navegador da marca.

const SCHED_SECRET = Deno.env.get("SCHED_SECRET") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const EMAIL_DESTINO = Deno.env.get("BRIEFING_EMAIL_DESTINO") ?? "edilainesantosugc@gmail.com";

function escapeHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

Deno.serve(async (req: Request) => {
  const respostaJson = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

  const chaveRecebida = req.headers.get("x-sched-key") ?? "";
  if (!SCHED_SECRET || chaveRecebida !== SCHED_SECRET) {
    return respostaJson({ error: "Não autorizado." }, 401);
  }

  let corpoRequisicao: { marca?: string; tipo?: string; qtd_observacoes?: number; mensagem?: string | null; versao?: number | null } = {};
  try {
    corpoRequisicao = await req.json();
  } catch (_erro) {
    corpoRequisicao = {};
  }

  const { marca, tipo } = corpoRequisicao;
  const aprovado = tipo === "aprovado";
  // Quantos comentários a marca deixou nos blocos do roteiro (e o texto do ajuste, se escreveu)
  const qtd = Math.max(0, Number(corpoRequisicao.qtd_observacoes) || 0);
  const textoQtd = qtd ? ` em ${qtd} ${qtd === 1 ? "bloco" : "blocos"}` : ""; // "Pediu ajustes em 3 blocos"
  const versao = Number(corpoRequisicao.versao) || 0;
  const marcaSegura = escapeHtml(marca ?? "Uma marca");
  const assunto = aprovado
    ? `✅ ${marca ?? "Marca"} aprovou o roteiro`
    : `✏️ ${marca ?? "Marca"} pediu ajustes${textoQtd}`;
  const mensagem = aprovado
    ? "A marca visualizou o roteiro e aprovou — pode seguir pra gravação. O link de gravação já está pronto no painel."
    : `Pediu ajustes${textoQtd}. Confira o roteiro no painel.`;
  const pedido = (corpoRequisicao.mensagem ?? "").trim();

  const html = `
    <!DOCTYPE html>
    <html><head><meta charset="utf-8"></head><body>
    <div style="font-family:Arial,sans-serif;color:#111;max-width:600px;">
      <h2 style="color:#000080;margin-bottom:4px;">${aprovado ? "Roteiro aprovado 💙" : "Ajuste solicitado no roteiro"}</h2>
      <p><strong>Marca:</strong> ${marcaSegura}${versao > 1 ? ` · versão ${versao}` : ""}</p>
      <p>${escapeHtml(mensagem)}</p>
      ${pedido ? `<p style="background:#f3eee9;border-left:4px solid #000080;padding:10px 12px;white-space:pre-wrap;"><strong>Observação geral:</strong><br>${escapeHtml(pedido)}</p>` : ""}
      <p style="margin-top:24px;"><a href="https://edilainesantos.com/painel.html">Abrir o painel</a></p>
    </div>
    </body></html>
  `;

  try {
    const respostaResend = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Roteiros <onboarding@resend.dev>",
        to: [EMAIL_DESTINO],
        subject: assunto,
        html,
      }),
    });

    if (!respostaResend.ok) {
      const detalhe = await respostaResend.text();
      console.error("Erro do Resend:", respostaResend.status, detalhe);
      return respostaJson({ error: "Falha ao enviar e-mail" }, 502);
    }

    return respostaJson({ ok: true });
  } catch (erro) {
    console.error("Erro enviando e-mail de resposta de roteiro:", erro);
    return respostaJson({ error: "Falha ao enviar e-mail" }, 500);
  }
});
