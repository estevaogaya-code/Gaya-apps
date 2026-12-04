# Gaya-apps — regras para sessões do Claude Code

## Estrutura
- **Raiz** (`server.js`, `receitas.js`, `misturador.js`, `public/`, `clp/`): dashboard SCADA /
  Histórico Cimento Gaúcho, no servidor `serverhipersul` (10.0.0.222).
- **`apps/`**: demais apps (Firebase e HTML local). Ver `apps/README.md` (onde roda e deploy).
  - `cimento-gaucho/` (Firebase `estoque-cimento-gaucho`), `rastreabilidade-2026/`,
    `vibracao/`, `manutencao-pro-v3/` (HTML único, sem deploy).
- **Padrão visual obrigatório** em todo app: rodapé "© 2026 Gaya Engenharia — Todos os direitos
  reservados. Desenvolvido por Gaya Engenharia."; apps "Cimento Gaúcho" também com logo da
  Cimento Gaúcho + Gaya no cabeçalho; PDFs com logos na 1ª página e copyright em todas.
- **Deploy Firebase** é feito pelo usuário no PC (`firebase deploy --only hosting` na pasta do app);
  a sessão na nuvem não tem login no Firebase.
- `rastreabilidade-2026/public/boletim-template.pdf` não é versionado (fica no OneDrive).

## Regras

- **Fonte única:** a branch `main` é o que roda no servidor (`serverhipersul`, pasta
  `~/Historico_Cimento_Gaucho`, PM2 `principal`). Toda sessão parte da `main` atual.
  Ao terminar, a mudança volta para a `main` (pull request ou fast-forward combinado com o
  usuário). Nunca partir de cópias antigas de `server.js` enviadas em sessões anteriores.
- **Arquivo enviado pelo usuário vindo do servidor:** antes de alterar, compare com a `main`
  (`diff`). Diferenças são alterações feitas no servidor: incorpore-as, não as sobrescreva.
- **Deploy (modo atual: cópia manual):** o usuário copia para o servidor os arquivos que a
  sessão envia. Toda entrega: (1) é gerada a partir da `main` atual, já com o commit na `main`;
  (2) lista o `sha256sum` de cada arquivo enviado e onde ele vai (`public/` para os `.html`);
  (3) inclui o comando de conferência `sha256sum <arquivos>` e `pm2 restart principal`.
  O `./deploy.sh` (ver `DEPLOY.md`) é a alternativa automática, opcional.
- **Dados de produção** (ver `.gitignore`) nunca entram no repositório.
- **Alterações no `server.js`:** mínimas e cirúrgicas; o processo `pa` não é deste repositório
  e não deve ser tocado. Acesso ao CLP só pela fila de `receitas.js` (sem concorrência no socket).
- **Validação:** `node --check server.js receitas.js` e `node --test test/*.test.js` (precisa de
  `express` instalado).
