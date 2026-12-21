"use client";
import {imprimirFechamento} from "@/lib/imprimir-fechamento";
import {useEffect,useState,useRef} from 'react';
import {createPortal} from 'react-dom';
import {caixaIndividual} from '@/lib/caixa-individual-client';
type Turno={id:string;numero:number;aberto_em:string;fechado_em:string;visualizado:boolean};
type Dados={turno:Turno & {saldo_inicial:number};contagem:Record<string,unknown>;resumo:Record<string,unknown>;empresa:Record<string,unknown>;operador_nome:string;aprovador_nome:string;totais_vendas:Record<string,number>;total_recebimentos?:number;total_vendas:number};
const dt=(v:string)=>new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
const br=(v:unknown)=>v==null?'Não disponível':Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const n=(v:unknown)=>{if(v==null||!Number.isFinite(Number(v)))throw Error('Valor de conferência indisponível');return Number(v)};
const botao={padding:'8px 12px',border:'1px solid #ccd8e8',borderRadius:8,cursor:'pointer',background:'#102650',color:'#fff'};
function Linha({nome,valor,destaque=false}:{nome:string;valor:unknown;destaque?:boolean}){return <div style={{display:'flex',justifyContent:'space-between',gap:8,margin:'4px 0',fontWeight:destaque?700:400}}><span>{nome}</span><span style={{whiteSpace:'nowrap'}}>{br(valor)}</span></div>}
export default function RelatoriosConferencia({turnoId}:{turnoId:string}){
 const [lista,L]=useState<Turno[]>([]),[aberto,A]=useState(false),[dados,D]=useState<Dados|null>(null),[erro,E]=useState(''),[busy,B]=useState(false);
 useEffect(()=>{let ativo=true,ocupado=false;async function consultar(){if(ocupado||document.visibilityState!=='visible')return;ocupado=true;try{const r=await caixaIndividual('relatorios_operador');if(ativo){L(r.relatorios||[]);E('');}}catch(e){if(ativo)E(e instanceof Error?e.message:'Falha na consulta');}finally{ocupado=false;}}const aoVoltar=()=>void consultar();void consultar();window.addEventListener('focus',aoVoltar);document.addEventListener('visibilitychange',aoVoltar);return()=>{ativo=false;window.removeEventListener('focus',aoVoltar);document.removeEventListener('visibilitychange',aoVoltar)}},[turnoId]);
 const pendente=lista.find(t=>!t.visualizado);
 const tentativa=useRef(0);
 useEffect(()=>{if(turnoId||aberto||busy||!pendente)return;if(Date.now()-tentativa.current<5000)return;tentativa.current=Date.now();void ver(pendente.id);},[turnoId,aberto,busy,pendente]);
 async function ver(id:string){B(true);E('');try{const r=await caixaIndividual('comprovante_historico',{turno_id:id,resumo_operador:true}) as Dados;const v=r.resumo;[v.saldo_esperado,v.vendas_pix,v.trocas_pix,v.reembolsos_pix,v.vendas_cartao,v.trocas_cartao,v.reembolsos_cartao,r.contagem.dinheiro,r.contagem.pix,r.contagem.cartao].forEach(n);[r.total_vendas,r.turno.saldo_inicial,r.totais_vendas.dinheiro,r.totais_vendas.pix,r.totais_vendas.credito,r.totais_vendas.debito].forEach(n);D(r);A(true);}catch(e){E(e instanceof Error?e.message:'Falha ao consultar relatório')}finally{B(false)}}
 async function fechar(){if(busy)return;B(true);if(dados){try{await caixaIndividual('visualizar_relatorio',{turno_id:dados.turno.id});L(l=>l.map(t=>t.id===dados.turno.id?{...t,visualizado:true}:t));}catch(e){E(e instanceof Error?e.message:'Falha ao registrar visualização');B(false);return;}D(null);}A(false);B(false);}
 function imprimir(){if(!dados)return;try{imprimirFechamento({...dados,reimpressao:false});}catch(e){E(e instanceof Error?e.message:'Falha ao imprimir');}}
 const reembolsos=dados?([
  ['Reembolso em dinheiro','reembolsos_dinheiro'],
  ['Reembolso em PIX','reembolsos_pix'],
  ['Reembolso em cartão','reembolsos_cartao']
 ] as const).map(([nome,chave])=>({nome,centavos:Math.round(n(dados.resumo[chave]??0)*100)})).filter(item=>item.centavos>0):[];
 const totalReembolsos=reembolsos.reduce((total,item)=>total+item.centavos,0);
 const linhas=dados?[["Dinheiro",n(dados.resumo.saldo_esperado),n(dados.contagem.dinheiro)],["PIX",n(dados.resumo.vendas_pix)+n(dados.resumo.crediario_pix??0)+n(dados.resumo.trocas_pix)-n(dados.resumo.reembolsos_pix),n(dados.contagem.pix)],["Cartão",n(dados.resumo.vendas_cartao)+n(dados.resumo.crediario_cartao??0)+n(dados.resumo.trocas_cartao)-n(dados.resumo.reembolsos_cartao),n(dados.contagem.cartao)]] as [string,number,number][]:[];
 return <>{aberto&&typeof document!=='undefined'&&createPortal(<div style={{position:'fixed',inset:0,zIndex:10000,background:'#07162f88',display:'flex',alignItems:'center',justifyContent:'center',padding:12,font:'14px Arial, sans-serif'}}><section role="dialog" aria-modal="true" aria-label="Conferência de caixa aprovada" style={{background:'#fff',color:'#102650',borderRadius:12,width:'min(700px,96vw)',maxHeight:'92dvh',display:'flex',flexDirection:'column',overflow:'hidden'}}><header style={{background:'#102650',color:'#fff',padding:'8px 14px',display:'flex',alignItems:'center',justifyContent:'space-between'}}><strong>{dados?'Fechamento de caixa':'Conferências aprovadas'}</strong></header><div style={{padding:12,overflow:'auto',minHeight:0}}>{erro&&<p role="alert" style={{color:'#b42318'}}>{erro}</p>}{dados?<div id="ev-relatorio-conferencia" style={{maxWidth:360,margin:'0 auto',padding:12,color:'#111',fontSize:13}}>
 <div style={{textAlign:'center'}}><h3>{String(dados.empresa.nome_fantasia||dados.empresa.razao_social||'Empresa')}</h3><strong>FECHAMENTO DE CAIXA</strong></div><hr/>
 <div>Data: {dt(dados.turno.fechado_em)}</div><div>Turno: {dados.turno.numero}</div><div>Operador: {dados.operador_nome}</div><div>Situação: APROVADO</div><hr/>
 <Linha nome="Saldo inicial" valor={dados.turno.saldo_inicial}/><hr/>
 <strong style={{display:'block',textAlign:'center'}}>RESUMO DOS RECEBIMENTOS</strong>
 {([['Dinheiro','dinheiro'],['PIX','pix'],['Cartão de crédito','credito'],['Cartão de débito','debito'],['Cartão sem modalidade','cartao_sem_modalidade'],['Outros','outros']] as const).filter(([,k])=>!['cartao_sem_modalidade','outros'].includes(k)||dados.totais_vendas[k]!==0).map(([nome,k])=><Linha key={k} nome={nome} valor={dados.totais_vendas[k]}/>)}
 {([['Crediário dinheiro','crediario_dinheiro'],['Crediário PIX','crediario_pix'],['Crediário cartão','crediario_cartao']] as const).filter(([,k])=>Number(dados.resumo[k]??0)>0).map(([nome,k])=><Linha key={k} nome={nome+' (incluso)'} valor={Number(dados.resumo[k])}/>)}
 <hr/><Linha nome="TOTAL RECEBIDO" valor={dados.total_recebimentos??dados.total_vendas} destaque/>
 {reembolsos.map(item=><Linha key={item.nome} nome={item.nome} valor={-item.centavos/100}/>)}
 {totalReembolsos>0&&<Linha nome="TOTAL LÍQUIDO" valor={(Math.round((dados.total_recebimentos??dados.total_vendas)*100)-totalReembolsos)/100} destaque/>}
 {Number(dados.resumo.reembolsos_dinheiro??0)>0&&<Linha nome="Dinheiro líquido" valor={(Math.round(dados.totais_vendas.dinheiro*100)-Math.round(Number(dados.resumo.reembolsos_dinheiro)*100))/100}/>}<hr/>
 {n(dados.resumo.sangrias??0)!==0&&<Linha nome="Sangrias" valor={dados.resumo.sangrias}/>}
 {n(dados.resumo.suprimentos??0)!==0&&<Linha nome="Suprimentos" valor={dados.resumo.suprimentos}/>}
 {linhas.some(([,e,c])=>Math.round(c*100)!==Math.round(e*100))&&<><strong style={{display:'block',textAlign:'center'}}>CONFERÊNCIA DO CAIXA</strong>{linhas.filter(([,e,c])=>Math.round(c*100)!==Math.round(e*100)).map(([nome,e,c])=>{const dif=Math.round(c*100)-Math.round(e*100);return <div key={nome}><Linha nome={`${nome} esperado`} valor={e}/><Linha nome={`${nome} contado`} valor={c}/><Linha nome={`${dif>0?'SOBRA':'FALTA'} — ${nome}`} valor={Math.abs(dif)/100} destaque/></div>})}<hr/></>}
 <div>Supervisor: {dados.aprovador_nome}</div>{String(dados.contagem.parecer??'').trim()&&<div>Observação: {String(dados.contagem.parecer)}</div>}<p style={{textAlign:'center'}}>Fechamento aprovado pelo supervisor.</p><hr/><div style={{textAlign:'center',fontSize:10}}>EVOLUX — Gestão Empresarial</div>
 </div>:null}</div><footer style={{padding:10,display:'flex',gap:8,justifyContent:'flex-end',borderTop:'1px solid #dde5ef'}}>{dados&&<button style={botao} onClick={imprimir}>Imprimir fechamento</button>}<button disabled={busy} style={botao} onClick={()=>void fechar()}>{dados?'Concluir visualização':'Fechar'}</button></footer></section></div>,document.body)}</>;
}
