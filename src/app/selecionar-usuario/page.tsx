"use client";
import {fetchGuia,novaSessaoGuia,limparSessaoGuia} from "@/lib/sessao-guia-client";
import {useEffect,useState,useSyncExternalStore,type FormEvent} from 'react';
import {clienteEmpresa as createClient} from "@/lib/supabase-browser";
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const db=url&&key?createClient(url,key):null;
const semMudancasMascara=()=>()=>{};
const mascaraCssPin=()=>CSS.supports('-webkit-text-security','disc');
const mascaraPadraoPin=()=>false;
type Pessoa={id:string;nome:string;papel:string;ativo:boolean};
export default function SelecionarUsuario(){
 const usarMascaraCss=useSyncExternalStore(semMudancasMascara,mascaraCssPin,mascaraPadraoPin);
 const [manter,setManter]=useState(false);
 const [nomeInicial,setNomeInicial]=useState(''),[pinInicial,setPinInicial]=useState(''),[usuarios,setUsuarios]=useState<Pessoa[]>([]),[empresaId,setEmpresaId]=useState(''),[id,setId]=useState(''),[pin,setPin]=useState(''),[erro,setErro]=useState(''),[busy,setBusy]=useState(false),[recuperar,setRecuperar]=useState(false),[codigo,setCodigo]=useState(''),[novoPin,setNovoPin]=useState(''),[confirmacao,setConfirmacao]=useState(''),[info,setInfo]=useState(''),[mostrarPin,setMostrarPin]=useState(false),[mostrarPinInicial,setMostrarPinInicial]=useState(false);
 async function request(path:string,body?:object){if(!db)throw Error('Supabase indisponível');const {data:{session}}=await db.auth.getSession();if(!session){window.location.replace('/');throw Error('Sessão expirada')};const r=await fetchGuia(path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${session.access_token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await r.json();if(!r.ok)throw Error(data.error||'Erro de acesso');return data;}
 useEffect(()=>{let active=true;(async()=>{try{const data=await request('/api/funcionarios');if(!active)return;setUsuarios(data.usuarios||[]);setEmpresaId(data.empresaId);setId(data.usuarios?.find((u:Pessoa)=>u.ativo)?.id||'')}catch(e){if(active)setErro(e instanceof Error?e.message:'Falha ao listar funcionários')}})();return()=>{active=false}},[]);
 async function ativarInicial(e:FormEvent){
  e.preventDefault();setBusy(true);setErro('');
  try{
   await request('/api/funcionarios/ativacao-inicial',{empresaId,nome:nomeInicial,pin:pinInicial});
   const data=await request('/api/funcionarios');
   setUsuarios(data.usuarios||[]);
   setId(data.usuarios?.find((u:Pessoa)=>u.ativo)?.id||'');
   setPin('');setPinInicial('');
  }catch(e){setErro(e instanceof Error?e.message:'Não foi possível ativar o administrador');}
  finally{setBusy(false)}
 }
 async function entrar(e:FormEvent){e.preventDefault();setBusy(true);setErro('');try{limparSessaoGuia();novaSessaoGuia();const data=await request('/api/funcionarios/validar',{empresaId,id,pin,manter});sessionStorage.setItem('evolux_funcionario_validado',id);sessionStorage.setItem('evolux_empresa_selecionada',empresaId);setPin('');window.location.replace(data.papel==='vendedor'?'/pdv':'/dashboard')}catch(e){setErro(e instanceof Error?e.message:'Falha ao entrar')}finally{setBusy(false)}}
 async function recuperacao(action:'solicitar'|'redefinir'){
  setBusy(true);setErro('');setInfo('');
  try{
   if(action==='redefinir'&&(novoPin.length<3||novoPin!==confirmacao))throw Error('Informe e confirme um novo PIN de pelo menos 3 caracteres');
   await request('/api/funcionarios/recuperacao',{action,empresaId,funcionarioId:id,...(action==='redefinir'?{codigo,novoPin}:{})});
   setInfo(action==='solicitar'?'Solicitação enviada ao administrador. Aguarde a aprovação e receba o código de recuperação.':'PIN alterado. Você já pode entrar.');
   if(action==='redefinir'){setRecuperar(false);setPin('');setCodigo('');setNovoPin('');setConfirmacao('')}
  }catch(e){setErro(e instanceof Error?e.message:'Falha na recuperação')}finally{setBusy(false)}
 }
 async function sair(){
  if(busy)return;
  setBusy(true);
  setErro('');
  try{
   const sessao=(await db?.auth.getSession())?.data.session;
   if(sessao){
    const resposta=await fetchGuia('/api/funcionarios/validar',{method:'DELETE',headers:{Authorization:`Bearer ${sessao.access_token}`}});
    if(!resposta.ok&&resposta.status!==401)throw Error('Não foi possível sair. Tente novamente.');
   }
   const resultado=await db?.auth.signOut({scope:'local'});
   if(resultado?.error)throw resultado.error;
   limparSessaoGuia();
   window.location.replace('/');
  }catch(e){setErro(e instanceof Error?e.message:'Não foi possível sair.');setBusy(false);}
 }
 const selected=usuarios.find(u=>u.id===id);
 return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',background:'#eef3fa',padding:20,fontFamily:'Arial,sans-serif'}}><section style={{boxSizing:'border-box',width:'min(540px,100%)',background:'white',borderRadius:18,overflow:'hidden',boxShadow:'0 15px 40px #102c5820'}}><header style={{background:'#102c58',color:'white',padding:24}}><h1 style={{margin:0,fontSize:22}}>EVOLUX</h1><p style={{marginBottom:0}}>Selecione seu usuário</p></header>{!usuarios.length&&empresaId?<form autoComplete="off" onSubmit={ativarInicial} style={{padding:25,display:'grid',gap:15,minWidth:0}}><p style={{margin:0,color:'#334155'}}>Primeiro acesso: cadastre o administrador inicial desta empresa.</p><label style={{display:'grid',gap:7}}>Nome do administrador<input required minLength={3} maxLength={80} value={nomeInicial} onChange={e=>setNomeInicial(e.target.value)} style={{boxSizing:'border-box',width:'100%',padding:12,borderRadius:10,border:'1px solid #cbd5e1'}}/></label><label style={{display:'grid',gap:7}}>PIN individual<div style={{position:"relative"}}><input name="pin-administrador" className={usarMascaraCss&&!mostrarPinInicial?"ev-pin-mascarado":undefined} autoComplete="off" type={mostrarPinInicial||usarMascaraCss?"text":"password"} required minLength={3} maxLength={64} value={pinInicial} onChange={e=>setPinInicial(e.target.value)} style={{boxSizing:'border-box',width:'100%',padding:'12px 48px 12px 12px',borderRadius:10,border:'1px solid #cbd5e1'}}/><button type="button" aria-label={mostrarPinInicial?'Ocultar PIN':'Mostrar PIN'} onClick={()=>setMostrarPinInicial(v=>!v)} style={{position:'absolute',right:8,top:6,border:0,background:'transparent',cursor:'pointer',padding:6,fontSize:19}}>{mostrarPinInicial?'◉':'◎'}</button></div></label>{erro&&<p role="alert" style={{color:'#b91c1c'}}>{erro}</p>}<button disabled={busy} style={{padding:13,background:'#102c58',color:'white',border:0,borderRadius:10}}>{busy?'Ativando...':'Ativar administrador inicial'}</button><button type="button" onClick={()=>void sair()} disabled={busy} className="ev-selecao-sair">Sair</button></form>:<form autoComplete="off" onSubmit={entrar} style={{padding:25,display:'grid',gap:15,minWidth:0}}><label style={{display:'grid',gap:7,minWidth:0}}>Funcionário<select autoComplete="off" required value={id} onChange={e=>setId(e.target.value)} style={{boxSizing:'border-box',width:'100%',minWidth:0,padding:12,borderRadius:10,border:'1px solid #cbd5e1'}}>{usuarios.filter(u=>u.ativo).map(u=><option key={u.id} value={u.id}>{u.nome} — {u.papel==='administrador'?'Administrador':'Vendedor'}</option>)}</select></label>{selected&&<small style={{overflowWrap:'anywhere',color:'#64748b'}}>{selected.nome} — {selected.papel}</small>}<label style={{display:'grid',gap:7}}>PIN individual<div style={{position:"relative"}}><input name="pin-individual" className={usarMascaraCss&&!mostrarPin?"ev-pin-mascarado":undefined} autoComplete="off" type={mostrarPin||usarMascaraCss?"text":"password"} required={!recuperar} minLength={3} value={pin} onChange={e=>setPin(e.target.value)} style={{boxSizing:'border-box',width:'100%',padding:'12px 48px 12px 12px',borderRadius:10,border:'1px solid #cbd5e1'}}/><button type="button" aria-label={mostrarPin?'Ocultar PIN':'Mostrar PIN'} onClick={()=>setMostrarPin(v=>!v)} style={{position:'absolute',right:8,top:6,border:0,background:'transparent',cursor:'pointer',padding:6,fontSize:19}}>{mostrarPin?'◉':'◎'}</button></div></label>{selected?.papel==='administrador'&&<label style={{display:'flex',gap:8,alignItems:'center'}}><input type='checkbox' checked={manter} onChange={e=>setManter(e.target.checked)}/>Manter conectado neste dispositivo</label>}{recuperar&&<div style={{display:'grid',gap:9,padding:12,background:'#f1f5f9',borderRadius:10}}><strong>Recuperação de PIN</strong><button type="button" disabled={busy||!id} onClick={()=>void recuperacao('solicitar')}>Solicitar autorização ao administrador</button><label>Código fornecido pelo administrador<input value={codigo} onChange={e=>setCodigo(e.target.value.trim())} style={{boxSizing:'border-box',width:'100%',padding:9}}/></label><label>Novo PIN<input type="password" value={novoPin} onChange={e=>setNovoPin(e.target.value)} style={{boxSizing:'border-box',width:'100%',padding:9}}/></label><label>Confirmar novo PIN<input type="password" value={confirmacao} onChange={e=>setConfirmacao(e.target.value)} style={{boxSizing:'border-box',width:'100%',padding:9}}/></label><button type="button" disabled={busy||!codigo} onClick={()=>void recuperacao('redefinir')}>Salvar novo PIN</button></div>}{info&&<p role="status" style={{color:'#166534'}}>{info}</p>}<button type="button" onClick={()=>setRecuperar(v=>!v)} style={{background:'transparent',border:0,color:'#275ba3',justifySelf:'end',width:'fit-content',padding:0,cursor:'pointer'}}> {recuperar?'Voltar ao login':'Esqueceu seu PIN?'} </button>{erro&&<p role="alert" style={{color:'#b91c1c'}}>{erro}</p>}<button type="submit" disabled={busy||!usuarios.length||recuperar} style={{padding:13,background:'#102c58',color:'white',border:0,borderRadius:10}}>{busy?'Validando...':'Acessar sistema'}</button><button type="button" onClick={()=>void sair()} disabled={busy} className="ev-selecao-sair">Sair</button></form>}</section></main>;
}
