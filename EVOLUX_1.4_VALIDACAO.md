# EVOLUX 1.4 — Entrega parcial para testes

Este pacote contém a extensão da consulta de preços ao PDV e a ação rápida de segunda via. A versão 1.4 completa está pendente.

## Instalação em ambiente de testes

1. Faça uma cópia do projeto e pare o servidor local.
2. Extraia o pacote na raiz da cópia do projeto e substitua os arquivos de código correspondentes.
3. Use o `.env.local` da sua instância Supabase de testes. Execute `npm ci` e `npm run dev`.
4. Execute o checklist abaixo e rode `npm run build` na cópia.

As duas alterações não exigem SQL novo. O arquivo `sql/01_cadastro_despesas.sql` incluído no pacote pertence à base original. Não execute nem salve esse SQL como etapa desta atualização.

## Alterações

- A consulta de preços abre no Caixa Livre e na venda em andamento pelo F4 ou pelo botão. A pesquisa usa descrição, código interno e código de barras, com preço e estoque provenientes do cadastro. A janela não altera o carrinho e devolve o foco ao fechar.
- O Caixa Livre oferece a reimpressão do último recibo concluído do turno aberto. O servidor verifica a sessão do funcionário e restringe a busca à empresa e ao turno desse funcionário. A impressão usa o fluxo existente de segunda via e realiza apenas consultas.

## Checklist funcional no Supabase de testes

- [ ] Iniciar uma venda com itens e cliente. Abrir a consulta via F4 e pelo botão, consultar os três tipos de identificador e confirmar que o carrinho permanece intacto.
- [ ] Fechar pelo X e pelo Esc. Confirmar retorno do foco ao campo de busca e leitura de código de barras na venda.
- [ ] Conferir a consulta no Caixa Livre e confirmar que F4 não interfere nos modais de pagamento, troca e autorização.
- [ ] Criar duas vendas no mesmo turno e reimprimir a última. Conferir a indicação de segunda via, itens, pagamento e número do recibo.
- [ ] Repetir a reimpressão. Comparar os totais e os registros de vendas, estoque e pagamentos antes e depois.
- [ ] Testar empresa, funcionário e turno diferentes, turno sem vendas, última venda cancelada, sessão expirada e bloqueio de pop-up.

## Validações executadas

- `npm ci`, `next typegen` e `tsc --noEmit` concluídos.
- `npm run build` concluído em Next.js 16.4.6 com URL local e chave pública fictícia. O relatório de vendas registrou aviso de configuração ausente durante a geração estática, pois o build foi executado sem uma chave de serviço.
- O servidor do build retornou HTTP 200 em `/pdv` e HTTP 401 na tentativa de solicitar a segunda via sem sessão.
- Os testes com vendas, estoque, pagamentos, leitor e pop-up permanecem pendentes em uma instância de testes. Nenhuma credencial de produção foi usada.

## Levantamento técnico

| Área | Situação | Evidência e pendência |
| --- | --- | --- |
| Consulta de preços | Implementada | Existe nos dois contextos do PDV. Falta executar o checklist operacional. |
| Segunda via | Implementada | Busca de leitura do último recibo do turno. Falta executar o checklist operacional. |
| Quantidade, permissões e auditoria do PDV | Crítico | F6 e duplo clique já existem. A redução ainda usa a operação genérica de exclusão no PIN e carece de autorização remota específica. |
| Desconto e venda abaixo do custo | Crítico | A tela já recebe desconto. Faltam limite por vendedor, regra no backend, autorização específica e validação do custo histórico. |
| Recuperação de vendas | Crítico | Reserva e chave existem no cliente. A restauração depende de confirmar no banco o estado da mesma operação após interrupção. |
| Lotes, validade e inventário | Pendente | Estoque consolidado existe. Faltam lotes, FEFO, integração com compras, bloqueio por validade e ajustes de inventário auditados. |
| Cancelamentos | Incompleto | Existem consulta e cancelamento de venda concluída. Falta histórico administrativo de remoções e cancelamentos em andamento com os dados da operação. |
| Logomarca | Incompleto | O PDV já tenta exibir URL cadastrada e tem fallback para o nome. Faltam gestão de arquivos da empresa, validação e aplicação a recibos e relatórios. |
| Padronização e máscaras | Incompleto | Há estilos locais e componente numérico compartilhado. Falta revisão transversal dos módulos e do armazenamento dos valores. |
| Isolamento multiempresa e integridade financeira | Crítico | O código usa filtros de empresa e validações do funcionário. O esquema, as RLS, os gatilhos e as RPCs não estão na cópia fornecida. |
| Gestão de caixa | Incompleto | Há rotinas de turno e de supervisão. Os fluxos e bloqueios do banco requerem validação integrada. |
| Conciliação de cartões e contas a pagar e receber | Incompleto | Há taxas, pagamentos, financeiro, boletos e livro de caixa. Conferir conciliação por recebimento, diferenças e baixas em testes. |
| Compras e reposição | Incompleto | A base inclui notas de entrada, XML e fornecedores. Falta revisar regras e integração com a reposição e os lotes. |
| Emissão fiscal | Pendente | A importação de XML de entrada está presente. A emissão fiscal precisa de levantamento próprio. |
| Backup e restauração | Incompleto | Existe rota de backup. Falta teste de restauração em ambiente isolado. |
| Desempenho | Sugestão de melhoria | Medir consultas, paginação, volumes e tempos reais em ambiente de teste. |
| Sessão no aplicativo instalado | Incompleto | A PWA registra um service worker e usa sessão do funcionário. Falta teste instalado com expiração, perda de rede e troca de usuário. |
| Notificações com o aplicativo fechado | Pendente | O fluxo inspecionado dispara notificações a partir do painel. Entrega com o aplicativo fechado requer verificação própria. |
| Comercialização, painel do proprietário e assinaturas | Pendente | A cópia analisada não apresentou fluxos específicos para painel do proprietário, planos ou mensalidades. |

Para finalizar os itens de banco com preservação do comportamento existente, é necessário um export apenas da estrutura do Supabase, incluindo as definições das funções de venda, estoque, caixa e autorizações, as políticas, os gatilhos e os grants. A validação operacional requer uma instância separada com dados de teste.
