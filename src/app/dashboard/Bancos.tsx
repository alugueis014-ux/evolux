'use client';

import {useEffect,useState} from 'react';
import NumericInput from '../NumericInput';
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

export default function Bancos({fechar,token,cadastro=false,conciliacao=false}:{fechar:()=>void;token:()=>Promise<string>;cadastro?:boolean;conciliacao?:boolean}){
  const [contas,C]=useState<Conta[]>([]);
  const [movimentos,M]=useState<Movimento[]>([]);
  const [conciliacoes,CC]=useState<Conciliacao[]>([]);
  const [conciliacaoDisponivel,CD]=useState(false);
  const [saldoExtrato,SE]=useState('');
  const [dinheiroLivro,DL]=useState<{totalCentavos:number|null;pendencias:string[]}|null>(null);
  const [semVinculo,V]=useState<Baixa[]>([]);
  const [recebiveis,P]=useState<Recebivel[]>([]);
  const [destinoPdv,DP]=useState('');
  const [destinoCartoes,setDestinoCartoes]=useState('');
  const [destinosSeparados,setDestinosSeparados]=useState(false);
  const [destinoDebito,setDestinoDebito]=useState('');
  const [destinosPorModalidade,setDestinosPorModalidade]=useState(false);
  const [pdvDisponivel,PD]=useState(false);
  const [cartoesAutomaticos,CA]=useState<boolean|null>(null);
  const [selecionada,S]=useState('');
  const [data,D]=useState(hoje);
  const [inicioExtrato,setInicioExtrato]=useState(()=>hoje().slice(0,8)+'01');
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
          fetchGuia('/api/bancos?extrato=1&data='+dataConsulta+(conciliacao&&inicioExtrato?'&de='+encodeURIComponent(inicioExtrato):''),opcoes),
          fetchGuia('/api/financeiro?dinheiroAte='+dataConsulta,opcoes).then(async resposta=>{
            const d=await resposta.json();
            return resposta.ok&&Number.isSafeInteger(d.totalCentavos)?{totalCentavos:d.totalCentavos as number,pendencias:Array.isArray(d.pendencias)?d.pendencias as string[]:[]}:null;
          }).catch(()=>null)
        ]);
        const j=await r.json();
        if(!r.ok)throw Error(j.error);
        if(!vigente)return;
        if(!Array.isArray(j.contas)||!Array.isArray(j.movimentos))throw Error('O servidor não retornou os saldos. Atualize a página e tente novamente.');
        DL(livro);
        C(j.contas);M(j.movimentos);CC(j.conciliacoes||[]);CD(j.conciliacaoDisponivel===true);V(j.semVinculo||[]);P(j.recebiveis||[]);DP(j.destinoPdv||'');setDestinoCartoes(j.destinoCartoes||'');setDestinosSeparados(j.destinosSeparados===true);setDestinoDebito(j.destinoDebito||'');setDestinosPorModalidade(j.destinosPorModalidade===true);PD(j.pdvDisponivel===true);CA(typeof j.cartoesAutomaticos==='boolean'?j.cartoesAutomaticos:null);
        S(s=>j.contas.some((c:Conta)=>c.id===s)?s:j.contas[0]?.id||'');
      }catch(e){
        if(vigente){C([]);M([]);V([]);P([]);DP('');setDestinoCartoes('');setDestinosSeparados(false);setDestinoDebito('');setDestinosPorModalidade(false);PD(false);E(e instanceof Error?e.message:'Não foi possível consultar as contas.');}
      }finally{if(vigente)L(false);}
    }
    void carregar();
    return ()=>{vigente=false;controle.abort();};
  },[data,revisao,token,conciliacao,inicioExtrato]);

  useEffect(()=>{
    const h=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        e.stopImmediatePropagation();
        if(!busy){if(form?.acao==='destino_pdv'){F(null);E('');}else fechar();}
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

  const campo=(k:string,l:string,t='text')=><label key={k}>{l}<NumericInput numeric={t==="number"} decimalSeparator="." autoComplete="off" required={['nome','data_inicial','data','valor','descricao'].includes(k)} type={t} min={k==='valor'?'0.01':undefined} step={t==='number'?'0.01':undefined} value={form?.[k]||''} onChange={e=>F(f=>f?{...f,[k]:e.target.value}:f)}/></label>;
  const saldoPorConta=new Map(contas.map(c=>[c.id,c.data_inicial<=data?cent(c.saldo_inicial):0]));
  for(const m of movimentos)saldoPorConta.set(m.banco_id,(saldoPorConta.get(m.banco_id)||0)+cent(m.valor));
  const contasAteData=contas.filter(c=>c.data_inicial<=data);
  const contasCaixa=contasAteData.filter(c=>c.tipo==='caixa físico');
  const caixaPrincipal=contasCaixa.find(c=>c.ativo&&c.nome.toLocaleLowerCase('pt-BR')==='caixa da loja')
    ??contasCaixa.find(c=>c.ativo)??contasCaixa[0];
  const ajusteCaixa=contasCaixa.reduce((total,c)=>total+(saldoPorConta.get(c.id)||0),0);
  const entradasDinheiro=dinheiroLivro?.totalCentavos??null;
  const saldoDinheiro=entradasDinheiro===null?null:entradasDinheiro+ajusteCaixa;
  const saldoConta=(c:Conta)=>{
    const registrado=saldoPorConta.get(c.id)||0;
    if(c.id!==caixaPrincipal?.id)return registrado;
    return entradasDinheiro===null?null:registrado+entradasDinheiro;
  };
  const bancos=contasAteData.filter(c=>c.tipo!=='caixa físico');
  const saldoBancos=bancos.reduce((total,c)=>total+(saldoPorConta.get(c.id)||0),0);
  const consolidado=saldoDinheiro===null?null:saldoDinheiro+saldoBancos;
  const exibirSaldo=(saldo:number|null)=>saldo===null?'Indisponível':moeda(saldo);
  const conta=contas.find(c=>c.id===selecionada);
  const caixaSelecionado=conta?.tipo==='caixa físico';
  const cadastroConta=form?.acao==='novo'||form?.acao==='editar';
  const contaPdv=contas.find(c=>c.id===destinoPdv);
  const contaCartoes=contas.find(c=>c.id===(destinoCartoes||destinoPdv));
  const contaDebito=contas.find(c=>c.id===(destinoDebito||destinoCartoes||destinoPdv));
  const contasDestino=contas.filter(c=>c.ativo&&c.tipo!=='caixa físico');
  const extrairDigito=(v:string)=>{const [numero,digito='']=v.split('-');return [numeroBanco(numero),digito.toUpperCase().replace(/[^0-9A-Z]/g,'').slice(0,2)];};
  const inicioPeriodo=inicioExtrato&&inicioExtrato<=data?inicioExtrato:data.slice(0,8)+'01';
  const movimentosConta=conciliacao?movimentos.filter(m=>m.banco_id===selecionada):[];
  const anteriores=movimentosConta.filter(m=>m.data<inicioPeriodo);
  const saldoAbertura=(conta&&conta.data_inicial<inicioPeriodo?cent(conta.saldo_inicial):0)
    +anteriores.reduce((s,m)=>s+cent(m.valor),0);
  const saldoInicialNoPeriodo=conta&&conta.data_inicial>=inicioPeriodo&&conta.data_inicial<=data
    ?cent(conta.saldo_inicial):0;
  const historicoAnteriorIncompleto=!!conta&&inicioPeriodo<conta.data_inicial;
  const registrosExtrato=movimentosConta.filter(m=>m.data>=inicioPeriodo&&m.data<=data).reverse()
    .map(m=>({...m,saldoInicial:false}));
  if(conta&&saldoInicialNoPeriodo!==0){
    const posicao=registrosExtrato.findIndex(m=>m.data>=conta.data_inicial);
    registrosExtrato.splice(posicao===-1?registrosExtrato.length:posicao,0,{
      id:'saldo-inicial-'+conta.id,banco_id:conta.id,data:conta.data_inicial,descricao:'Saldo inicial cadastrado',
      valor:saldoInicialNoPeriodo/100,boleto_id:null,saldoInicial:true
    });
  }
  let saldoDoExtrato=saldoAbertura;
  const linhasExtrato=registrosExtrato.map(m=>{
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
  const linhasVisiveis=linhasExtrato.filter(m=>m.saldoInicial||atendeFiltros(m));
  const conciliados=movimentosPeriodo.filter(m=>conciliacaoPorMovimento.has(m.id)).length;
  const podeConciliar=conciliacaoDisponivel&&!caixaSelecionado;
  function acaoConciliar(m:Movimento){
    const registro=conciliacaoPorMovimento.get(m.id);
    return <>
      {registro&&<span>Conciliado em {dataBR(registro.data_extrato)} · </span>}
      <button type="button" disabled={busy} onClick={()=>{E('');A('');F({
        acao:registro?'desconciliar':'conciliar',movimento_id:m.id,data_extrato:m.data,valor:'',referencia:''
      });}}>{registro?'Desfazer':'Conciliar'}</button>
    </>;
  }
  const saldoRegistrado=conta?saldoConta(conta):null;
  const diferencaExtrato=saldoRegistrado!==null&&saldoExtrato.trim()&&Number.isFinite(Number(saldoExtrato))?cent(Number(saldoExtrato))-saldoRegistrado:null;
  const movimentoSelecionado=extrato.find(m=>m.id===form?.movimento_id);

  if(form?.acao==='destino_pdv'){
    const voltar=()=>{F(null);E('');};
    const camposDestino=[
      {chave:'banco_id',rotulo:'Pix'},
      ...(destinosSeparados?[{chave:'banco_cartao_id',rotulo:destinosPorModalidade?'Cartão de crédito':'Crédito e débito'}]:[]),
      ...(destinosPorModalidade?[{chave:'banco_debito_id',rotulo:'Cartão de débito'}]:[])
    ];
    const contasDisponiveis=contasDestino.filter(c=>c.data_inicial<=hoje());
    return <div className="ev-caixa-modal-fundo">
      <section role="dialog" aria-modal="true" aria-labelledby="ev-destinos-pdv-titulo" className="ev-caixa-modal" style={{width:'min(850px, 100%)'}}>
        <CabecalhoModalCaixa atalhoEsc id="ev-destinos-pdv-titulo" titulo="Destino do PDV" fechar={voltar} desabilitado={busy}/>
        <form onSubmit={e=>{e.preventDefault();void salvar();}} style={{minHeight:0,display:'flex',flexDirection:'column'}}>
          <div className="ev-caixa-modal-corpo" style={{display:'grid',gap:14}}>
            <fieldset disabled={busy} className="ev-destinos-pdv-contas">
              {camposDestino.map(({chave,rotulo})=><label key={chave}>{rotulo}
                <select value={form.banco_id?form[chave]||'':''} required={chave!=='banco_id'&&!!form.banco_id}
                  disabled={chave!=='banco_id'&&!form.banco_id} onChange={e=>{
                    const conta=e.target.value;
                    F(chave==='banco_id'?{...form,banco_id:conta,
                      ...(destinosSeparados?{banco_cartao_id:form.banco_cartao_id||conta}:{}),
                      ...(destinosPorModalidade?{banco_debito_id:form.banco_debito_id||conta}:{})}
                      :{...form,[chave]:conta});
                  }}>
                  <option value="">{chave==='banco_id'?'Sem vínculo automático':'Selecione a conta'}</option>
                  {contasDisponiveis.map(c=><option key={c.id} value={c.id}>{c.nome}{c.conta?' · '+c.conta:''}</option>)}
                </select>
              </label>)}
            </fieldset>
            {!destinosPorModalidade&&<p>Para escolher os três destinos, aplique o SQL Financeiro - Destinos do PDV por modalidade.</p>}
            {cartoesAutomaticos!==null&&<label>
              <input type="checkbox" disabled={busy||!form.banco_id} checked={!!form.banco_id&&form.cartoes_automaticos==='1'}
                onChange={e=>F({...form,cartoes_automaticos:e.target.checked?'1':'0'})}/>
              {' '}Programar créditos de cartão no fechamento aprovado
            </label>}
            {erro&&<p role="alert" style={{color:'#a12626'}}>{erro}</p>}
          </div>
          <footer className="ev-caixa-modal-rodape" style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button type="button" className="ev-caixa-modal-secundario ev-saida-dinheiro" onClick={voltar} disabled={busy}>Voltar</button>
            <button type="submit" className="ev-caixa-modal-principal" disabled={busy}>{busy?'Salvando…':'Salvar destinos'}</button>
          </footer>
        </form>
      </section>
      <style jsx>{`
        .ev-destinos-pdv-contas{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:14px;border:0;margin:0;padding:0;min-width:0}
        .ev-destinos-pdv-contas label{display:grid;gap:6px;font-weight:700;min-width:0}
        .ev-destinos-pdv-contas select{width:100%;border:1px solid #becde4;border-radius:8px;background:#fff;color:#10264c;padding:5px 9px;font:inherit}
      `}</style>
    </div>;
  }

  return <div className="ev-bank-overlay ev-caixa-modal-fundo"><section className={`ev-bank ev-caixa-modal${cadastro?" ev-bank-cadastro":""}`} role="dialog" aria-modal="true" aria-labelledby="ev-bancos-titulo">
    <CabecalhoModalCaixa atalhoEsc id="ev-bancos-titulo" titulo={conciliacao?'Conciliação - Movimentação de caixa':cadastro?'Cadastro de bancos e contas':'Saldos bancários'} fechar={fechar} desabilitado={busy}/>
    <main>
      {erro&&<p role="alert" className="ev-error">{erro}</p>}
      {aviso&&<p role="status" className="ev-bank-aviso">{aviso}</p>}
      {!conciliacao&&!cadastro&&<div className="ev-bank-actions ev-bank-topo">
        <label>Data do extrato <input type="date" max={hoje()} value={data} disabled={!!form||busy} onChange={e=>{if(e.target.value){A('');E('');L(true);SE('');D(e.target.value);}}}/></label>
        <button type="button" disabled={busy||!!form||carregando} onClick={recarregar}>Atualizar</button>
        {!carregando&&(!erro||contas.length>0)&&<div className="ev-bank-consolidado">
          <span>Saldo consolidado</span>
          <strong>{exibirSaldo(consolidado)}</strong>
        </div>}
      </div>}
      {carregando?<p role="status">{cadastro?'Carregando bancos e contas…':'Consultando saldos…'}</p>:!conciliacao&&(!erro||contas.length>0)?<div className="ev-bank-cards">
        {contas.map(c=><button type="button" key={c.id} data-tipo={c.tipo} data-ativo={c.ativo} aria-pressed={selecionada===c.id} disabled={!!form||busy}
          title={[c.nome,c.conta,!c.ativo?'Inativa':null].filter(Boolean).join(' · ')} onClick={()=>{S(c.id);SE('');}}>
          <span className="ev-bank-card-nome">{c.nome}</span>
          {selecionada===c.id&&<svg className="ev-bank-card-check" aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none">
            <path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>}
          <span className="ev-bank-card-conta">{cadastro?(c.ativo?'Ativa':'Inativa'):[c.conta||(c.tipo==='caixa físico'?'Dinheiro':''),!c.ativo?'Inativa':''].filter(Boolean).join(' · ')}</span>
          {cadastro?<span className="ev-bank-card-status">{c.tipo==='caixa físico'?'Caixa físico':c.tipo}</span>:<strong>{exibirSaldo(saldoConta(c))}</strong>}
        </button>)}
        {!cadastro&&!caixaPrincipal&&<article className="ev-bank-total">
          <span className="ev-bank-card-nome">Caixa da loja</span>
          <span className="ev-bank-card-conta">Dinheiro</span>
          <strong>{exibirSaldo(saldoDinheiro)}</strong>
        </article>}
      </div>:null}
      {cadastro&&!carregando&&!erro&&!contas.length&&<p>Nenhum banco ou conta cadastrado. Use “Nova conta” para começar.</p>}
      {!cadastro&&!carregando&&dinheiroLivro?.pendencias.length ? <p role="status">Saldo em dinheiro parcial. Há fechamentos pendentes de conferência.</p> : null}
      {!cadastro&&!carregando&&dinheiroLivro===null&&<p role="status">Saldo do Livro de Caixa indisponível. Atualize para tentar novamente.</p>}
      {!cadastro&&!carregando&&caixaSelecionado&&conta?.id===caixaPrincipal?.id&&entradasDinheiro!==null&&<p>
        Dinheiro dos fechamentos aprovados · {moeda(entradasDinheiro)}. Saldo inicial e movimentações do caixa · {moeda(saldoPorConta.get(conta.id)||0)}.
      </p>}
      {conciliacao&&!form&&<fieldset className="ev-bank-fields ev-bank-filtros" aria-label="Filtrar lançamentos" disabled={busy}>
        <label>Conta<select value={selecionada} onChange={e=>{S(e.target.value);SE('');}}>{!contas.length&&<option value="">Selecione</option>}{contas.map(c=><option key={c.id} value={c.id}>{c.nome}{c.conta?' · '+c.conta:''}</option>)}</select></label>
        <label>Data inicial<input type="date" max={data} value={inicioPeriodo} onChange={e=>{if(e.target.value&&e.target.value<=data&&e.target.value!==inicioExtrato){E('');L(true);setInicioExtrato(e.target.value);}}}/></label>
        <label>Data final<input type="date" min={inicioExtrato||undefined} max={hoje()} value={data} onChange={e=>{if(e.target.value&&(!inicioExtrato||e.target.value>=inicioExtrato)){E('');L(true);SE('');D(e.target.value);}}}/></label>
        <label>Tipo<select value={tipoMovimento} onChange={e=>setTipoMovimento(e.target.value)}><option value="">Entradas e saídas</option><option value="entrada">Entradas</option><option value="saida">Saídas</option></select></label>
        {conciliacaoDisponivel&&<label>Situação<select value={estadoConciliacao} onChange={e=>setEstadoConciliacao(e.target.value)}><option value="">Todas</option><option value="conciliado">Conciliados</option><option value="pendente">A conferir</option></select></label>}
        <label>Descrição<input value={buscaMovimento} placeholder="Pesquisar lançamento" onChange={e=>setBuscaMovimento(e.target.value)}/></label>
        <div className="ev-bank-actions"><button type="button" disabled={carregando} onClick={recarregar}>Atualizar</button><button type="button" className="ev-bank-secundario" onClick={()=>{setTipoMovimento('');setEstadoConciliacao('');setBuscaMovimento('');if(inicioExtrato!==hoje().slice(0,8)+'01'||data!==hoje()){E('');L(true);SE('');setInicioExtrato(hoje().slice(0,8)+'01');D(hoje());}}}>Limpar filtros</button></div>
      </fieldset>}
      {!conciliacao&&<div className="ev-bank-actions">
        {cadastro&&<>
        <button type="button" disabled={busy||!!form} onClick={()=>{E('');A('');F({acao:'novo',data_inicial:hoje(),saldo_inicial:'0',tipo:'corrente'});}}>Nova conta</button>
        <button type="button" disabled={!conta||busy||!!form||!pdvDisponivel} onClick={()=>{
          if(!conta)return;
          const [agencia,agencia_digito]=extrairDigito(conta.agencia||'');
          const [numero,conta_digito]=extrairDigito(conta.conta||'');
          F({acao:'editar',banco_id:conta.id,nome:conta.nome,agencia,agencia_digito,conta:numero,conta_digito,tipo:conta.tipo});
        }}>Editar conta</button>
        </>}
        {!cadastro&&<>
        <button type="button" disabled={!contas.some(c=>c.ativo&&c.tipo!=='caixa físico')||busy||!!form||!pdvDisponivel} onClick={()=>{E('');F({acao:'destino_pdv',banco_id:destinoPdv,...(destinosSeparados?{banco_cartao_id:destinoCartoes||destinoPdv}:{}),...(destinosPorModalidade?{banco_debito_id:destinoDebito||destinoCartoes||destinoPdv}:{}),cartoes_automaticos:cartoesAutomaticos?'1':'0'});}}>Destino do PDV</button>
        {Object.entries(acoes).map(([acao,nome])=><button type="button" key={acao} className={acao==="entrada"?undefined:"ev-saida-dinheiro"} disabled={!conta?.ativo||carregando||!!form||busy||(acao==='transferencia'&&!contas.some(c=>c.ativo&&c.id!==selecionada))} onClick={()=>{E('');A('');F({acao,banco_id:selecionada,data,valor:'',descricao:''});}}>{nome}</button>)}
        </>}
      </div>}
      {form?<form onSubmit={e=>{e.preventDefault();void salvar();}}>
        <h3>{form.acao==='novo'?'Nova conta':form.acao==='editar'?'Editar conta':form.acao==='confirmar_repasse_pdv'?'Confirmar repasse da operadora':form.acao==='conciliar'?'Conciliar movimento':form.acao==='desconciliar'?'Desfazer conciliação':acoes[form.acao as keyof typeof acoes]+' · '+conta?.nome}</h3>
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
          }}/></label>{campo('data_inicial','Data inicial','date')}</>}<label>Tipo<select value={form.tipo} onChange={e=>F({...form,tipo:e.target.value})}>{['caixa físico','corrente','digital','poupança'].map(t=><option key={t}>{t}</option>)}</select></label></>:form.acao==='confirmar_repasse_pdv'?<>{campo('data','Data do crédito','date')}<label>Valor líquido creditado<NumericInput decimalSeparator="." inputMode="decimal" required value={form.valor} onChange={e=>F({...form,valor:e.target.value})}/></label>{campo('referencia','Referência (opcional)')}</>:<>
          {campo('data','Data','date')}{campo('descricao','Descrição')}{campo('valor','Valor','number')}
          {form.acao==='transferencia'&&<label>Destino<select required value={form.destino||''} onChange={e=>F({...form,destino:e.target.value})}><option value="">Selecione</option>{contas.filter(c=>c.id!==selecionada&&c.ativo).map(c=><option key={c.id} value={c.id}>{c.nome} {c.conta}</option>)}</select></label>}
        </>}
        </fieldset>
        <div className="ev-bank-form-acoes"><button className="ev-bank-secundario" type="button" disabled={busy} onClick={()=>{F(null);E('');}}>Voltar</button><button className={form.acao==='saida'||form.acao==='transferencia'?'ev-saida-dinheiro':undefined} disabled={busy}>{busy?'Salvando…':form.acao==='saida'?'Confirmar saída':form.acao==='transferencia'?'Confirmar transferência':'Confirmar'}</button></div>
      </form>:cadastro?null:<div>
        {!conciliacao&&pdvDisponivel&&<p><strong>Recebimentos do PDV</strong> · Pix: {contaPdv?.nome||'Sem conta vinculada'} · Crédito: {contaCartoes?.nome||'Sem conta vinculada'} · Débito: {contaDebito?.nome||'Sem conta vinculada'}. {cartoesAutomaticos?'Cartões do fechamento aprovado entram na data programada e ficam disponíveis para conferência no extrato.':'Ative os cartões automáticos em Destino do PDV.'}</p>}
        {!carregando&&!pdvDisponivel&&<p>Para editar contas e configurar os recebimentos do PDV, aplique a migração Contas bancárias e recebimentos do PDV.</p>}
        {conta&&!caixaSelecionado&&!carregando&&<section className="ev-bank-conciliacao" aria-label="Conciliação bancária">
          <h3>Conciliação bancária</h3>
          {conciliacaoDisponivel?<div className="ev-bank-actions">
           <span>{conciliados} conciliado(s) · {movimentosPeriodo.length-conciliados} a conferir no período</span>
           <label>Saldo final do extrato (R$) <NumericInput permitirNegativo decimalSeparator="." inputMode="decimal" value={saldoExtrato} onChange={e=>SE(e.target.value)}/></label>
           {diferencaExtrato!==null&&<strong role="status">{diferencaExtrato===0?'Saldo confere':'Diferença entre extrato e sistema: '+moeda(diferencaExtrato)}</strong>}
          </div>:<p>Aplique a migração Financeiro - Conciliação bancária e correção de baixa para conferir os movimentos.</p>}
        </section>}
        {conciliacao?<section aria-label="Extrato bancário">
        <h3>{caixaSelecionado?"Movimentação em dinheiro":"Extrato bancário"}{conta?' · '+conta.nome:''}</h3>
        {!carregando&&!erro&&historicoAnteriorIncompleto&&!caixaSelecionado&&<p role="status">
          Saldo inicial registrado em {dataBR(conta!.data_inicial)}. Antes dessa data, o extrato mostra somente os lançamentos cadastrados no Evolux.
        </p>}
        {!carregando&&!erro&&conta&&<div className="ev-bank-statement">
          <table><thead><tr><th scope="col">Data</th><th scope="col">Lançamento</th><th scope="col">Entrada</th><th scope="col">Saída</th><th scope="col">Saldo</th>{podeConciliar&&<th scope="col">Conciliação</th>}</tr></thead>
            <tbody><tr><td>{dataBR(inicioPeriodo)}</td><th scope="row">Saldo anterior</th><td>—</td><td>—</td><td>{caixaSelecionado||historicoAnteriorIncompleto?'—':moeda(saldoAbertura)}</td>{podeConciliar&&<td/>}</tr>
            {linhasVisiveis.map(m=><tr key={m.id}><td>{dataBR(m.data)}</td><td>{m.descricao}</td>
              <td className="ev-bank-credito">{cent(m.valor)>0?moeda(cent(m.valor)):'—'}</td>
              <td className="ev-bank-debito">{cent(m.valor)<0?moeda(-cent(m.valor)):'—'}</td>
              <td>{caixaSelecionado?'—':moeda(m.saldo)}</td>{podeConciliar&&<td>{!m.saldoInicial&&acaoConciliar(m)}</td>}
            </tr>)}</tbody>
            <tfoot><tr><td>{dataBR(data)}</td><th scope="row">Saldo final</th><td>—</td><td>—</td><td>{caixaSelecionado?exibirSaldo(saldoConta(conta)):moeda(saldoDoExtrato)}</td>{podeConciliar&&<td/>}</tr></tfoot>
          </table>
          {!linhasVisiveis.length&&<p>Nenhum lançamento para os filtros selecionados.</p>}
        </div>}
      </section>:<div>
        <h3>Extrato de {dataBR(data)}{conta?' · '+conta.nome:''}</h3>
        {!carregando&&(extrato.length?<table><thead><tr><th>Descrição</th><th>Origem</th><th>Valor</th>{podeConciliar&&<th>Conciliação</th>}</tr></thead>
         <tbody>{extrato.map(m=><tr key={m.id}><td>{m.descricao}</td><td>{m.boleto_id?'Contas a pagar':'Movimentação bancária'}</td>
          <td className={cent(m.valor)<0?'ev-bank-debito':'ev-bank-credito'}>{moeda(cent(m.valor))}</td>
          {podeConciliar&&<td>{acaoConciliar(m)}</td>}
         </tr>)}</tbody></table>:<p>{conta?'Nenhuma movimentação para os filtros selecionados.':'Cadastre uma conta para registrar movimentações.'}</p>)}
        </div>}
        {pdvDisponivel&&conta&&!caixaSelecionado&&<section className="ev-bank-recebiveis">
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
    .ev-bank-topo .ev-bank-consolidado{display:grid;gap:2px;margin-inline-start:auto;text-align:right;line-height:1.2}
    .ev-bank-consolidado span{font-size:13px;color:#4a607d}
    .ev-bank-consolidado strong{font-size:clamp(19px,2vw,24px);font-variant-numeric:tabular-nums}
    .ev-bank-cards button[aria-pressed=true]{position:relative;background:#102f63;color:#fff;border-color:#102f63}
    .ev-bank-cards button[aria-pressed=true] .ev-bank-card-nome{padding-inline-end:20px}
    .ev-bank-cards button[aria-pressed=true] .ev-bank-card-conta{color:#d8e6fc}
    .ev-bank-cards button[aria-pressed=true] .ev-bank-card-status{color:#d8e6fc}
    .ev-bank-card-check{position:absolute;inset:13px 12px auto auto;color:#d8e6fc}
    .ev-bank-cards{grid-template-columns:repeat(auto-fit,minmax(min(100%,168px),1fr))}
    .ev-bank-cards :is(button,article){display:grid;grid-template-rows:2.5em 1.25em auto;gap:4px;min-width:0;align-items:start;line-height:1.25}
    .ev-bank-card-nome{font-weight:700;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
    .ev-bank-card-conta{font-size:13px;color:#4a607d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ev-bank-card-status{font-size:14px;font-weight:700;color:#17643a;text-transform:capitalize}
    .ev-bank-cards button:not([aria-pressed=true]){border-top:4px solid #1765d5}
    .ev-bank-cards button[data-tipo="caixa físico"]:not([aria-pressed=true]){border-top-color:#d88900;background:#fff8e7}
    .ev-bank-cards button[data-tipo="poupança"]:not([aria-pressed=true]){border-top-color:#087b42;background:#eef9f2}
    .ev-bank-cards button[data-tipo="digital"]:not([aria-pressed=true]){border-top-color:#7545c7;background:#f6f1ff}
    .ev-bank-cards button[data-ativo="false"]:not([aria-pressed=true]){border-top-color:#b42318;background:#fff1ef}
    .ev-bank-cards strong{margin:4px 0 0;font-size:clamp(17px,1.9vw,22px);line-height:1.2;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
    .ev-bank-cadastro .ev-bank-actions:last-child{margin-bottom:0}
    .ev-bank-aviso{margin:0 0 12px;padding:9px 12px;background:#e7f5ec;color:#155e35;border-radius:8px}
    .ev-bank-identificador{display:grid;grid-template-columns:minmax(0,1fr) 58px;gap:8px}.ev-bank-fields label{display:grid;gap:5px;min-width:0}.ev-bank input,.ev-bank select{min-width:0;padding:8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;color:#10264c}
    .ev-bank-actions,.ev-bank-form-acoes{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:16px}
    .ev-bank-table,.ev-bank table{width:100%;border-collapse:collapse}.ev-bank th,.ev-bank td{text-align:left;padding:10px;border-bottom:1px solid #dbe4ef}
    .ev-bank th:last-child,.ev-bank td:last-child{text-align:right}.ev-bank-debito{color:#b91c1c}.ev-bank-credito{color:#087843}
    .ev-bank-rodape{display:flex;justify-content:flex-end;padding:12px 18px;border-top:1px solid #dbe4ef}
  `}</style></div>;
}
