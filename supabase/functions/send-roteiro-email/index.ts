// supabase/functions/send-roteiro-email/index.ts
//
// Manda um e-mail pra Edi quando uma marca aprova ou pede ajuste num roteiro,
// pelo link público (roteiro.html). Chamada só pelo gatilho do banco
// (notificar_resposta_roteiro, em cima de painel_roteiros_respostas),
// autenticada pelo mesmo x-sched-key que o send-push e o send-briefing-email já usam
// — nunca é chamada direto do navegador da marca.
//
// ACENTOS: publique SEMPRE a cópia "só ASCII" gerada pelo script
// supabase/gerar_copia_ascii.py (acentos e emojis viram \uXXXX). Assim, mesmo se
// a área de transferência estragar a colagem, o e-mail chega certo no Gmail.
//
// Corpo esperado: { marca, tipo: "aprovado"|"ajustes", qtd_observacoes, mensagem,
//                   versao, titulo, resumo?, teste? }  (teste = true põe "[TESTE]" no assunto)

const SCHED_SECRET = Deno.env.get("SCHED_SECRET") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const EMAIL_DESTINO = Deno.env.get("BRIEFING_EMAIL_DESTINO") ?? "edilainesantosugc@gmail.com";

function escapeHtml(texto: string): string {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type DadosRoteiro = {
  marca?: string; tipo?: string; qtd_observacoes?: number; mensagem?: string | null;
  versao?: number | null; titulo?: string | null; teste?: boolean; resumo?: string | null;
};

// Monta assunto + HTML do aviso (aprovou / pediu ajustes).
function montarEmailRoteiro(d: DadosRoteiro): { assunto: string; html: string } {
  const aprovado = d.tipo === "aprovado";
  const marca = (d.marca ?? "").trim() || "Uma marca";
  const titulo = (d.titulo ?? "").trim();
  const qtd = Math.max(0, Number(d.qtd_observacoes) || 0);
  const versao = Number(d.versao) || 0;
  const obs = (d.mensagem ?? "").trim();
  const resumo = (d.resumo ?? "").trim(); // "Gancho: escolheu o 1 · Bloco 2: ... · Aprovou: não"
  const prefixo = d.teste ? "[TESTE] " : "";

  const assunto = prefixo + (aprovado
    ? `✅ ${marca} aprovou o roteiro`
    : `✏️ ${marca} pediu ajustes no roteiro`);

  const roteiroHtml = titulo ? ` <strong>${escapeHtml(titulo)}</strong>` : "";
  const frase = aprovado
    ? `A marca <strong>${escapeHtml(marca)}</strong> aprovou o roteiro${roteiroHtml}. Pode seguir pra gravação: o link de gravação já está pronto no painel.`
    : `A marca <strong>${escapeHtml(marca)}</strong> pediu ajustes${qtd ? ` em ${qtd} ${qtd === 1 ? "bloco" : "blocos"}` : ""} do roteiro${roteiroHtml}.`;

  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#eef0f8;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef0f8;">
    <tr><td align="center" style="padding:28px 12px 48px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #dcdcea;border-radius:14px;">
        <tr><td style="padding:24px 24px 8px;font-family:Arial,Helvetica,sans-serif;color:#1a1a2e;">
          <div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#6b6b7b;margin-bottom:10px;">Roteiro${versao > 1 ? ` · versão ${versao}` : ""}</div>
          <h2 style="margin:0 0 14px;font-size:20px;color:#000080;">${aprovado ? "Roteiro aprovado 💙" : "Ajustes pedidos no roteiro ✏️"}</h2>
          <p style="margin:0 0 14px;font-size:15px;line-height:1.55;">${frase}</p>
          ${resumo ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;color:#3a3a4a;"><strong>Resumo:</strong> ${escapeHtml(resumo)}</p>` : ""}
          ${obs ? `<div style="background:#f3eee9;border-left:4px solid #000080;border-radius:6px;padding:12px 14px;margin:0 0 14px;font-size:14px;line-height:1.5;"><strong>Observação geral:</strong><br>${escapeHtml(obs).replace(/\n/g, "<br>")}</div>` : ""}
        </td></tr>
        <tr><td align="center" style="padding:8px 24px 26px;">
          <a href="https://edilainesantos.com/painel.html" style="display:inline-block;background:#000080;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 26px;border-radius:8px;font-family:Arial,Helvetica,sans-serif;">Abrir no painel</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  return { assunto, html };
}

Deno.serve(async (req: Request) => {
  const respostaJson = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

  const chaveRecebida = req.headers.get("x-sched-key") ?? "";
  if (!SCHED_SECRET || chaveRecebida !== SCHED_SECRET) {
    return respostaJson({ error: "Não autorizado." }, 401);
  }

  let dados: DadosRoteiro = {};
  try {
    dados = await req.json();
  } catch (_erro) {
    dados = {};
  }

  const { assunto, html } = montarEmailRoteiro(dados);

  try {
    const respostaResend = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json; charset=utf-8",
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
