'use client';
import {fetchGuia} from "@/lib/sessao-guia-client";
import {mascaraCNPJ} from "@/lib/mascaras";
import NumericInput from "../NumericInput";
import CabecalhoModalCaixa from "../pdv/CabecalhoModalCaixa";

import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
type Fornecedor={id:string;razao_social:string;nome_fantasia:string|null;cnpj:string|null};
const normalizarFornecedor=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
type Categoria={id:string;nome:string;ativo:boolean};
type Baixa={id:string;boleto_id:string;origem:'caixa'|'correspondente'|'pagamento_anterior';banco_id?:string;correspondente?:string;referencia?:string;valor:number;caixa_turno_id?:string};
type Repasse={id:string;baixa_id:string;data:string;valor:number;referencia?:string;caixa_turno_id?:string;banco_id?:string;estornado_em?:string};
type Caixa={id:string;numero:number;operador:string};
type B={banco_id?:string;categoria_id?:string;id:string;descricao:string;fornecedor:string;documento:string;linha_digitavel:string;parcela:string;emissao:string;observacoes:string;valor:number;vencimento:string;situacao:string;pago_em:string;forma_pagamento:string;valor_pago:number;juros?:number;multa?:number;desconto?:number};
const hoje=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});const brl=(v:number)=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});const prazo=()=>{const d=new Date(hoje()+'T12:00:00');d.setDate(d.getDate()+3);return d.toLocaleDateString('sv-SE')};
const status=(b:B)=>b.situacao!=='pendente'?b.situacao:b.vencimento<hoje()?'vencido':b.vencimento===hoje()?'vence hoje':b.vencimento<=prazo()?'próximos 3 dias':'a vencer';
export type FiltroInicialBoletos="todos"|"pendente"|"vencido"|"alertas"|"vence hoje";
export default function Boletos({fechar,token,filtroInicial="todos",iniciarNovo=false,abas}:{
 fechar:()=>void;token:()=>Promise<string>;filtroInicial?:FiltroInicialBoletos;iniciarNovo?:boolean;abas?:React.ReactNode;
}){
 const [categorias,Cat]=useState<Categoria[]>([]),[categoriaFiltro,CF]=useState("");
 const [contas,C]=useState<{id:string;nome:string;conta:string;ativo:boolean;tipo:string}[]>([]);
 const [baixas,BB]=useState<Baixa[]>([]),[repasses,RP]=useState<Repasse[]>([]),[caixas,CX]=useState<Caixa[]>([]);
 const [disponivel,DS]=useState<boolean|null>(null),[aviso,AV]=useState('');
 const [rows,R]=useState<B[]>([]),[filtro,F]=useState<string>(filtroInicial),[busca,S]=useState(''),[inicio,I]=useState(''),[fim,T]=useState(''),[erro,E]=useState(''),[busy,Q]=useState(false),[form,A]=useState<Record<string,string>|null>(()=>iniciarNovo?{acao:"novo",categoria_id:"",fornecedor:"",documento:"",linha_digitavel:"",parcela:"",emissao:hoje(),vencimento:hoje(),valor:""}:null);
 const [buscaFornecedor,SF]=useState('');
 const [fornecedores,FF]=useState<Fornecedor[]|null>(null);
 const [lupaAberta,LF]=useState(false),[erroFornecedor,EF]=useState('');
 const [sugestoesAbertas,SAF]=useState(false);
 const [fornecedorSelecionado,setFornecedorSelecionado]=useState("");
 function abrirLupa(){SAF(false);SF('');EF('');FF(null);LF(true);}
 const [consultandoFornecedor,CFN]=useState(false);
 async function pesquisarFornecedor(termo:string){
  SF(termo);
  if(!termo.trim()||fornecedores!==null||consultandoFornecedor)return;
  CFN(true);EF('');
  try{
   const r=await fetchGuia('/api/boletos?fornecedores=1',{headers:{Authorization:'Bearer '+await token()},cache:'no-store'});
   const d=await r.json();
   if(!r.ok||!Array.isArray(d.fornecedores))throw Error(d.error||'Não foi possível carregar fornecedores.');
   FF(d.fornecedores);
  }catch(e){EF(e instanceof Error?e.message:'Falha na busca de fornecedores.');}
  finally{CFN(false);}
 }
 const termoFornecedor=normalizarFornecedor(buscaFornecedor);
 const digitosFornecedor=termoFornecedor.replace(/\D/g,'');
 const resultadosFornecedor=termoFornecedor?(fornecedores||[]).filter(f=>
  [f.razao_social,f.nome_fantasia||''].some(n=>normalizarFornecedor(n).includes(termoFornecedor))||
  (/^[\d./\s-]+$/.test(termoFornecedor)&&digitosFornecedor&&f.cnpj?.replace(/\D/g,'').includes(digitosFornecedor))
 ).slice(0,20):[];
 function selecionarFornecedor(f:Fornecedor){
  A(atual=>atual?{...atual,fornecedor:f.razao_social}:atual);
  setFornecedorSelecionado(f.razao_social);
  SAF(false);LF(false);SF('');
  requestAnimationFrame(()=>{
   const documento=cadastroForm.current?.elements.namedItem("documento");
   if(documento instanceof HTMLInputElement)documento.focus();
  });
 }
 function navegarFornecedores(e:React.KeyboardEvent<HTMLInputElement>,lista:string){
  if(!resultadosFornecedor.length||consultandoFornecedor||erroFornecedor)return;
  if(e.key==='ArrowDown'){
   e.preventDefault();
   document.querySelector<HTMLButtonElement>(`#${lista} button`)?.focus();
  }else if(e.key==='Enter'){
   e.preventDefault();
   selecionarFornecedor(resultadosFornecedor[0]);
  }
 }
 function opcoesFornecedores(){
  if(erroFornecedor)return <small role="alert">{erroFornecedor}</small>;
  if(consultandoFornecedor)return <small role="status">Consultando fornecedores…</small>;
  if(!resultadosFornecedor.length)return <small>Nenhum fornecedor encontrado.</small>;
  return <div className="ev-bol-fornecedor-opcoes">{resultadosFornecedor.map(f=>
   <button key={f.id} type="button" className="ev-bol-fornecedor-opcao" onClick={()=>selecionarFornecedor(f)}
    onKeyDown={e=>{
     if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
     e.preventDefault();
     const vizinho=e.key==='ArrowDown'?e.currentTarget.nextElementSibling:e.currentTarget.previousElementSibling;
     if(vizinho instanceof HTMLButtonElement)vizinho.focus();
    }}>
    <strong>{f.razao_social}</strong><small>{[f.nome_fantasia,f.cnpj?mascaraCNPJ(f.cnpj):''].filter(Boolean).join(' · ')}</small>
   </button>)}</div>;
 }
 async function carregar(){try{const r=await fetchGuia('/api/boletos',{headers:{Authorization:'Bearer '+await token()},cache:'no-store'});const j=await r.json();if(!r.ok)throw Error(j.error);R(j.rows);Cat(j.categorias||[]);BB(j.baixas||[]);RP(j.repasses||[]);CX(j.caixas||[]);DS(j.disponivel===true);}catch(e){E(String(e));}}
 useEffect(()=>{void carregar();void (async()=>{try{const r=await fetchGuia("/api/bancos",{headers:{Authorization:"Bearer "+await token()}});const j=await r.json();if(!r.ok)throw Error(j.error);C(j.contas);}catch(e){E(String(e));}})();},[]);
 const cadastroFormId=useId();
 const cadastroForm=useRef<HTMLFormElement>(null);
 useEffect(()=>{
  const atalho=(e:KeyboardEvent)=>{
   if(e.key==='F12'&&cadastroForm.current&&!lupaAberta){
    e.preventDefault();e.stopImmediatePropagation();
    if(!busy&&!e.repeat)cadastroForm.current.requestSubmit();
   }
   if(e.key==='Escape'){
    e.preventDefault();e.stopImmediatePropagation();
    if(busy)return;
    if(lupaAberta)LF(false);
    else if(sugestoesAbertas)SAF(false);
    else if(form?.acao==='baixar'||form?.acao==='repassar'){A(null);E('');}
    else fechar();
   }
  };
  window.addEventListener('keydown',atalho,true);
  return ()=>window.removeEventListener('keydown',atalho,true);
 },[form,fechar,busy,lupaAberta,sugestoesAbertas]);

 async function salvar(d:Record<string,string>){if(busy)return;Q(true);E('');AV('');try{const r=await fetchGuia('/api/boletos',{method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},body:JSON.stringify(d.acao==='corrigir_baixa'?{...d,baixa_conferida:JSON.parse(d.baixa_conferida)}:d)});const j=await r.json();if(!r.ok)throw Error(j.error);if(d.acao!=='estornar_repasse')A(null);await carregar();AV(({baixar:'Baixa registrada.',corrigir_baixa:'Baixa corrigida. O histórico foi preservado.',repassar:'Repasse registrado.',estornar:'Baixa estornada.',estornar_repasse:'Repasse estornado.'} as Record<string,string>)[d.acao]||'Conta atualizada.');}catch(e){E(String(e));}finally{Q(false);}}
 const novo=()=>{setFornecedorSelecionado('');A({acao:'novo',categoria_id:'',fornecedor:'',documento:'',linha_digitavel:'',parcela:'',emissao:hoje(),vencimento:hoje(),valor:''});};const total=(fn:(b:B)=>boolean,pago=false)=>rows.filter(fn).reduce((s,b)=>s+Number(pago?b.valor_pago:b.valor),0);
 const cent=(n:unknown)=>Math.round(Number(n||0)*100);
 const baixaPorConta=new Map(baixas.map(b=>[b.boleto_id,b]));
 const repassesPorBaixa=new Map<string,Repasse[]>();
 for(const r of repasses){const lista=repassesPorBaixa.get(r.baixa_id)||[];lista.push(r);repassesPorBaixa.set(r.baixa_id,lista);}
 const saldo=(b:Baixa)=>Math.max(0,cent(b.valor)-(repassesPorBaixa.get(b.id)||[]).reduce((s,r)=>s+(r.estornado_em?0:cent(r.valor)),0));
 const conta=form?rows.find(b=>b.id===form.id):undefined;
 const baixa=conta?baixaPorConta.get(conta.id):undefined;
 const pagamento=form&&(form.acao==='baixar'||form.acao==='repassar')?form:null;
 const cadastroAberto=!!form&&!pagamento;
 const corrigindo=pagamento?.corrigir==='1';
 const origemRotulo=(b:B)=>{
  const reg=baixaPorConta.get(b.id);
  if(reg?.origem==='caixa')return 'Dinheiro do caixa';
  if(reg?.origem==='correspondente')return reg.correspondente;
  if(reg?.origem==='pagamento_anterior')return (reg.banco_id?(contas.find(c=>c.id===reg.banco_id)?.nome||'Conta bancária'):'Dinheiro da loja')+' · Pagamento anterior';
  const banco=contas.find(c=>c.id===b.banco_id);
  return banco?.tipo==='caixa físico'?'Dinheiro da loja':banco?.nome;
 };
 const brData=(d:string)=>d?.slice(0,10).split('-').reverse().join('/');
 const abrirPagamento=(b:B,acao:'baixar'|'repassar')=>{
  E('');AV('');
  A(acao==='baixar'?{acao,id:b.id,valor:String(b.valor),pago_em:hoje(),juros:'0',multa:'0',desconto:'0',forma_pagamento:'',origem:''}:
    {acao,id:b.id,data:hoje(),valor_repasse:'',origem:'',chave:crypto.randomUUID()});
 };
 const abrirCorrecao=(b:B)=>{
  const registro=baixaPorConta.get(b.id);
  E('');AV('');
  A({acao:'baixar',corrigir:'1',id:b.id,pago_em:b.pago_em,forma_pagamento:b.forma_pagamento,
   origem:registro?.origem||(b.banco_id?(contas.find(c=>c.id===b.banco_id)?.tipo==='caixa físico'?'dinheiro_loja':'banco'):''),
   banco_id:registro?.banco_id||b.banco_id||'',correspondente:registro?.correspondente||'',referencia:registro?.referencia||'',
   juros:String(b.juros??0),multa:String(b.multa??0),desconto:String(b.desconto??0),
   baixa_id:registro?.id||'',banco_anterior:b.banco_id||'',motivo_correcao:'',
   baixa_conferida:JSON.stringify({pago_em:b.pago_em,valor_pago:Number(b.valor_pago),forma_pagamento:b.forma_pagamento})});
 };
 const termo=busca.trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
 const mesAtual=hoje().slice(0,7);
 const pagoNoMes=(b:B)=>b.situacao==='pago'&&b.pago_em?.slice(0,7)===mesAtual;
 const dataFiltro=(b:B)=>filtro==='pago_mes'?b.pago_em:b.vencimento;
 const saldoARepassar=(id:string)=>{const b=baixaPorConta.get(id);return b?.origem==='correspondente'?saldo(b)/100:0;};
 const cards=[
  ['pendente','Pendente',total(b=>b.situacao==='pendente')],
  ['vencido','Vencido',total(b=>status(b)==='vencido')],
  ['vence hoje','Vence hoje',total(b=>status(b)==='vence hoje')],
  ['pago_mes','Pago no mês',total(pagoNoMes,true)],
 ] as const;
 function filtrarCard(id:string){
  S('');CF('');I('');T('');
  F(filtro===id?filtroInicial:id);
 }
 const pesquisaObrigatoria=filtro==='todos';
 const vis=rows.filter(b=>(filtro==='todos'||(filtro==='correspondente'?saldoARepassar(b.id)>0:filtro==='pago_mes'?pagoNoMes(b):filtro==='alertas'?b.situacao==='pendente'&&b.vencimento<=prazo():filtro==='pendente'?b.situacao==='pendente':status(b)===filtro))&&(!categoriaFiltro||b.categoria_id===categoriaFiltro)&&(!inicio||dataFiltro(b)>=inicio)&&(!fim||dataFiltro(b)<=fim)&&(!pesquisaObrigatoria||!!termo)&&[b.fornecedor,b.documento].some(valor=>String(valor||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().includes(termo))).sort((a,b)=>a.vencimento.localeCompare(b.vencimento)||a.id.localeCompare(b.id));
 return <div className="ev-bol-overlay"><section className="ev-bol ev-caixa-modal" inert={!!pagamento||lupaAberta} role="dialog" aria-modal={!pagamento&&!lupaAberta} aria-labelledby="ev-bol-titulo"><CabecalhoModalCaixa atalhoEsc id="ev-bol-titulo" titulo={abas?"Contas a pagar e a receber":"Contas a pagar"} fechar={fechar} desabilitado={busy}/>{!cadastroAberto&&abas}<main>{!cadastroAberto&&<><div className="ev-bol-cards">{cards.map(([id,titulo,valor])=><button key={id} type="button" aria-pressed={filtro===id} disabled={busy||!!form} onClick={()=>filtrarCard(id)}><small>{titulo}</small><strong>{brl(valor)}</strong></button>)}</div><div className="ev-bol-bar"><input placeholder="Número da nota ou nome do fornecedor" aria-label="Número da nota ou nome do fornecedor" value={busca} onChange={e=>S(e.target.value)}/><select value={filtro} onChange={e=>F(e.target.value)}>{['todos','alertas','pendente','vencido','vence hoje','próximos 3 dias','a vencer','pago','pago_mes','correspondente','cancelado'].map(x=><option key={x} value={x}>{x==='todos'?'Todas as situações':x==='pago_mes'?'Pago no mês':x==='correspondente'?'Correspondente em aberto':x.charAt(0).toUpperCase()+x.slice(1)}</option>)}</select><select value={categoriaFiltro} onChange={e=>CF(e.target.value)}><option value="">Todas as categorias</option>{categorias.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select><label>De <input type="date" value={inicio} onChange={e=>I(e.target.value)}/></label><label>Até <input type="date" value={fim} onChange={e=>T(e.target.value)}/></label><button className="ev-bol-refresh" onClick={()=>void carregar()}>Atualizar</button><button onClick={novo}>+ Novo lançamento</button></div></>}{!pagamento&&erro&&<p role="alert" style={{color:'#b91c1c'}}>{erro}</p>}{!pagamento&&!cadastroAberto&&aviso&&<p role="status" className="ev-bol-sucesso">{aviso}</p>}{!cadastroAberto&&disponivel===false&&<p role="status" className="ev-bol-card-alerta">Aplique no Supabase a migração Baixas em caixa e correspondentes para registrar pagamentos.</p>}{form&&!pagamento?<form ref={cadastroForm} id={cadastroFormId} onSubmit={e=>{e.preventDefault();if(busy)return;LF(false);SAF(false);void salvar(form)}}><h3>{form.acao==='editar'?'Editar conta a pagar':'Cadastro de conta a pagar'}</h3><div className="ev-bol-fields"><label>Categoria<select autoFocus required value={form.categoria_id||""} onChange={e=>A({...form,categoria_id:e.target.value})}><option value="">Selecione</option>{categorias.filter(c=>c.ativo||c.id===form.categoria_id).map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
 <div style={{position:'relative',display:'grid',gap:5,alignContent:'start',minWidth:0}} onBlur={e=>{if(!e.relatedTarget||!e.currentTarget.contains(e.relatedTarget))SAF(false);}}>
  <label htmlFor="ev-bol-fornecedor-nome">Fornecedor</label>
  <div style={{display:'flex',alignItems:'stretch',gap:6}}>
   <input id="ev-bol-fornecedor-nome" required autoComplete="off" style={{flex:1,minWidth:0}}
    className={fornecedorSelecionado&&form.fornecedor===fornecedorSelecionado?'ev-bol-fornecedor-selecionado':undefined}
    aria-controls={sugestoesAbertas&&!lupaAberta&&termoFornecedor?'ev-bol-fornecedor-sugestoes':undefined}
    value={form.fornecedor||''} onChange={e=>{const texto=e.target.value;setFornecedorSelecionado('');A({...form,fornecedor:texto});SAF(!!texto.trim());void pesquisarFornecedor(texto);}}
    onKeyDown={e=>{if(sugestoesAbertas)navegarFornecedores(e,'ev-bol-fornecedor-sugestoes');}}/>
   <button type="button" aria-label="Pesquisar fornecedores cadastrados" title="Pesquisar fornecedores cadastrados" aria-expanded={lupaAberta} onClick={abrirLupa} style={{display:'grid',placeItems:'center',flex:'none'}}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg>
   </button>
  </div>
  {sugestoesAbertas&&!lupaAberta&&termoFornecedor&&<div id="ev-bol-fornecedor-sugestoes" role="group" aria-label="Fornecedores encontrados" style={{position:'absolute',zIndex:5,top:'calc(100% + 4px)',insetInline:0,display:'grid',gap:4,padding:6,border:'1px solid #bccfe6',borderRadius:8,background:'#fff',boxShadow:'0 8px 20px #10264c26'}}>{opcoesFornecedores()}</div>}
  {lupaAberta&&createPortal(<div className="ev-bol-overlay" style={{zIndex:3600}}><section className="ev-bol ev-caixa-modal" role="dialog" aria-modal="true" aria-labelledby="ev-bol-fornecedor-titulo" style={{maxWidth:640}}>
   <CabecalhoModalCaixa atalhoEsc id="ev-bol-fornecedor-titulo" titulo="Selecionar fornecedor" fechar={()=>LF(false)}/>
   <div className="ev-caixa-modal-corpo" style={{display:'grid',gap:8}}>
   <input autoFocus autoComplete="off" aria-label="Nome ou CNPJ do fornecedor" placeholder="Nome ou CNPJ" value={buscaFornecedor} onChange={e=>void pesquisarFornecedor(e.target.value)} onKeyDown={e=>navegarFornecedores(e,'ev-bol-fornecedor-lupa-opcoes')}/>
   {!termoFornecedor?<small>Digite um nome ou CNPJ.</small>:<div id="ev-bol-fornecedor-lupa-opcoes">{opcoesFornecedores()}</div>}
   </div><footer style={{display:'flex',justifyContent:'flex-end'}}><button type="button" onClick={()=>LF(false)}>Voltar</button></footer>
  </section></div>,document.body)}
 </div>{[['documento','Nota / documento','text'],['emissao','Emissão','date'],['vencimento','Vencimento','date'],['valor','Valor','number']].map(([campo,rotulo,tipo],indice,campos)=><label key={campo}>{rotulo}
  <NumericInput name={campo} numeric={tipo==="number"} decimalSeparator="." type={tipo}
    step={tipo==='number'?'0.01':undefined} min={tipo==='number'?0:undefined}
    required={['vencimento','valor'].includes(campo)} value={form[campo]||''}
    onChange={e=>A({...form,[campo]:e.target.value})}
    onKeyDown={tipo==='date'?e=>{
     if(e.key!=='Tab'||e.altKey||e.ctrlKey||e.metaKey)return;
     const proximo=campos[indice+(e.shiftKey?-1:1)]?.[0];
     const destino=proximo?e.currentTarget.form?.elements.namedItem(proximo):null;
     if(destino instanceof HTMLInputElement&&!destino.disabled){
      e.preventDefault();
      destino.focus();
     }
    }:undefined}/>
 </label>)}</div></form>:<div className="ev-bol-table"><table><thead><tr>{['Fornecedor','Documento / NF-e','Parcela','Categoria','Vencimento','Valor','Situação','Pagamento','Ações'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{vis.map(b=><tr key={b.id}><td title={b.fornecedor}>{b.fornecedor}</td><td title={b.descricao}>{b.documento||b.descricao}</td><td>{b.parcela||"—"}</td><td>{categorias.find(c=>c.id===b.categoria_id)?.nome||"Não classificada"}</td><td>{b.vencimento.split('-').reverse().join('/')}</td><td>{brl(b.valor)}</td><td style={{color:status(b)==='vencido'?'#b91c1c':status(b)==='pago'?'#15803d':status(b)==='vence hoje'||status(b)==='próximos 3 dias'?'#a16207':'#112c54'}}>{status(b)}</td><td>{b.pago_em?.split("-").reverse().join("/")} {b.forma_pagamento} {b.situacao==='pago'&&brl(b.valor_pago)}{origemRotulo(b)&&<div>{origemRotulo(b)}</div>}{baixaPorConta.get(b.id)?.origem==='correspondente'&&<strong>A repassar {brl(saldo(baixaPorConta.get(b.id)!)/100)}</strong>}</td><td><div className="ev-bol-actions">{b.situacao==='pendente'?<><button onClick={()=>A({acao:'editar',...Object.fromEntries(Object.entries(b).map(([k,v])=>[k,String(v??'')]))})}>Editar</button> <button className="ev-saida-dinheiro" disabled={busy||!disponivel} onClick={()=>abrirPagamento(b,'baixar')}>Dar baixa</button> <button disabled={busy} onClick={()=>{if(confirm('Cancelar conta?'))void salvar({acao:'cancelar',id:b.id})}}>Cancelar</button></>:b.situacao==='pago'?<>{baixaPorConta.get(b.id)?.origem!=='caixa'&&<button type="button" disabled={busy||!disponivel} onClick={()=>abrirCorrecao(b)}>Corrigir baixa</button>}{baixaPorConta.get(b.id)?.origem==='correspondente'&&<button type="button" className={saldo(baixaPorConta.get(b.id)!)?"ev-saida-dinheiro":undefined} disabled={busy||!disponivel} onClick={()=>abrirPagamento(b,'repassar')}>{saldo(baixaPorConta.get(b.id)!)?'Registrar repasse':'Ver repasses'}</button>}<button className="ev-bol-estornar" disabled={busy||!disponivel} onClick={()=>{if(confirm('Estornar a baixa registrada?'))void salvar({acao:'estornar',id:b.id})}}>Estornar</button></>:null}</div></td></tr>)}</tbody></table>{!vis.length&&<p>{pesquisaObrigatoria&&!termo?'Digite o número da nota ou o nome do fornecedor.':'Nenhuma conta encontrada.'}</p>}</div>}</main><footer>{!cadastroAberto&&<><span>{vis.length} registro(s)</span><strong>Total dos registros: {brl(vis.reduce((s,b)=>s+(filtro==='correspondente'?saldoARepassar(b.id):Number(filtro==='pago_mes'?b.valor_pago:b.valor)),0))}</strong></>}{cadastroAberto&&<div className="ev-bol-cadastro-acoes">
  <button type="button" className="ev-saida-dinheiro" disabled={busy} onClick={()=>{LF(false);SAF(false);A(null);E('');}}>Voltar</button>
  <button type="submit" form={cadastroFormId} aria-keyshortcuts="F12" disabled={busy} className="ev-bol-confirmar">{busy?'Salvando…':'Confirmar (F12)'}</button>
 </div>}</footer></section>{pagamento&&conta&&<div className="ev-bol-pag-overlay"><section className="ev-bol ev-bol-pag ev-caixa-modal" role="dialog" aria-modal="true" aria-labelledby="ev-bol-pag-titulo"><CabecalhoModalCaixa atalhoEsc id="ev-bol-pag-titulo" titulo={corrigindo?"Corrigir baixa":pagamento.acao==="baixar"?"Dar baixa na conta":"Repasses ao correspondente"} fechar={()=>{A(null);E("");}} desabilitado={busy}/><main><p className="ev-bol-pag-contexto"><strong>{conta.fornecedor}</strong> · {conta.descricao}</p>{erro&&<p role="alert" className="ev-bol-pag-erro">{erro}</p>}{aviso&&<p role="status" className="ev-bol-sucesso">{aviso}</p>}{baixa?.origem==='correspondente'&&<><div className="ev-bol-pag-resumo"><span>{baixa.correspondente}{baixa.referencia?' · '+baixa.referencia:''}</span><strong>Falta repassar {brl(saldo(baixa)/100)}</strong></div>{!!repassesPorBaixa.get(baixa.id)?.length&&<details><summary>Histórico de repasses</summary><ul className="ev-bol-repasses">{repassesPorBaixa.get(baixa.id)?.map(r=><li key={r.id}><span>{brData(r.data)} · {brl(r.valor)} · {r.caixa_turno_id?'Dinheiro do caixa':contas.find(c=>c.id===r.banco_id)?.nome||'Conta bancária'}{r.referencia?' · '+r.referencia:''}{r.estornado_em?' · Estornado':''}</span>{!r.estornado_em&&<button type="button" disabled={busy} onClick={()=>{if(confirm('Estornar este repasse e devolver o valor à origem registrada?'))void salvar({acao:'estornar_repasse',id:conta.id,chave:r.id});}}>Estornar repasse</button>}</li>)}</ul></details>}</>}{(pagamento.acao==='baixar'||(baixa&&saldo(baixa)>0))&&<form onSubmit={e=>{e.preventDefault();if(pagamento.acao==='repassar'&&(!baixa||cent(pagamento.valor_repasse)<=0||cent(pagamento.valor_repasse)>saldo(baixa))){E('Informe um valor de repasse até o saldo em aberto.');return;}void salvar(pagamento.acao==='baixar'?{...pagamento,acao:corrigindo?'corrigir_baixa':'baixar',juros:pagamento.juros||'0',multa:pagamento.multa||'0',desconto:pagamento.desconto||'0'}:pagamento);}}><fieldset disabled={busy} className="ev-bol-pag-fields"><label>Origem do pagamento<select autoFocus required value={pagamento.origem} onChange={e=>A({...pagamento,origem:e.target.value,banco_id:'',caixa_turno_id:'',[pagamento.acao==='baixar'?'pago_em':'data']:e.target.value==='caixa'?hoje():e.target.value==='pagamento_anterior'&&!corrigindo?'':(pagamento.acao==='baixar'?pagamento.pago_em:pagamento.data),forma_pagamento:['caixa','dinheiro_loja'].includes(e.target.value)?'Dinheiro':corrigindo?pagamento.forma_pagamento:''})}><option value="">Selecione a origem</option>{pagamento.acao==='baixar'?<option value="dinheiro_loja">Dinheiro da loja</option>:<option value="caixa">Dinheiro da gaveta</option>}<option value="banco">Conta bancária</option>{pagamento.acao==='baixar'&&<><option value="correspondente">Pago pelo correspondente</option><option value="pagamento_anterior">Registrar pagamento anterior</option></>}</select></label>{pagamento.origem==='caixa'&&<label>Caixa aberto<select required value={pagamento.caixa_turno_id||''} onChange={e=>A({...pagamento,caixa_turno_id:e.target.value})}><option value="">{caixas.length?'Selecione o turno':'Nenhum caixa aberto'}</option>{caixas.map(c=><option key={c.id} value={c.id}>Turno {c.numero} · {c.operador}</option>)}</select></label>}{['banco','pagamento_anterior'].includes(pagamento.origem)&&<label>Conta de origem<select required={pagamento.origem!=='pagamento_anterior'||pagamento.forma_pagamento!=='Dinheiro'} value={pagamento.banco_id||''} onChange={e=>A({...pagamento,banco_id:e.target.value})}><option value="">{pagamento.origem==='pagamento_anterior'&&pagamento.forma_pagamento==='Dinheiro'?'Sem conta bancária · Dinheiro da loja':'Selecione a conta'}</option>{contas.filter(c=>c.tipo!=='caixa físico'&&(c.ativo||pagamento.origem==='pagamento_anterior')).map(c=><option key={c.id} value={c.id}>{c.nome} {c.conta}</option>)}</select></label>}{pagamento.origem==='correspondente'&&<label>Nome do correspondente<input required maxLength={100} value={pagamento.correspondente||''} onChange={e=>A({...pagamento,correspondente:e.target.value})}/></label>}{pagamento.acao==='baixar'&&pagamento.origem&&!['caixa','dinheiro_loja'].includes(pagamento.origem)&&<label>Como foi pago<select required value={pagamento.forma_pagamento} onChange={e=>A({...pagamento,forma_pagamento:e.target.value})}><option value="">Selecione</option>{['PIX','Dinheiro','Débito','Crédito','Transferência','Boleto','Outros'].map(meio=><option key={meio}>{meio}</option>)}</select></label>}<label>Data do pagamento<input type="date" required max={hoje()} value={pagamento.acao==='baixar'?pagamento.pago_em:pagamento.data} disabled={pagamento.origem==='caixa'} onChange={e=>A({...pagamento,[pagamento.acao==='baixar'?'pago_em':'data']:e.target.value})}/></label>{pagamento.acao==='baixar'?<>{[['juros','Juros'],['multa','Multa'],['desconto','Desconto']].map(([k,l])=><label key={k}>{l}<NumericInput numeric decimalSeparator="." type="number" min={0} step="0.01" value={pagamento[k]} onChange={e=>A({...pagamento,[k]:e.target.value})}/></label>)}</>:<label>Valor do repasse <NumericInput numeric decimalSeparator="." type="number" required min="0.01" max={baixa?saldo(baixa)/100:undefined} step="0.01" value={pagamento.valor_repasse} onChange={e=>A({...pagamento,valor_repasse:e.target.value})}/></label>}{pagamento.origem==='correspondente'||pagamento.origem==='pagamento_anterior'||pagamento.acao==='repassar'?<label>Referência (opcional)<input maxLength={160} value={pagamento.referencia||''} onChange={e=>A({...pagamento,referencia:e.target.value})}/></label>:null}{corrigindo&&<label>Motivo da correção<input required minLength={3} maxLength={500} value={pagamento.motivo_correcao} onChange={e=>A({...pagamento,motivo_correcao:e.target.value})}/></label>}</fieldset>{corrigindo&&<div><p>Baixa atual: {brData(conta.pago_em)} · {brl(conta.valor_pago)} · {origemRotulo(conta)||conta.forma_pagamento}.</p><p>{conta.banco_id?'O débito da baixa atual será revertido na data original. ':''}{pagamento.origem==='banco'?'A nova baixa lançará uma saída na conta selecionada.':pagamento.origem==='pagamento_anterior'?'A nova baixa registrará o pagamento anterior.':pagamento.origem==='correspondente'?'A nova baixa ficará em aberto para repasse.':pagamento.origem==='dinheiro_loja'?'A nova baixa descontará do saldo total em dinheiro da loja.':'Selecione a origem da nova baixa.'} O motivo ficará no histórico.</p></div>}{pagamento.acao==='baixar'&&<p className="ev-bol-pag-resumo">Total da baixa <strong>{brl((cent(conta.valor)+cent(pagamento.juros)+cent(pagamento.multa)-cent(pagamento.desconto))/100)}</strong></p>}{!corrigindo&&pagamento.origem==='dinheiro_loja'&&<p>O valor será descontado do saldo em dinheiro da loja.</p>}{pagamento.origem==='correspondente'&&<p>O valor ficará em aberto para repasse ao correspondente.</p>}{pagamento.origem==='pagamento_anterior'&&<p>Informe a data do comprovante. Use esta opção quando o débito já estiver refletido no saldo. A baixa será registrada sem movimentar o banco ou o caixa.</p>}<div className="ev-bol-pag-acoes"><button type="button" className="ev-bol-refresh" onClick={()=>{A(null);E('');}} disabled={busy}>Cancelar</button><button className={['correspondente','pagamento_anterior'].includes(pagamento.origem)?undefined:'ev-saida-dinheiro'} disabled={busy||!pagamento.origem||(pagamento.acao==='baixar'&&cent(conta.valor)+cent(pagamento.juros)+cent(pagamento.multa)-cent(pagamento.desconto)<=0)}>{busy?'Salvando…':corrigindo?'Confirmar correção':pagamento.acao==='baixar'?(pagamento.origem==='correspondente'?'Registrar adiantamento':pagamento.origem==='pagamento_anterior'?'Registrar pagamento anterior':'Confirmar baixa'):'Confirmar repasse'}</button></div></form>}</main></section></div>}<style jsx global>{`
.ev-bol-fornecedor-opcoes{display:grid;gap:4px;max-height:180px;overflow:auto;padding:2px}
.ev-bol .ev-bol-fornecedor-opcao{display:grid;gap:2px;text-align:left;overflow-wrap:anywhere;background:#fff;color:#10264c;border:1px solid #d5e1ef}
.ev-bol .ev-bol-fornecedor-opcoes:not(:has(button:is(:focus,:hover))) .ev-bol-fornecedor-opcao:first-child,
.ev-bol .ev-bol-fornecedor-opcao:is(:focus,:hover){background:#e5efff;color:#10264c;border-color:#2162c0;box-shadow:inset 3px 0 #2162c0}
.ev-bol input.ev-bol-fornecedor-selecionado{background:#eef5ff;border-color:#2162c0}
.ev-bol-cadastro-acoes{display:flex;gap:8px;align-items:center;margin-inline-start:auto}.ev-bol-cadastro-acoes .ev-bol-confirmar{background:#078443;color:white}.ev-bol-pag-overlay{position:fixed;inset:0;z-index:1;display:grid;place-items:center;padding:16px;background:#07162f88;backdrop-filter:blur(5px)}
.ev-bol.ev-bol-pag{width:min(680px,100%);max-height:calc(100dvh - 32px);box-shadow:0 20px 60px #07162f66}
.ev-bol-pag h2{margin:0;font-size:21px}.ev-bol-pag main{padding:18px;gap:10px}
.ev-bol-pag-fields{margin:0;padding:0;border:0;min-width:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr))}
.ev-bol-pag-fields label{display:grid;gap:5px;min-width:0}.ev-bol-pag-fields :is(input,select){min-width:0;width:100%;box-sizing:border-box}
.ev-bol-pag-resumo{padding:10px 12px;background:#edf3fb;border-radius:8px;display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap}
.ev-bol-pag-acoes{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}.ev-bol-pag-erro{background:#feeceb;color:#a5221a;padding:9px;border-radius:8px}
.ev-bol-sucesso{color:#146237;background:#e5f4ea;padding:9px;border-radius:8px}.ev-bol-repasses{padding:0;list-style:none}
.ev-bol-repasses li{display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;padding:7px 0;border-bottom:1px solid #e2e8f0}
.ev-bol-overlay{position:fixed;inset:0;z-index:3500;background:#07162fa8;display:grid;place-items:center;padding:16px}.ev-bol{width:min(1500px,96vw);max-height:92vh;background:white;color:#112c54;border-radius:14px;overflow:hidden;display:flex;flex-direction:column}.ev-bol header,.ev-bol footer{display:flex;justify-content:space-between;align-items:center;padding:12px 18px}.ev-bol header{background:#10264C;color:white}.ev-bol main{padding:12px;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:8px}.ev-bol button{background:#112c54;color:white;border:0;border-radius:6px;padding:8px;cursor:pointer}.ev-bol button:disabled{opacity:.5;cursor:not-allowed}.ev-bol input,.ev-bol select{border:1px solid #cbd5e1;border-radius:6px;padding:8px;color:#112c54;background:white}.ev-bol-cards,.ev-bol-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:14px}.ev-bol-cards button{border:1px solid #dbe4ef;padding:12px;border-radius:8px;display:grid;gap:5px}.ev-bol-cards strong{font-size:20px}.ev-bol-bar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}.ev-bol-fields label{display:grid;gap:5px}.ev-bol-table{overflow:visible;min-height:0}.ev-bol table{width:100%;border-collapse:collapse;font-size:13px}.ev-bol td,.ev-bol th{padding:9px;border-bottom:1px solid #e2e8f0;text-align:left}.ev-bol th{background:#eef3fa;position:sticky;top:0;z-index:1}.ev-bol footer{border-top:1px solid #ddd;gap:12px;flex-wrap:wrap}.ev-bol-bar{display:grid;grid-template-columns:minmax(150px,1.4fr) minmax(125px,1fr) minmax(140px,1fr) auto auto auto auto;align-items:center;gap:6px}.ev-bol-bar input,.ev-bol-bar select{width:100%;min-width:0;font-size:13px}.ev-bol-bar label{display:flex;align-items:center;gap:4px;font-size:12px}.ev-bol-bar button{white-space:nowrap;font-size:13px}.ev-bol .ev-bol-refresh{background:#eef3fa;color:#112c54}.ev-bol td,.ev-bol th{padding:7px 8px;vertical-align:middle}.ev-bol td:first-child{max-width:240px;overflow-wrap:anywhere}.ev-bol td:nth-child(3),.ev-bol th:nth-child(3){text-align:center}.ev-bol td:nth-child(5),.ev-bol td:nth-child(6){white-space:nowrap}.ev-bol td:nth-child(6),.ev-bol th:nth-child(6){text-align:right;font-variant-numeric:tabular-nums}.ev-bol-actions{display:flex;gap:4px;align-items:center;white-space:nowrap}.ev-bol-actions button{font-size:12px;padding:6px 8px}.ev-bol-actions button:nth-child(3),.ev-bol .ev-bol-estornar{background:#eef3fa;color:#112c54}.ev-bol-cards button:nth-child(2) strong{color:#b91c1c}.ev-bol-cards button:nth-child(3) strong{color:#a16207}.ev-bol-cards button:nth-child(4) strong{color:#15803d}@media(max-width:1100px){.ev-bol-bar{grid-template-columns:repeat(3,minmax(0,1fr))}.ev-bol-table{overflow-x:auto}.ev-bol table{min-width:900px}}
.ev-bol > main{padding:18px;gap:12px}
.ev-bol .ev-bol-cards{margin:0;gap:12px}
.ev-bol .ev-bol-cards > button{background:#f6f9fe;color:#10264c;min-width:0;text-align:left}
.ev-bol .ev-bol-cards > button:hover:not(:disabled),.ev-bol .ev-bol-cards > button[aria-pressed=true]{background:#e5efff;border-color:#6593d3}
.ev-bol .ev-bol-cards > button:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.ev-bol .ev-bol-bar{margin:0;align-items:end;gap:8px;grid-template-columns:minmax(150px,1.45fr) minmax(128px,1fr) minmax(135px,1fr) minmax(122px,.7fr) minmax(122px,.7fr) auto auto}
.ev-bol .ev-bol-bar label{display:grid;min-width:0;gap:4px}
.ev-bol .ev-bol-bar :is(input,select,button){min-height:40px;box-sizing:border-box}
.ev-bol .ev-bol-table{overflow:auto;border:1px solid #dbe4ef;border-radius:9px}
.ev-bol .ev-bol-table table{min-width:1000px}
.ev-bol .ev-bol-table th:last-child,.ev-bol .ev-bol-table td:last-child{text-align:center}
.ev-bol .ev-bol-actions{justify-content:center;gap:6px}
.ev-bol .ev-bol-actions button{min-height:34px}
.ev-bol .ev-bol-pag-acoes button{min-height:42px;padding-inline:14px}
.ev-bol .ev-bol-pag-contexto{margin:0;padding-bottom:10px;border-bottom:1px solid #e2e8f0;overflow-wrap:anywhere}
.ev-bol-card-alerta{margin:0;padding:10px 12px;background:#fff5e2;border-radius:8px;color:#744a00}
.ev-bol .ev-bol-fields{grid-template-columns:repeat(3,minmax(0,1fr));align-items:start;gap:14px;margin-block:12px 18px}
@media(max-width:600px){.ev-bol .ev-bol-fields{grid-template-columns:minmax(0,1fr)}}
.ev-bol .ev-bol-fields label{min-width:0;font-size:14px;font-weight:600}
.ev-bol .ev-bol-fields :is(input,select){box-sizing:border-box;width:100%;min-width:0;min-height:42px}
.ev-bol .ev-bol-pag-fields label{font-size:14px;font-weight:600;color:#203b61}
.ev-bol .ev-bol-pag-fields :is(input,select){min-height:42px}
.ev-bol .ev-bol-pag-resumo{margin:10px 0 0;align-items:center}
.ev-bol .ev-bol-pag-resumo strong{font-size:20px}
@media(max-width:1200px){.ev-bol .ev-bol-bar{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:620px){.ev-bol > main{padding:12px}.ev-bol .ev-bol-bar{grid-template-columns:repeat(2,minmax(0,1fr))}.ev-bol .ev-bol-bar > input:first-child{grid-column:1/-1}.ev-bol .ev-bol-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.ev-bol .ev-bol-pag-acoes{flex-wrap:wrap}}
`}</style></div>;
}
