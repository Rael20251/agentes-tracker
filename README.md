# agentes-tracker

Mod para o Claude Code que rastreia o orquestrador e todos os agentes e subagentes da sessão: a função de cada um (implementador, revisor, crítico, portão, Explore, Plan…), os tokens de contexto, os tokens gerados, a duração e o custo estimado. Tudo aparece num painel ao lado do chat, com gráficos.

## Instalar

No prompt de uma sessão do Claude Code no terminal:

```
/plugin install agentes-tracker --marketplace Rael20251/agentes-tracker
```

Responda `y` para adicionar o marketplace e escolha o escopo com Enter. O mod fica ativo na hora e passa a carregar em todos os projetos.

Pelo shell:

```bash
claude plugin install agentes-tracker --marketplace Rael20251/agentes-tracker
```

No app desktop, onde `/plugin` não funciona: clique no **+** ao lado da caixa de mensagem → **Plugins** → **Add marketplace** com `Rael20251/agentes-tracker` → **Add plugin**.

## O que mostra

- **Orquestrador:** a janela de contexto, o pico e um gráfico com a "zona de genialidade" (300k por padrão).
- **Números:** agentes, rodando, Σ janelas, Σ gerados, passaram de 250k e custo estimado.
- **Árvore:** a delegação, agrupada por workflow, com uma etiqueta colorida por função.
- **Gráficos:** tokens por agente, tokens por função e a evolução recente de cada agente.
- **Funções:** uma tabela por função com quantidade, soma, média, tokens gerados e custo.

## Comandos

- `/agentes`: abre o painel.
- `/agentes arvore`, `/agentes graficos` ou `/agentes papeis`: troca de aba.
- `/agentes alerta 250k`: muda o limite de "passaram de".
- `/agentes zona 300k`: muda o limite da zona de genialidade.
- `/agentes limpar`: zera o histórico da sessão.

Os custos são estimativas locais, não a fatura.
