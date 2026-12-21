"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchGuia } from "@/lib/sessao-guia-client";
import type { DadosEstoque, ProdutoEstoque } from "./EstoqueGestao";

type DadosCaderno = DadosEstoque & { erroHistorico?: string };
type ProdutoCompra = { produto: ProdutoEstoque; vendidos: number; quantidade: string };
type Aba = "conferencia" | "compras";
type FiltroResumo = "vendidos" | "sem-estoque" | "baixo";

const moeda = (valor: number) => Number(valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function CadernoEstoque({
  token,
  fechar,
  ajustarEstoque,
}: {
  token: () => Promise<string>;
  fechar: () => void;
  ajustarEstoque: (produtoId: string, quantidade: number) => Promise<void>;
}) {
  const [dados, setDados] = useState<DadosCaderno | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [aba, setAba] = useState<Aba>("conferencia");
  const [filtroResumo, setFiltroResumo] = useState<FiltroResumo>("vendidos");
  const [dias, setDias] = useState("30");
  const [recarga, setRecarga] = useState(0);
  const [busca, setBusca] = useState("");
  const [contagem, setContagem] = useState<Record<string, string>>({});
  const [compras, setCompras] = useState<Record<string, ProdutoCompra>>({});
  const [salvando, setSalvando] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      setCarregando(true);
      setErro("");
      setMensagem("");
      setDados(null);
      try {
        const accessToken = await token();
        const resposta = await fetchGuia(`/api/estoque?historico=1&dias=${dias}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        });
        const resultado = (await resposta.json()) as DadosCaderno & { error?: string };
        if (!resposta.ok || resultado.erroHistorico) {
          throw new Error(resultado.error || resultado.erroHistorico || "Não foi possível consultar as vendas.");
        }
        if (!ativo) return;
        setDados(resultado);
        setContagem((anterior) => {
          const proxima = { ...anterior };
          for (const produto of resultado.produtos) {
            if (proxima[produto.id] === undefined) proxima[produto.id] = String(produto.estoque_atual ?? 0);
          }
          return proxima;
        });
      } catch (falha) {
        if (ativo) setErro(falha instanceof Error ? falha.message : "Falha ao consultar o Caderno.");
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => { ativo = false; };
  }, [dias, recarga, token]);

  useEffect(() => {
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === "Escape" && !salvando) fechar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [fechar, salvando]);

  const produtos = useMemo(() => {
    if (!dados) return [];
    const termo = busca.trim().toLocaleLowerCase("pt-BR");
    return dados.produtos
      .filter((produto) => Number(dados.vendidos[produto.id] || 0) > 0)
      .filter((produto) => filtroResumo === "vendidos" || (filtroResumo === "sem-estoque" ? Number(produto.estoque_atual) <= 0 : Number(produto.estoque_atual) > 0 && Number(produto.estoque_atual) <= 2))
      .filter((produto) => !termo || [produto.descricao, produto.codigo, produto.codigo_barras || ""].join(" ").toLocaleLowerCase("pt-BR").includes(termo))
      .sort((a, b) => Number(a.estoque_atual) - Number(b.estoque_atual) || Number(dados.vendidos[b.id] || 0) - Number(dados.vendidos[a.id] || 0) || a.descricao.localeCompare(b.descricao));
  }, [dados, busca, filtroResumo]);

  const vendidos = dados?.produtos.filter((produto) => Number(dados.vendidos[produto.id] || 0) > 0) || [];
  const semEstoque = vendidos.filter((produto) => Number(produto.estoque_atual) <= 0).length;
  const estoqueBaixo = vendidos.filter((produto) => Number(produto.estoque_atual) > 0 && Number(produto.estoque_atual) <= 2).length;
  const listaCompras = Object.values(compras).sort((a, b) => a.produto.descricao.localeCompare(b.produto.descricao));

  async function salvarSaldo(produto: ProdutoEstoque) {
    const bruto = (contagem[produto.id] ?? String(produto.estoque_atual)).trim();
    const valor = Number(bruto.replace(",", "."));
    if (!bruto || !Number.isFinite(valor) || valor < 0 || Math.round(valor * 1000) !== valor * 1000) {
      setErro("Informe uma contagem válida, sem valor negativo e com até três casas decimais.");
      return;
    }
    if (Math.abs(valor - Number(produto.estoque_atual)) < 0.000001) {
      setMensagem("A contagem confere com o saldo atual.");
      setErro("");
      return;
    }
    setSalvando(produto.id);
    setErro("");
    setMensagem("");
    try {
      await ajustarEstoque(produto.id, valor);
      setDados((anterior) => anterior ? {
        ...anterior,
        produtos: anterior.produtos.map((item) => item.id === produto.id ? { ...item, estoque_atual: valor } : item),
      } : anterior);
      setCompras((anterior) => anterior[produto.id] ? {
        ...anterior,
        [produto.id]: { ...anterior[produto.id], produto: { ...anterior[produto.id].produto, estoque_atual: valor } },
      } : anterior);
      setMensagem(`Saldo de ${produto.descricao} ajustado com histórico.`);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível ajustar o saldo.");
    } finally {
      setSalvando(null);
    }
  }

  function adicionarCompra(produto: ProdutoEstoque) {
    setCompras((anterior) => ({
      ...anterior,
      [produto.id]: anterior[produto.id] || { produto, vendidos: Number(dados?.vendidos[produto.id] || 0), quantidade: "" },
    }));
    setMensagem(`${produto.descricao} foi para a lista de compras para revisar.`);
  }

  function exportarLista() {
    const linhas = [
      ["Código", "Produto", "Estoque registrado", `Vendido em ${dias} dias`, "Quantidade para avaliar"],
      ...listaCompras.map(({ produto, vendidos: qtdVendida, quantidade }) => [produto.codigo, produto.descricao, produto.estoque_atual, qtdVendida, quantidade]),
    ];
    const csv = linhas.map((linha) => linha.map((valor) => `"${String(valor).replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "caderno-lista-para-revisar-compras.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return <div className="ev-product-overlay ev-caderno-overlay" onMouseDown={(evento) => { if (evento.target === evento.currentTarget && !salvando) fechar(); }}>
    <section className="ev-product-window ev-caderno" role="dialog" aria-modal="true" aria-labelledby="ev-caderno-titulo">
      <header className="ev-product-heading ev-caderno-header">
        <div><h2 id="ev-caderno-titulo">Caderno</h2><p>Confira os saldos dos produtos vendidos e separe itens para avaliar uma compra.</p></div>
        <button type="button" className="ev-product-close" aria-label="Fechar Caderno" title="Fechar (Esc)" disabled={!!salvando} onClick={fechar}>×</button>
      </header>

      <div className="ev-caderno-body">
        <div className="ev-caderno-resumo" aria-label="Filtros do Caderno">
          <button type="button" className={`ev-caderno-card ev-caderno-card-vendidos ${aba === "conferencia" && filtroResumo === "vendidos" ? "selecionado" : ""}`} aria-pressed={aba === "conferencia" && filtroResumo === "vendidos"} onClick={() => { setAba("conferencia"); setFiltroResumo("vendidos"); }}><small>Produtos vendidos</small><strong>{carregando ? "—" : vendidos.length}</strong><span>no período selecionado</span></button>
          <button type="button" className={`ev-caderno-card ev-caderno-card-zero ${aba === "conferencia" && filtroResumo === "sem-estoque" ? "selecionado" : ""}`} aria-pressed={aba === "conferencia" && filtroResumo === "sem-estoque"} onClick={() => { setAba("conferencia"); setFiltroResumo("sem-estoque"); }}><small>Sem estoque</small><strong>{carregando ? "—" : semEstoque}</strong><span>entre os produtos vendidos</span></button>
          <button type="button" className={`ev-caderno-card ev-caderno-card-baixo ${aba === "conferencia" && filtroResumo === "baixo" ? "selecionado" : ""}`} aria-pressed={aba === "conferencia" && filtroResumo === "baixo"} onClick={() => { setAba("conferencia"); setFiltroResumo("baixo"); }}><small>Estoque baixo</small><strong>{carregando ? "—" : estoqueBaixo}</strong><span>de 1 a 2 unidades</span></button>
          <button type="button" className={`ev-caderno-card ev-caderno-card-compras ${aba === "compras" ? "selecionado" : ""}`} aria-pressed={aba === "compras"} onClick={() => setAba("compras")}><small>Para revisar compra</small><strong>{listaCompras.length}</strong><span>ver lista selecionada</span></button>
        </div>

        <nav className="ev-caderno-abas" aria-label="Seções do Caderno">
          <button type="button" aria-pressed={aba === "conferencia"} onClick={() => setAba("conferencia")}>Conferência de estoque</button>
          <button type="button" aria-pressed={aba === "compras"} onClick={() => setAba("compras")}>Revisar compras <span>{listaCompras.length}</span></button>
        </nav>

        {mensagem && <p className="ev-caderno-sucesso" role="status">{mensagem}</p>}
        {erro && <p className="ev-caderno-erro" role="alert">{erro}</p>}

        {aba === "conferencia" ? <>
          <div className="ev-caderno-filtros">
            <label>Período das vendas
              <select value={dias} onChange={(evento) => setDias(evento.target.value)} disabled={!!salvando}>
                <option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="180">Últimos 180 dias</option>
              </select>
            </label>
            <label className="ev-caderno-busca">Pesquisar produto
              <input value={busca} onChange={(evento) => setBusca(evento.target.value)} placeholder="Nome, código ou EAN" />
            </label>
            <button type="button" className="ev-caderno-secundario" disabled={carregando || !!salvando} onClick={() => setRecarga((atual) => atual + 1)}>Atualizar lista</button>
          </div>
          <p className="ev-caderno-ajuda">A lista mostra somente produtos com venda concluída no período. Produtos sem saldo ou com até 2 unidades ficam destacados para facilitar a revisão.</p>
          <div className="ev-caderno-tabela-wrap">
            <table className="ev-caderno-tabela">
              <colgroup><col className="ev-caderno-col-produto"/><col className="ev-caderno-col-estoque"/><col className="ev-caderno-col-vendido"/><col className="ev-caderno-col-contagem"/><col className="ev-caderno-col-acoes"/></colgroup>
              <thead><tr><th>Produto</th><th className="ev-caderno-coluna-numero">Estoque no sistema</th><th className="ev-caderno-coluna-numero">Vendido</th><th className="ev-caderno-coluna-numero">Contagem física</th><th className="ev-caderno-coluna-acoes">Ações</th></tr></thead>
              <tbody>
                {carregando ? <tr><td colSpan={5} className="ev-caderno-vazio">Consultando produtos vendidos…</td></tr>
                  : erro && !dados ? <tr><td colSpan={5} className="ev-caderno-vazio">Não foi possível carregar a lista.</td></tr>
                    : produtos.map((produto) => {
                      const saldo = Number(produto.estoque_atual);
                      const qtdVendida = Number(dados?.vendidos[produto.id] || 0);
                      const conferido = Number((contagem[produto.id] ?? String(produto.estoque_atual)).replace(",", "."));
                      const alterado = Number.isFinite(conferido) && Math.abs(conferido - saldo) >= 0.000001;
                      return <tr key={produto.id} className={saldo <= 0 ? "ev-caderno-linha-zero" : saldo <= 2 ? "ev-caderno-linha-baixo" : undefined}>
                        <td><strong>{produto.descricao}</strong><small>Cód. {produto.codigo}{produto.codigo_barras ? ` · EAN ${produto.codigo_barras}` : ""}</small>{saldo <= 0 ? <em className="ev-caderno-selo-zero">Sem estoque</em> : saldo <= 2 ? <em className="ev-caderno-selo-baixo">Estoque baixo</em> : null}</td>
                        <td className="ev-caderno-numero ev-caderno-coluna-numero">{saldo.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}</td>
                        <td className="ev-caderno-numero ev-caderno-coluna-numero">{qtdVendida.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}</td>
                        <td className="ev-caderno-coluna-numero"><input aria-label={`Contagem física de ${produto.descricao}`} type="number" min="0" step="0.001" value={contagem[produto.id] ?? String(produto.estoque_atual)} disabled={!!salvando} onChange={(evento) => setContagem((atual) => ({ ...atual, [produto.id]: evento.target.value }))} /></td>
                        <td><div className="ev-caderno-acoes"><button type="button" className="ev-caderno-confirmar" disabled={!alterado || !!salvando} onClick={() => void salvarSaldo(produto)}>{salvando === produto.id ? "Salvando…" : "Salvar saldo"}</button><button type="button" className="ev-caderno-comprar" disabled={!!compras[produto.id]} onClick={() => adicionarCompra(produto)}>{compras[produto.id] ? "Na lista" : "Revisar compra"}</button></div></td>
                      </tr>;
                    })}
                {!carregando && !erro && dados && produtos.length === 0 && <tr><td colSpan={5} className="ev-caderno-vazio">Nenhum produto vendido neste período. Aumente o período ou aguarde novas vendas.</td></tr>}
              </tbody>
            </table>
          </div>
        </> : <>
          <div className="ev-caderno-compras-cabecalho"><div><h3>Itens separados para avaliar</h3><p>Revise a lista e preencha a quantidade antes de imprimir ou exportar. Esta ação não cria pedido nem altera o estoque.</p></div><div className="ev-caderno-botoes"><button type="button" className="ev-caderno-secundario" disabled={!listaCompras.length} onClick={() => window.print()}>Imprimir</button><button type="button" className="ev-caderno-confirmar" disabled={!listaCompras.length} onClick={exportarLista}>Exportar CSV</button></div></div>
          <div className="ev-caderno-tabela-wrap">
            <table className="ev-caderno-tabela ev-caderno-tabela-compras">
              <colgroup><col className="ev-caderno-col-produto"/><col className="ev-caderno-col-estoque"/><col className="ev-caderno-col-vendido"/><col className="ev-caderno-col-contagem"/><col className="ev-caderno-col-acoes"/></colgroup>
              <thead><tr><th>Produto</th><th className="ev-caderno-coluna-numero">Estoque atual</th><th className="ev-caderno-coluna-numero">Vendido no período</th><th className="ev-caderno-coluna-numero">Quantidade a avaliar</th><th className="ev-caderno-coluna-acoes">Ação</th></tr></thead>
              <tbody>
                {listaCompras.map(({ produto, vendidos: qtdVendida, quantidade }) => <tr key={produto.id}>
                  <td><strong>{produto.descricao}</strong><small>Cód. {produto.codigo}</small></td>
                  <td className="ev-caderno-numero ev-caderno-coluna-numero">{Number(produto.estoque_atual).toLocaleString("pt-BR", { maximumFractionDigits: 3 })}</td>
                  <td className="ev-caderno-numero ev-caderno-coluna-numero">{qtdVendida.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}</td>
                  <td className="ev-caderno-coluna-numero"><input aria-label={`Quantidade para avaliar de ${produto.descricao}`} type="number" min="0" step="1" placeholder="Definir depois" value={quantidade} onChange={(evento) => setCompras((atual) => ({ ...atual, [produto.id]: { ...atual[produto.id], quantidade: evento.target.value } }))} /></td>
                  <td className="ev-caderno-coluna-acoes"><button type="button" className="ev-caderno-remover" onClick={() => setCompras((atual) => { const proxima = { ...atual }; delete proxima[produto.id]; return proxima; })}>Remover</button></td>
                </tr>)}
                {!listaCompras.length && <tr><td colSpan={5} className="ev-caderno-vazio">Ainda não há produtos separados. Volte à conferência e escolha “Revisar compra” nos itens desejados.</td></tr>}
              </tbody>
            </table>
          </div>
        </>}
      </div>
    </section>
    <style>{`
      .ev-caderno{width:min(1180px,96vw);max-height:94dvh;display:flex;flex-direction:column;background:#fff;border-radius:16px;overflow:hidden;color:#10264c;box-shadow:0 24px 70px #06152c55}
      .ev-caderno-header{flex-shrink:0;align-items:center}.ev-caderno-header h2{margin:0}.ev-caderno-header p{margin:5px 0 0;color:#dce7fa;font-size:13px}
      .ev-caderno-body{padding:18px 20px 22px;overflow:auto;min-height:0}.ev-caderno-resumo{display:grid;grid-template-columns:repeat(4,minmax(130px,1fr));gap:10px;margin-bottom:14px}
      .ev-caderno-card{width:100%;display:grid;gap:4px;padding:11px 13px;border:1px solid #dce5f0;border-top:4px solid #0866d9;border-radius:10px;background:#f5f8fc;color:#10264c;text-align:left;font:inherit;cursor:pointer;transition:box-shadow .15s ease,transform .15s ease}.ev-caderno-card:hover{box-shadow:0 5px 14px #10234b18;transform:translateY(-1px)}.ev-caderno-card:focus-visible{outline:3px solid #6eafff;outline-offset:2px}.ev-caderno-card.selecionado{box-shadow:0 0 0 2px #286fc133,0 5px 14px #10234b12}.ev-caderno-card small{font-weight:700;color:#526881}.ev-caderno-card strong{font-size:22px;line-height:1.1}.ev-caderno-card span{font-size:11px;color:#64748b}
      .ev-caderno-card-vendidos{border-top-color:#0866d9}.ev-caderno-card-zero{border-top-color:#d32232;background:#fff5f5}.ev-caderno-card-baixo{border-top-color:#d58a00;background:#fff9e9}.ev-caderno-card-compras{border-top-color:#078443;background:#f0faf4}
      .ev-caderno-abas{display:flex;gap:8px;border-bottom:1px solid #dbe4ef;margin-bottom:13px}.ev-caderno-abas button{display:flex;align-items:center;gap:8px;padding:10px 14px;border:0;border-radius:9px 9px 0 0;background:#eef3fb;color:#19365f;font-weight:700;cursor:pointer}.ev-caderno-abas button[aria-pressed=true]{background:#10264c;color:white}.ev-caderno-abas span{min-width:21px;padding:2px 6px;border-radius:20px;background:#078443;color:white;font-size:11px;text-align:center}
      .ev-caderno-filtros{display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin:12px 0}.ev-caderno-filtros label{display:grid;gap:5px;font-size:12px;font-weight:700;color:#334b68}.ev-caderno-filtros select,.ev-caderno-filtros input,.ev-caderno-tabela input{min-height:38px;border:1px solid #cbd8e8;border-radius:8px;padding:8px 10px;background:white;color:#10264c}.ev-caderno-busca{flex:1;min-width:220px}.ev-caderno-busca input{width:100%}
      .ev-caderno button{font:inherit}.ev-caderno-secundario,.ev-caderno-confirmar,.ev-caderno-comprar,.ev-caderno-remover{min-height:38px;padding:8px 11px;border-radius:8px;font-weight:700;cursor:pointer;white-space:nowrap}.ev-caderno-secundario{border:1px solid #c6d6eb;background:#f3f7fd;color:#19365f}.ev-caderno-confirmar{border:1px solid #08743f;background:#078443;color:white}.ev-caderno-comprar{border:1px solid #bfd6fa;background:#eaf2ff;color:#124a91}.ev-caderno-remover{border:1px solid #f0c2c2;background:#fff2f1;color:#b42318}
      .ev-caderno button:disabled{opacity:.48;cursor:not-allowed}.ev-caderno-ajuda{margin:8px 0 12px;color:#526881;font-size:12px;line-height:1.5}.ev-caderno-sucesso,.ev-caderno-erro{padding:10px 12px;border-radius:8px;margin:8px 0;font-size:13px}.ev-caderno-sucesso{background:#e9f7ef;color:#166534}.ev-caderno-erro{background:#fff0ee;color:#b42318}
      .ev-caderno-tabela-wrap{overflow:auto;border:1px solid #dce5f0;border-radius:10px}.ev-caderno-tabela{width:100%;min-width:1180px;table-layout:fixed;border-collapse:collapse;font-size:13px}.ev-caderno-col-produto{width:36%}.ev-caderno-col-estoque{width:12%}.ev-caderno-col-vendido{width:10%}.ev-caderno-col-contagem{width:14%}.ev-caderno-col-acoes{width:28%}.ev-caderno-tabela th{position:sticky;top:0;background:#eaf1fb;color:#243b5b;text-align:left;padding:11px 12px;white-space:nowrap}.ev-caderno-tabela th.ev-caderno-coluna-numero,.ev-caderno-tabela td.ev-caderno-coluna-numero{text-align:center}.ev-caderno-tabela th.ev-caderno-coluna-acoes,.ev-caderno-tabela td.ev-caderno-coluna-acoes{text-align:center}.ev-caderno-tabela td{padding:10px 12px;border-top:1px solid #e6edf5;vertical-align:middle}.ev-caderno-tabela tbody tr:nth-child(even){background:#f8fafd}.ev-caderno-tabela td:first-child strong{display:block;overflow-wrap:anywhere}.ev-caderno-tabela td:first-child small{display:block;margin-top:3px;color:#64748b;font-size:11px;overflow-wrap:anywhere}.ev-caderno-linha-zero{background:#fff4f3!important}.ev-caderno-linha-baixo{background:#fffaf0!important}.ev-caderno-selo-zero,.ev-caderno-selo-baixo{display:inline-block;margin-top:5px;padding:2px 7px;border-radius:20px;font-size:10px;font-style:normal;font-weight:800}.ev-caderno-selo-zero{background:#fee2e2;color:#a61b1b}.ev-caderno-selo-baixo{background:#fff0c2;color:#8a5300}.ev-caderno-numero{font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}.ev-caderno-tabela td input{width:min(100%,150px);box-sizing:border-box}.ev-caderno-acoes{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:nowrap;white-space:nowrap}.ev-caderno-acoes button{min-width:0;flex:0 1 auto;padding:8px 10px;font-size:12px;white-space:nowrap}.ev-caderno-vazio{text-align:center!important;padding:24px!important;color:#64748b}.ev-caderno-compras-cabecalho{display:flex;justify-content:space-between;gap:14px;align-items:center;margin:4px 0 12px}.ev-caderno-compras-cabecalho h3{margin:0 0 4px;font-size:16px}.ev-caderno-compras-cabecalho p{margin:0;color:#64748b;font-size:12px;line-height:1.45}.ev-caderno-botoes{display:flex;gap:8px;flex-shrink:0}
      @media(max-width:720px){.ev-caderno-body{padding:12px}.ev-caderno-resumo{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.ev-caderno-card{padding:9px}.ev-caderno-card strong{font-size:19px}.ev-caderno-abas button{padding:9px 10px;font-size:12px}.ev-caderno-compras-cabecalho{align-items:flex-start;flex-direction:column}.ev-caderno-botoes{width:100%}.ev-caderno-filtros>*{flex:1}.ev-caderno-busca{min-width:100%}}
      @media print{body *{visibility:hidden!important}.ev-caderno-overlay{position:absolute!important;inset:0!important;display:block!important;padding:0!important;background:#fff!important}.ev-caderno,.ev-caderno *{visibility:visible!important}.ev-caderno{position:absolute!important;inset:0!important;width:100%!important;max-height:none!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important}.ev-caderno-header button,.ev-caderno-abas,.ev-caderno-filtros,.ev-caderno-botoes,.ev-caderno-tabela button,.ev-caderno-tabela input{display:none!important}.ev-caderno-body,.ev-caderno-tabela-wrap{overflow:visible!important;max-height:none!important}.ev-caderno-tabela{min-width:0!important;font-size:10px!important}}
    `}</style>
  </div>;
}
