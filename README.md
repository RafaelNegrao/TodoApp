<div align="center">

# TODOCompanion

Um app de tarefas leve, feito para ficar sempre por perto enquanto você trabalha.

</div>

---

## A ideia

O **TODOCompanion** nasceu como um projeto pessoal para organizar ideias e tarefas sem peso. Em vez de um monte de menus, você tem um espaço visual onde cada passo vira um card que pode ser arrastado, conectado e acompanhado no seu ritmo — tudo salvo localmente no seu computador.

<div align="center">

<img src="docs/canva.png" alt="Canva do TODOCompanion" width="680" />

</div>

## Novidade: Agente de IA integrado

A maior atualização recente foi a chegada de um **agente de IA** que realmente trabalha junto com você dentro do app (ou solto em uma janelinha flutuante):

- **Mão na massa no seu workspace** — cria e atualiza tarefas, cards, tabelas e fluxogramas direto no canva a partir da conversa.
- **Olha sua tela e aponta onde está** — quando você pede ajuda com algo que está aberto no computador, ele enxerga a tela e destaca visualmente, direto no monitor, onde clicar ou onde está o erro.
- **Gera documentos prontos** — transforma suas notas e fluxos em PDF, Excel, Word ou PowerPoint em segundos.
- **Tradutor e Live Coach** — traduz textos na hora e acompanha reuniões em inglês dando sugestões em tempo real.

## O que mais tem por aqui

- **Espaço livre em Canva** com cards coloridos, checklists, tabelas com fórmulas e ligações entre etapas.
- **Anexos e gravação** de tela ou áudio direto nas suas tarefas.
- **Lembretes e alarmes** flutuantes para você não perder o horário de nada.
- **Tudo local**, construído com Tauri 2, Rust e JavaScript puro (sem frameworks pesados).

## Como rodar localmente

Você só precisa do [Node.js](https://nodejs.org/) e do [Rust](https://www.rust-lang.org/tools/install) instalados. Se quiser usar os recursos de IA, adicione sua chave no `.env` (baseado no `.env.example`) ou direto nas configurações do app.

```bash
npm install
npm run dev
```

Para gerar o executável:

```bash
npm run build
```

---

*Projeto pessoal em evolução constante.*
