# Apps Gaya Engenharia

Código-fonte dos apps web (com logo Gaya Engenharia + rodapé de copyright).
Somente código: dados de produção, backups, chaves e artefatos de deploy ficam fora do repositório (ver `.gitignore` na raiz).

| Pasta | App | Onde roda | Comando de deploy |
|---|---|---|---|
| `cimento-gaucho/` | Cimento Gaúcho: produção, ensacadeira, entradas, laboratório | Firebase Hosting, projeto `estoque-cimento-gaucho` | `cd apps/cimento-gaucho && firebase deploy --only hosting` |
| `rastreabilidade-2026/` | Rastreabilidade 2026 (boletins) | Firebase Hosting, projeto `rastreabilidade-2026` | `cd apps/rastreabilidade-2026 && firebase deploy --only hosting` |
| `vibracao/` | Análise de vibração (moinhos) | Firebase Hosting, projeto `analise-de-vibracao-fe8fc` | `cd apps/vibracao && firebase deploy --only hosting` |
| `historico-cimento-gaucho/` | Telas do dashboard SCADA (cópia de `Historico_Cimento_Gaucho/public`) | Servidor SCADA (Node.js, 10.0.0.222) | Telas oficiais estão em `public/` na raiz: deploy pelo fluxo do `DEPLOY.md` (`deploy.sh` no servidor). Avulso: `scp public/*.html <usuario>@10.0.0.222:<pasta-do-dashboard>/public/` |
| `manutencao-pro-v3/` | Sistema de Manutenção (Manutenção PRO V3), arquivo HTML único | Local (abre direto no navegador) | Sem deploy: copiar o `.html` |

## Observações

- O SCADA "oficial" (server.js, receitas.js, misturador.js, clp/) fica na raiz do repositório, com as telas em `public/`. Veja `DEPLOY.md`.
- `rastreabilidade-2026` precisa do arquivo `public/boletim-template.pdf` no deploy. Ele **não** é versionado (PDFs são ignorados) e continua no OneDrive.
- Firmware do sensor de vibração (ESP32) não está aqui; `segredos.h` nunca deve ser versionado.
