'use client';

import {useEffect,useState} from 'react';
import CabecalhoModalCaixa from '../pdv/CabecalhoModalCaixa';
import {fetchGuia} from '@/lib/sessao-guia-client';

type Conta={id:string;nome:string;agencia:string;conta:string;tipo:string;saldo_inicial:number;data_inicial:string;ativo:boolean};
type Movimento={id:string;banco_id:string;data:string;descricao:string;valor:number;boleto_id:string|null};
type Recebivel={pagamento_id:string;banco_id:string;venda_numero:number;forma:'pix'|'debito'|'credito';previsto_em:string;bruto:number;liquido_previsto:number|null;confirmado_em:string|null;cancelado_em:string|null;automatico?:boolean};
type Conciliacao={movimento_id:string;data_extrato:string;referencia:string|null};
type Baixa={id:string;descricao:string;pago_em:string;valor_pago:number|null};
const numeroBanco=(s:string)=>s.replace(/\D/g,'').slice(0,20).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
const identificador=(numero:string,digito:string)=>[numero.replace(/\D/g,''),digito].filter(Boolean).join('-');
const hoje=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const cent=(v:number)=>Math.round(Number(v)*100);
const moeda=(v:number)=>(v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const dataBR=(v:string)=>v.split('-').reverse().join('/');
const acoes={entrada:'Entrada',saida:'Saída',transferencia:'Transferência'} as const;

export default function Bancos({fechar,token,cadastro=false,consulta=false,conciliacao=false}:{fechar:()=>void;token:()=>Promise<string>;cadastro?:boolean;consulta?:boolean;conciliacao?:boolean}){
  const [contas,C]=useState<Conta[]>([]);
  const [movimentos,M]=useState<Movimento[]>([]);
  const [conciliacoes,CC]=useState<Conciliacao[]>([]);
  const [conciliacaoDisponivel,CD]=useState(false);
  const [saldoExtrato,SE]=useState('');
  const [dinheiroLivro,DL]=useState<{totalCentavos:number|null;pendencias:string[]}|null>(null);
  const [semVinculo,V]=useState<Baixa[]>([]);
  const [recebiveis,P]=useState<Recebivel[]>([]);
  const [destinoPdv,DP]=useState('');
  const [pdvDisponivel,PD]=useState(false);
  const [cartoesAutomaticos,CA]=useState<boolean|null>(null);
  const [selecionada,S]=useState('');
  const [data,D]=useState(hoje);
  const [abaExtrato,setAbaExtrato]=useState(false);
  const [inicioExtrato,setInicioExtrato]=useState('');
  const [tipoMovimento,setTipoMovimento]=useState('');
  const [estadoConciliacao,setEstadoConciliacao]=useState('');
  const [buscaMovimento,setBuscaMovimento]=useState('');
  const [form,F]=useState<Record<string,string>|null>(null);
  const [erro,E]=useState('');
  const [aviso,A]=useState('');
  const [busy,B]=useState(false);
  const [carregando,L]=useState(true);
  const [revisao,R]=useState(0);

  useEffect(()=>{
    const controle=new AbortController();
    let vigente=true;
    async function carregar(){
      try{
        const opcoes={signal:controle.signal,headers:{Authorization:'Bearer '+await token()}};
        const dataConsulta=encodeURIComponent(data);
        const [r,livro]=await Promise.all([
          fetchGuia('/api/bancos?extrato=1&data='+dataConsulta+(consulta?'&resumo=1':conciliacao&&inicioExtrato?'&de='+encodeURIComponent(inicioExtrato):''),opcoes),
          consulta?fetchGuia('/api/financeiro?dinheiroAte='+dataConsulta,opcoes).then(async resposta=>{
            const d=await resposta.json();
            return resposta.ok&&Number.isSafeInteger(d.totalCentavos)?{totalCentavos:d.totalCentavos as number,pendencias:Array.isArray(d.pendencias)?d.pendencias as string[]:[]}:null;
          }).catch(()=>null):null
        ]);
        const j=await r.json();
        if(!r.ok)throw Error(j.error);
        if(!vigente)return;
        if(!Array.isArray(j.contas)||!Array.isArray(j.movimentos))throw Error('O servidor não retornou os saldos. Atualize a página e tente novamente.');
        DL(livro);
        C(j.contas);M(j.movimentos);CC(j.conciliacoes||[]);CD(j.conciliacaoDisponivel===true);V(j.semVinculo||[]);P(j.recebiveis||[]);DP(j.destinoPdv||'');PD(j.pdvDisponivel===true);CA(typeof j.cartoesAutomaticos==='boolean'?j.cartoesAutomaticos:null);
        S(s=>j.contas.some((c:Conta)=>c.id===s)?s:j.contas[0]?.id||'');
      }catch(e){
        if(vigente){C([]);M([]);V([]);P([]);DP('');PD(false);E(e instanceof Error?e.message:'Não foi possível consultar as contas.');}
      }finally{if(vigente)L(false);}
    }
    void carregar();
    return ()=>{vigente=false;controle.abort();};
  },[data,revisao,token,consulta,conciliacao,inicioExtrato]);

  useEffect(()=>{
    const h=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        e.stopImmediatePropagation();
        if(!busy){if(form)F(null);else fechar();}
      }
    };
    window.addEventListener('keydown',h,true);
    return ()=>window.removeEventListener('keydown',h,true);
  },[form,busy,fechar]);

  function recarregar(){
    E('');L(true);R(v=>v+1);
  }

  async function salvar(){
    if(!form||busy)return;
    B(true);E('');A('');
    try{
      const dados=['novo','editar'].includes(form.acao)?{
        ...form,
        agencia:identificador(form.agencia||'',form.agencia_digito||''),
        conta:identificador(form.conta||'',form.conta_digito||''),
        saldo_inicial:form.saldo_inicial||'0'
      }:form.acao==='destino_pdv'&&cartoesAutomaticos!==null?{...form,cartoes_automaticos:form.cartoes_automaticos==='1'}:form;
      const r=await fetchGuia('/api/bancos',{method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},body:JSON.stringify(dados)});
      const j=await r.json();
      if(!r.ok)throw Error(j.error);
      if(form.data)D(form.data);
      A(({novo:'Conta cadastrada.',editar:'Conta atualizada.',destino_pdv:'Destino do PDV atualizado.',confirmar_repasse_pdv:'Repasse confirmado.',conciliar:'Movimento conciliado.',desconciliar:'Conciliação desfeita.'} as Record<string,string>)[form.acao]||'Movimentação registrada.');
      F(null);recarregar();
    }catch(e){E(e instanceof Error?e.message:'Não foi possível salvar.');}
    finally{B(false);}
  }

  const campo=(k:string,l:string,t='text')=><label key={k}>{l}<input autoComplete="off" required={['nome','data_inicial','data','valor','descricao'].includes(k)} type={t} min={k==='valor'?'0.01':undefined} step={t==='number'?'0.01':undefined} value={form?.[k]||''} onChange={e=>F(f=>f?{...f,[k]:e.target.value}:f)}/></label>;
  const saldoPorConta=new Map(contas.map(c=>[c.id,c.data_inicial<=data?cent(c.saldo_inicial):0]));
  for(const m of movimentos)saldoPorConta.set(m.banco_id,(saldoPorConta.get(m.banco_id)||0)+cent(m.valor));
  const consolidado=[...saldoPorConta.values()].reduce((s,v)=>s+v,0);
  const conta=contas.find(c=>c.id===selecionada);
  const cadastroConta=form?.acao==='novo'||form?.acao==='editar';
  const contaPdv=contas.find(c=>c.id===destinoPdv);
  const extrairDigito=(v:string)=>{const [numero,digito='']=v.split('-');return [numeroBanco(numero),digito.toUpperCase().replace(/[^0-9A-Z]/g,'').slice(0,2)];};
  const inicioPeriodo=inicioExtrato&&inicioExtrato<=data
    ?(conta&&inicioExtrato<conta.data_inicial&&conta.data_inicial<=data?conta.data_inicial:inicioExtrato)
    :data;
  const movimentosConta=conciliacao&&abaExtrato?movimentos.filter(m=>m.banco_id===selecionada):[];
  const saldoAbertura=(conta&&conta.data_inicial<=inicioPeriodo?cent(conta.saldo_inicial):0)
    +movimentosConta.filter(m=>m.data<inicioPeriodo).reduce((s,m)=>s+cent(m.valor),0);
  let saldoDoExtrato=saldoAbertura;
  const linhasExtrato=movimentosConta.filter(m=>m.data>=inicioPeriodo&&m.data<=data).reverse().map(m=>{
    saldoDoExtrato+=cent(m.valor);
    return {...m,saldo:saldoDoExtrato};
  });
  const conciliacaoPorMovimento=new Map(conciliacoes.map(c=>[c.movimento_id,c]));
  const termo=buscaMovimento.trim().toLocaleLowerCase('pt-BR');
  function atendeFiltros(m:Movimento){
    if(!conciliacao)return true;
    const conciliado=conciliacaoPorMovimento.has(m.id);
    return (!tipoMovimento||(tipoMovimento==='entrada'?cent(m.valor)>0:cent(m.valor)<0))
      &&(!estadoConciliacao||(estadoConciliacao==='conciliado'?conciliado:!conciliado))
      &&(!termo||m.descricao.toLocaleLowerCase('pt-BR').includes(termo));
  }
  const movimentosPeriodo=movimentos.filter(m=>m.banco_id===selecionada&&m.data>=(conciliacao?inicioPeriodo:data)&&m.data<=data);
  const extrato=movimentosPeriodo.filter(atendeFiltros);
  const linhasVisiveis=linhasExtrato.filter(atendeFiltros);
  const conciliados=movimentosPeriodo.filter(m=>conciliacaoPorMovimento.has(m.id)).length;
  const saldoRegistrado=saldoPorConta.get(selecionada)||0;
  const diferencaExtrato=saldoExtrato.trim()&&Number.isFinite(Number(saldoExtrato))?cent(Number(saldoExtrato))-saldoRegistrado:null;
  const movimentoSelecionado=extrato.find(m=>m.id===form?.movimento_id);

  if(consulta){
    const contasAteData=contas.filter(c=>c.data_inicial<=data);
    const idsCaixaFisico=new Set(contasAteData.filter(c=>c.tipo==='caixa físico').map(c=>c.id));
    const despesasEmDinheiro=-movimentos.filter(m=>idsCaixaFisico.has(m.banco_id)&&m.boleto_id).reduce((total,m)=>total+cent(m.valor),0);
    const entradasDinheiro=dinheiroLivro?.totalCentavos??null;
    const saldoDinheiro=entradasDinheiro===null?null:entradasDinheiro-despesasEmDinheiro;
    const bancos=contasAteData.filter(c=>c.tipo!=='caixa físico').sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
    const soma=(lista:Conta[])=>lista.reduce((total,c)=>total+(saldoPorConta.get(c.id)||0),0);
    return <div className="ev-consulta-saldos-fundo"><section className="ev-caixa-modal ev-consulta-saldos-janela" role="dialog" aria-modal="true" aria-labelledby="ev-consulta-saldos-titulo">
      <CabecalhoModalCaixa id="ev-consulta-saldos-titulo" titulo="Consulta de saldos" fechar={fechar}/>
      <div className="ev-caixa-modal-corpo" style={{display:'grid',gap:12}}>
        <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'end'}}>
          <label style={{display:'grid',gap:4}}>Saldo até <input type="date" value={data} max={hoje()} disabled={carregando} onChange={e=>{if(e.target.value){E('');L(true);D(e.target.value);}}}/></label>
          <button type="button" disabled={carregando} onClick={recarregar}>Atualizar</button>
        </div>
        {erro?<p role="alert">{erro}</p>:carregando?<p role="status">Consultando saldos…</p>:<>
          <table style={{width:'100%',borderCollapse:'collapse'}}>
            <thead><tr><th scope="col" style={{textAlign:'left',padding:10,background:'#eaf1fa'}}>Dinheiro e contas</th><th scope="col" style={{textAlign:'right',padding:10,background:'#eaf1fa'}}>Saldo registrado</th></tr></thead>
            <tbody>
              <tr><th scope="row" style={{textAlign:'left',padding:10,borderBottom:'1px solid #dae5f3'}}>Dinheiro · Caixa da loja</th><td style={{textAlign:'right',padding:10,borderBottom:'1px solid #dae5f3'}}>{saldoDinheiro===null?'Indisponível':moeda(saldoDinheiro)}</td></tr>
              {bancos.map(c=><tr key={c.id}><th scope="row" style={{textAlign:'left',padding:10,borderBottom:'1px solid #dae5f3'}}>{c.nome}{c.conta?' · '+c.conta:''}{c.ativo?'':' · Inativa'}</th><td style={{textAlign:'right',padding:10,borderBottom:'1px solid #dae5f3'}}>{moeda(saldoPorConta.get(c.id)||0)}</td></tr>)}
            </tbody>
            <tfoot><tr><th scope="row" style={{textAlign:'left',padding:10}}>Total registrado</th><td style={{textAlign:'right',padding:10,fontWeight:700}}>{saldoDinheiro===null?'Indisponível':moeda(saldoDinheiro+soma(bancos))}</td></tr></tfoot>
          </table>
          {entradasDinheiro!==null&&<small>Fechamentos aprovados no Livro de Caixa · {moeda(entradasDinheiro)}. Despesas registradas no Caixa físico · {moeda(despesasEmDinheiro)}.</small>}
          {dinheiroLivro?.pendencias.length?<details><summary>{dinheiroLivro.pendencias.length} fechamento(s) precisam de conferência. Saldo em dinheiro parcial.</summary><ul>{dinheiroLivro.pendencias.map((aviso,i)=><li key={i}>{aviso}</li>)}</ul></details>:null}
          {saldoDinheiro===null&&<p role="alert">Não foi possível consultar o dinheiro dos fechamentos. Use Atualizar para tentar novamente.</p>}
        </>}
      </div>
      <footer className="ev-consulta-saldos-rodape"><button type="button" onClick={fechar}>Fechar (Esc)</button></footer>
    </section><style jsx>{`
      .ev-consulta-saldos-fundo{position:fixed;inset:0;z-index:3500;display:grid;place-items:center;padding:16px;background:#07162f88;backdrop-filter:blur(5px)}
      .ev-consulta-saldos-janela.ev-caixa-modal{width:min(720px,100%)!important}
      .ev-consulta-saldos-rodape{display:flex;justify-content:flex-end;padding:12px 20px;border-top:1px solid #dbe5f2}
      .ev-caixa-modal-corpo button,.ev-consulta-saldos-rodape button{padding:9px 14px;border:0;border-radius:8px;background:#10264c;color:white;font-weight:600;cursor:pointer}
      .ev-caixa-modal-corpo button:disabled{opacity:.55;cursor:wait}
    `}</style></div>;
  }

  return <div className="ev-bank-overlay ev-caixa-modal-fundo"><section className="ev-bank ev-caixa-modal" role="dialog" aria-modal="true" aria-labelledby="ev-bancos-titulo">
    <CabecalhoModalCaixa id="ev-bancos-titulo" titulo={conciliacao?'Conciliação - Movimentação de caixa':cadastro?'Contas bancárias':'Saldos bancários'} fechar={fechar} desabilitado={busy}/>
    <main>
      {erro&&<p role="alert" className="ev-error">{erro}</p>}
      {aviso&&<p role="status">{aviso}</p>}
      {!conciliacao&&<div className="ev-bank-actions">
        <label>Data do extrato <input type="date" max={hoje()} value={data} disabled={!!form||busy} onChange={e=>{if(e.target.value){A('');E('');L(true);SE('');D(e.target.value);}}}/></label>
        <button type="button" disabled={busy||!!form||carregando} onClick={recarregar}>Atualizar</button>

      </div>}
      {carregando?<p role="status">Consultando saldos…</p>:!erro||contas.length>0?<div className="ev-bank-cards">
        <article className="ev-bank-total">Saldo consolidado registrado <strong>{moeda(consolidado)}</strong></article>
        {contas.map(c=><button type="button" key={c.id} aria-pressed={selecionada===c.id} disabled={!!form||busy} onClick={()=>{S(c.id);SE('');}}>{c.nome}{c.conta?' · '+c.conta:''}{!c.ativo?' · Inativa':''}<strong>{moeda(saldoPorConta.get(c.id)||0)}</strong></button>)}
      </div>:null}
      {conciliacao&&<div className="ev-bank-actions" role="group" aria-label="Visualização da conta">
        <button type="button" aria-pressed={!abaExtrato} disabled={!!form||busy} onClick={()=>setAbaExtrato(false)}>Conciliação</button>
        <button type="button" aria-pressed={abaExtrato} disabled={!!form||busy} onClick={()=>setAbaExtrato(true)}>Extrato bancário</button>
      </div>}
      {conciliacao&&!form&&<fieldset className="ev-bank-fields ev-bank-filtros" aria-label="Filtrar lançamentos" disabled={busy}>
        <label>Conta<select value={selecionada} onChange={e=>{S(e.target.value);SE('');}}>{!contas.length&&<option value="">Selecione</option>}{contas.map(c=><option key={c.id} value={c.id}>{c.nome}{c.conta?' · '+c.conta:''}</option>)}</select></label>
        <label>Data inicial<input type="date" max={data} value={inicioPeriodo} onChange={e=>{if(e.target.value!==inicioExtrato){E('');L(true);setInicioExtrato(e.target.value);}}}/></label>
        <label>Data final<input type="date" min={inicioExtrato||undefined} max={hoje()} value={data} onChange={e=>{if(e.target.value&&(!inicioExtrato||e.target.value>=inicioExtrato)){E('');L(true);SE('');D(e.target.value);}}}/></label>
        <label>Tipo<select value={tipoMovimento} onChange={e=>setTipoMovimento(e.target.value)}><option value="">Entradas e saídas</option><option value="entrada">Entradas</option><option value="saida">Saídas</option></select></label>
        {conciliacaoDisponivel&&<label>Situação<select value={estadoConciliacao} onChange={e=>setEstadoConciliacao(e.target.value)}><option value="">Todas</option><option value="conciliado">Conciliados</option><option value="pendente">A conferir</option></select></label>}
        <label>Descrição<input value={buscaMovimento} placeholder="Pesquisar lançamento" onChange={e=>setBuscaMovimento(e.target.value)}/></label>
        <div className="ev-bank-actions"><button type="button" disabled={carregando} onClick={recarregar}>Atualizar</button><button type="button" className="ev-bank-secundario" onClick={()=>{setTipoMovimento('');setEstadoConciliacao('');setBuscaMovimento('');if(inicioExtrato||data!==hoje()){E('');L(true);SE('');setInicioExtrato('');D(hoje());}}}>Limpar filtros</button></div>
      </fieldset>}
      {!conciliacao&&<div className="ev-bank-actions">
        <button type="button" disabled={busy||!!form} onClick={()=>{E('');A('');F({acao:'novo',data_inicial:hoje(),saldo_inicial:'0',tipo:'corrente'});}}>Nova conta</button>
        <button type="button" disabled={!conta||busy||!!form||!pdvDisponivel} onClick={()=>{
          if(!conta)return;
          const [agencia,agencia_digito]=extrairDigito(conta.agencia||'');
          const [numero,conta_digito]=extrairDigito(conta.conta||'');
          F({acao:'editar',banco_id:conta.id,nome:conta.nome,agencia,agencia_digito,conta:numero,conta_digito,tipo:conta.tipo});
        }}>Editar conta</button>
        <button type="button" disabled={!contas.some(c=>c.ativo&&c.tipo!=='caixa físico')||busy||!!form||!pdvDisponivel} onClick={()=>F({acao:'destino_pdv',banco_id:destinoPdv,cartoes_automaticos:cartoesAutomaticos?'1':'0'})}>Destino do PDV</button>
        {Object.entries(acoes).map(([acao,nome])=><button type="button" key={acao} className={acao==="entrada"?undefined:"ev-saida-dinheiro"} disabled={!conta?.ativo||carregando||!!form||busy||(acao==='transferencia'&&!contas.some(c=>c.ativo&&c.id!==selecionada))} onClick={()=>{E('');A('');F({acao,banco_id:selecionada,data,valor:'',descricao:''});}}>{nome}</button>)}
      </div>}
      {form?<form onSubmit={e=>{e.preventDefault();void salvar();}}>
        <h3>{form.acao==='novo'?'Nova conta':form.acao==='editar'?'Editar conta':form.acao==='destino_pdv'?'Conta dos recebimentos do PDV':form.acao==='confirmar_repasse_pdv'?'Confirmar repasse da operadora':form.acao==='conciliar'?'Conciliar movimento':form.acao==='desconciliar'?'Desfazer conciliação':acoes[form.acao as keyof typeof acoes]+' · '+conta?.nome}</h3>
        <fieldset disabled={busy} className="ev-bank-fields">
        {form.acao==='conciliar'||form.acao==='desconciliar'?<><p>{movimentoSelecionado?.descricao} · {moeda(cent(movimentoSelecionado?.valor||0))}</p>{form.acao==='conciliar'&&<><label>Data no extrato<input type="date" max={hoje()} required value={form.data_extrato} onChange={e=>F({...form,data_extrato:e.target.value})}/></label>{campo('valor','Valor no extrato (sem sinal)','number')}{campo('referencia','Referência do extrato')}</>}<p>Esta ação altera a situação da conferência.</p></>:cadastroConta?<>{campo('nome','Banco / identificação')}{(['agencia','conta'] as const).map(chave=><div className="ev-bank-identificador" key={chave}>
            <label>{chave==='agencia'?'Agência':'Conta'}<input inputMode="numeric" value={form[chave]||''} onChange={e=>F({...form,[chave]:numeroBanco(e.target.value)})}/></label>
            <label>Dígito<input aria-label={chave==='agencia'?'Dígito da agência':'Dígito da conta'} maxLength={2} value={form[chave+'_digito']||''} onChange={e=>F({...form,[chave+'_digito']:e.target.value.toUpperCase().replace(/[^0-9A-Z]/g,'').slice(0,2)})}/></label>
          </div>)}
          {form.acao==='novo'&&<><label>Saldo inicial<input inputMode="decimal" value={form.saldo_inicial?moeda(cent(Number(form.saldo_inicial))):''} onChange={e=>{
            const texto=e.target.value;
            const digitos=texto.replace(/\D/g,'').slice(0,14);
            const sinal=/[-−]/.test(texto)?-1:1;
            F({...form,saldo_inicial:digitos?(sinal*Number(digitos)/100).toFixed(2):''});
          }}/></label>{campo('data_inicial','Data inicial','date')}</>}<label>Tipo<select value={form.tipo} onChange={e=>F({...form,tipo:e.target.value})}>{['caixa físico','corrente','digital','poupança'].map(t=><option key={t}>{t}</option>)}</select></label></>:form.acao==='destino_pdv'?<><label>Conta bancária<select value={form.banco_id} onChange={e=>F({...form,banco_id:e.target.value})}><option value="">Sem vínculo automático</option>{contas.filter(c=>c.ativo&&c.tipo!=='caixa físico').map(c=><option key={c.id} value={c.id}>{c.nome} {c.conta}</option>)}</select></label>{cartoesAutomaticos!==null&&<label><input type="checkbox" disabled={!form.banco_id} checked={form.cartoes_automaticos==='1'} onChange={e=>F({...form,cartoes_automaticos:e.target.checked?'1':'0'})}/> Programar créditos de cartão no fechamento aprovado</label>}</>:form.acao==='confirmar_repasse_pdv'?<>{campo('data','Data do crédito','date')}<label>Valor líquido creditado<input type="number" required min="0" step="0.01" value={form.valor} onChange={e=>F({...form,valor:e.target.value})}/></label>{campo('referencia','Referência (opcional)')}</>:<>
          {campo('data','Data','date')}{campo('descricao','Descrição')}{campo('valor','Valor','number')}
          {form.acao==='transferencia'&&<label>Destino<select required value={form.destino||''} onChange={e=>F({...form,destino:e.target.value})}><option value="">Selecione</option>{contas.filter(c=>c.id!==selecionada&&c.ativo).map(c=><option key={c.id} value={c.id}>{c.nome} {c.conta}</option>)}</select></label>}
        </>}
        </fieldset>
        <div className="ev-bank-form-acoes"><button className="ev-bank-secundario" type="button" disabled={busy} onClick={()=>{F(null);E('');}}>Voltar</button><button className={form.acao==='saida'||form.acao==='transferencia'?'ev-saida-dinheiro':undefined} disabled={busy}>{busy?'Salvando…':form.acao==='saida'?'Confirmar saída':form.acao==='transferencia'?'Confirmar transferência':'Confirmar'}</button></div>
      </form>:conciliacao&&abaExtrato?<section aria-label="Extrato bancário">
        <h3>Extrato bancário{conta?' · '+conta.nome:''}</h3>
        {!carregando&&!erro&&conta&&<div className="ev-bank-statement">
          <table><thead><tr><th scope="col">Data</th><th scope="col">Lançamento</th><th scope="col">Entrada</th><th scope="col">Saída</th><th scope="col">Saldo</th></tr></thead>
            <tbody><tr><td>{dataBR(inicioPeriodo)}</td><th scope="row">Saldo anterior</th><td>—</td><td>—</td><td>{moeda(saldoAbertura)}</td></tr>
            {linhasVisiveis.map(m=><tr key={m.id}><td>{dataBR(m.data)}</td><td>{m.descricao}</td><td className="ev-bank-credito">{cent(m.valor)>0?moeda(cent(m.valor)):'—'}</td><td className="ev-bank-debito">{cent(m.valor)<0?moeda(-cent(m.valor)):'—'}</td><td>{moeda(m.saldo)}</td></tr>)}</tbody>
            <tfoot><tr><td>{dataBR(data)}</td><th scope="row">Saldo final</th><td>—</td><td>—</td><td>{moeda(saldoDoExtrato)}</td></tr></tfoot>
          </table>
          {!linhasVisiveis.length&&<p>Nenhum lançamento para os filtros selecionados.</p>}
        </div>}
      </section>:<div>
        {pdvDisponivel&&<p><strong>Recebimentos do PDV</strong> · {contaPdv?.nome||'Nenhuma conta vinculada'}. PIX na venda. {cartoesAutomaticos?'Cartões do fechamento aprovado entram na data programada e ficam disponíveis para conferência no extrato.':'Ative os cartões automáticos em Destino do PDV.'}</p>}
        {!carregando&&!pdvDisponivel&&<p>Para editar contas e configurar os recebimentos do PDV, aplique a migração Contas bancárias e recebimentos do PDV.</p>}
        {conta&&!carregando&&<section className="ev-bank-conciliacao" aria-label="Conciliação bancária">
          <h3>Conciliação bancária</h3>
          {conciliacaoDisponivel?<div className="ev-bank-actions">
           <span>{conciliados} conciliado(s) · {movimentosPeriodo.length-conciliados} a conferir no período</span>
           <label>Saldo final do extrato (R$) <input type="number" step="0.01" value={saldoExtrato} onChange={e=>SE(e.target.value)}/></label>
           {diferencaExtrato!==null&&<strong role="status">{diferencaExtrato===0?'Saldo confere':'Diferença entre extrato e sistema: '+moeda(diferencaExtrato)}</strong>}
          </div>:<p>Aplique a migração Financeiro - Conciliação bancária e correção de baixa para conferir os movimentos.</p>}
        </section>}
        <h3>{conciliacao?'Lançamentos de '+dataBR(inicioPeriodo)+' a '+dataBR(data):'Extrato de '+dataBR(data)}{conta?' · '+conta.nome:''}</h3>
        {!carregando&&(extrato.length?<table><thead><tr><th>Descrição</th><th>Origem</th><th>Valor</th>{conciliacaoDisponivel&&<th>Conciliação</th>}</tr></thead><tbody>{extrato.map(m=><tr key={m.id}><td>{m.descricao}</td><td>{m.boleto_id?'Contas a pagar':'Movimentação bancária'}</td><td className={cent(m.valor)<0?'ev-bank-debito':'ev-bank-credito'}>{moeda(cent(m.valor))}</td>{conciliacaoDisponivel&&<td>{conciliacaoPorMovimento.has(m.id)&&<span>Conciliado em {dataBR(conciliacaoPorMovimento.get(m.id)!.data_extrato)} · </span>}<button type="button" disabled={busy} onClick={()=>{E('');A('');F({acao:conciliacaoPorMovimento.has(m.id)?'desconciliar':'conciliar',movimento_id:m.id,data_extrato:m.data,valor:'',referencia:''});}}>{conciliacaoPorMovimento.has(m.id)?'Desfazer':'Conciliar'}</button></td>}</tr>)}</tbody></table>:<p>{conta?'Nenhuma movimentação para os filtros selecionados.':'Cadastre uma conta para registrar movimentações.'}</p>)}
        {pdvDisponivel&&conta&&<section className="ev-bank-recebiveis">
          <h3>Cartões programados e pendências · {conta.nome}</h3>
          {recebiveis.some(r=>r.banco_id===conta.id&&(!r.cancelado_em||r.confirmado_em))?<table><thead><tr><th>Previsão</th><th>Venda</th><th>Forma</th><th>Líquido previsto</th><th>Situação</th></tr></thead><tbody>
            {recebiveis.filter(r=>r.banco_id===conta.id&&(!r.cancelado_em||r.confirmado_em)).map(r=><tr key={r.pagamento_id}>
              <td>{dataBR(r.previsto_em)}</td><td>#{r.venda_numero}</td><td>{({pix:'Pix',credito:'Crédito',debito:'Débito'})[r.forma]}</td>
              <td>{r.liquido_previsto==null?'A conferir':moeda(cent(r.liquido_previsto))}</td>
              <td>{r.cancelado_em?'Venda cancelada · conferir devolução no extrato':r.automatico?'Crédito programado':<button type="button" disabled={busy||r.previsto_em>hoje()} onClick={()=>F({acao:'confirmar_repasse_pdv',pagamento_id:r.pagamento_id,data:hoje(),valor:r.liquido_previsto==null?'':Number(r.liquido_previsto).toFixed(2),referencia:''})}>Regularizar crédito</button>}</td>
            </tr>)}
          </tbody></table>:<p>Nenhum cartão programado ou pendência para esta conta.</p>}
        </section>}
        {!!semVinculo.length&&<details><summary>{semVinculo.length} baixa(s) sem conta vinculada nesta data</summary><ul>{semVinculo.map(b=><li key={b.id}>{b.descricao} · {b.valor_pago==null?'Valor indisponível':moeda(cent(b.valor_pago))}</li>)}</ul></details>}
      </div>}
    </main>
    <footer className="ev-bank-rodape"><button className="ev-bank-secundario" disabled={busy} onClick={fechar}>Fechar (Esc)</button></footer>
  </section><style jsx global>{`
    .ev-bank-filtros{padding:10px 0;align-items:end}
    .ev-bank-filtros .ev-bank-actions{margin:0}
    .ev-bank-statement{overflow-x:auto}
    .ev-bank-statement :is(th,td):nth-child(n+3){text-align:right;white-space:nowrap}
    .ev-bank-statement tfoot{background:#eaf1fa;font-weight:700}
    .ev-bank-actions button[aria-pressed=false]{background:#edf3fb;color:#10264c}
    .ev-bank-overlay{position:fixed;inset:0;z-index:3500;background:#07162f88;backdrop-filter:blur(5px);display:grid;place-items:center;padding:16px}
    .ev-bank{width:min(1100px,95vw);max-height:92vh;background:#fff;color:#10264c;border-radius:14px;overflow:hidden;display:flex;flex-direction:column}
    .ev-bank main{padding:18px;overflow:auto}
    .ev-bank button{background:#10264c;color:#fff;border:0;border-radius:8px;padding:10px;cursor:pointer}
    .ev-bank button:disabled{opacity:.55;cursor:not-allowed}
    .ev-bank-cards,.ev-bank-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,195px),1fr));gap:12px;margin:0 0 16px}
    .ev-bank-fields{border:0;padding:0;min-width:0}.ev-bank-cards button,.ev-bank-total{background:#f4f7fb;color:#10264c;border:1px solid #dbe4ef;text-align:left;padding:13px;border-radius:9px}
    .ev-bank-cards button[aria-pressed=true]{background:#e4efff;border-color:#6593d3}.ev-bank-cards strong{display:block;font-size:22px;margin-top:5px}
    .ev-bank-identificador{display:grid;grid-template-columns:minmax(0,1fr) 58px;gap:8px}.ev-bank-fields label{display:grid;gap:5px;min-width:0}.ev-bank input,.ev-bank select{min-width:0;padding:8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;color:#10264c}
    .ev-bank-actions,.ev-bank-form-acoes{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:16px}
    .ev-bank-table,.ev-bank table{width:100%;border-collapse:collapse}.ev-bank th,.ev-bank td{text-align:left;padding:10px;border-bottom:1px solid #dbe4ef}
    .ev-bank th:last-child,.ev-bank td:last-child{text-align:right}.ev-bank-debito{color:#b91c1c}.ev-bank-credito{color:#087843}
    .ev-bank-rodape{display:flex;justify-content:flex-end;padding:12px 18px;border-top:1px solid #dbe4ef}
  `}</style></div>;
}
