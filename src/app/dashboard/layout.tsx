"use client";
import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {fetchGuia} from '@/lib/sessao-guia-client';
export default function DashboardLayout({children}:{children:React.ReactNode}){
 const [ok,setOk]=useState(false);
 const [erro,setErro]=useState("");
 const [tentativa,setTentativa]=useState(0);
 useEffect(()=>{let ativo=true;setErro("");void (async()=>{
  try{
   const {data:{session}}=await supabase.auth.getSession();
   if(!session){window.location.replace('/');return;}
   const r=await fetchGuia('/api/funcionarios/validar',{headers:{Authorization:`Bearer ${session.access_token}`},cache:'no-store'});
   if(!ativo)return;
   if(r.status===401||r.status===403){window.location.replace('/selecionar-usuario');return;}
   if(!r.ok)throw new Error('Não foi possível verificar o acesso.');
   const f=await r.json();if(!ativo)return;
   if(f.papel!=='administrador'){window.location.replace('/pdv');return;}
   setOk(true);
  }catch(e){if(ativo)setErro(e instanceof Error?e.message:'Falha ao verificar acesso.');}
 })();return()=>{ativo=false};},[tentativa]);
 return ok?<>{children}</>:<main style={{minHeight:'100vh',display:'grid',placeItems:'center',background:'#f3f6fb',color:'#0b2454'}}>{erro?<div role="alert">{erro} <button type="button" onClick={()=>setTentativa(n=>n+1)}>Tentar novamente</button></div>:"Verificando acesso ao painel..."}</main>;
}
