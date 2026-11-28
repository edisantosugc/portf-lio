"""
Gera a cópia "só ASCII" de uma Edge Function pra colar no painel do Supabase.

Por quê: colar código com acento/emoji pela área de transferência do Windows já
estragou os e-mails (chegavam "condiÃ§Ãµes" e "âœï¸" no Gmail). Nesta cópia,
todo caractere fora do ASCII vira \\uXXXX — que o JavaScript/TypeScript lê
exatamente igual dentro de strings, templates e regex — então não tem mais o que
a colagem estragar.

Uso:  python supabase/gerar_copia_ascii.py supabase/functions/<nome>/index.ts [saida.ts]
(sem saída: grava ao lado como index.ascii.ts — esse arquivo não vai pro git)
"""
import io
import sys


def para_ascii(texto: str) -> str:
    partes = []
    for ch in texto:
        if ord(ch) < 128:
            partes.append(ch)
            continue
        # UTF-16, igual o JS: emojis viram par 💙
        dados = ch.encode("utf-16-be")
        for i in range(0, len(dados), 2):
            partes.append("\\u%04X" % int.from_bytes(dados[i:i + 2], "big"))
    return "".join(partes)


if __name__ == "__main__":
    origem = sys.argv[1]
    destino = sys.argv[2] if len(sys.argv) > 2 else origem.replace("index.ts", "index.ascii.ts")
    texto = io.open(origem, encoding="utf-8").read()
    io.open(destino, "w", encoding="ascii", newline="\n").write(para_ascii(texto))
    print(destino)
