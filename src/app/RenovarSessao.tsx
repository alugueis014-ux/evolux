"use client";
import {useEffect} from 'react';
import {supabase} from '@/lib/supabase';
import {fetchGuia} from '@/lib/sessao-guia-client';
export default function RenovarSessao(){
 useEffect(()=>{
  let ativo=true, ocupado=false, ultima=0, avisado=false;
  async function renovar(){
   if(!ativo||ocupado||document.visibilityState==='hidden'||!sessionStorage.getItem('evolux_guia_sessao_v2')||!sessionStorage.getItem('evolux_funcionario_validado')||Date.now()-ultima<60000)return;
   ocupado=true;
   const guia=sessionStorage.getItem('evolux_guia_sessao_v2');
   try{
    const {data:{session}}=await supabase.auth.getSession();
    if(!session||!ativo||guia!==sessionStorage.getItem('evolux_guia_sessao_v2'))return;
    const r=await fetchGuia('/api/funcionarios/validar',{headers:{Authorization:`Bearer ${session.access_token}`},cache:'no-store'});
    if(!ativo||guia!==sessionStorage.getItem('evolux_guia_sessao_v2'))return;
    if(r.ok){ultima=Date.now();avisado=false;}
    else if(r.status===401&&!avisado){avisado=true;window.alert('Sessão do funcionário expirada ou inválida. Anote os dados da operação em andamento e selecione novamente o mesmo funcionário em Trocar usuário.');}
   }catch{/* Falhas de conexão não encerram a sessão. */}finally{ocupado=false;}
  }
  void renovar();
  const timer=window.setInterval(()=>void renovar(),5*60*1000);
  const retomar=()=>void renovar();
  window.addEventListener('focus',retomar);window.addEventListener('online',retomar);document.addEventListener('visibilitychange',retomar);
  return()=>{ativo=false;window.clearInterval(timer);window.removeEventListener('focus',retomar);window.removeEventListener('online',retomar);document.removeEventListener('visibilitychange',retomar);};
 },[]);
 return null;
}
