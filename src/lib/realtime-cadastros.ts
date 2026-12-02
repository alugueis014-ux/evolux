"use client";
import {useEffect,useRef} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
let sequencia=0;
// Eventos apenas invalidam consultas; dados continuam sujeitos às permissões existentes.
export function observarCadastros(db:SupabaseClient,empresa:string,tabelas:string[],atualizar:()=>void|Promise<void>,intervalo=15000){
 let ativo=true, ocupado=false, pendente=false, timer:ReturnType<typeof setTimeout>|undefined;
 const executar=async()=>{if(!ativo||document.visibilityState!=='visible')return;if(ocupado){pendente=true;return;}ocupado=true;try{await atualizar();}catch(e){console.warn('EVOLUX: atualização de cadastro',e);}finally{ocupado=false;if(pendente&&ativo){pendente=false;agendar();}}};
 const agendar=()=>{if(!ativo)return;if(timer)clearTimeout(timer);timer=setTimeout(()=>{void executar();},350);};
 const canal=db.channel(`ev-cadastros-${++sequencia}`);
 for(const tabela of tabelas)canal.on('postgres_changes',{event:'*',schema:'public',table:tabela,filter:`empresa_id=eq.${empresa}`},agendar);
 canal.subscribe(status=>{if(status==='SUBSCRIBED')agendar();});
 const fallback=setInterval(agendar,intervalo);
 window.addEventListener('focus',agendar);window.addEventListener('online',agendar);document.addEventListener('visibilitychange',agendar);
 return()=>{ativo=false;if(timer)clearTimeout(timer);clearInterval(fallback);window.removeEventListener('focus',agendar);window.removeEventListener('online',agendar);document.removeEventListener('visibilitychange',agendar);void db.removeChannel(canal).catch(()=>{});};
}
export function useAtualizacaoCadastros(db:SupabaseClient|null,empresa:string,tabelas:string[],habilitado:boolean,atualizar:()=>void|Promise<void>,intervalo=15000){
 const ref=useRef(atualizar);useEffect(()=>{ref.current=atualizar;},[atualizar]);
 const chave=tabelas.join(',');
 useEffect(()=>{if(!db||!empresa||!habilitado)return;return observarCadastros(db,empresa,chave.split(','),()=>ref.current(),intervalo);},[db,empresa,chave,habilitado,intervalo]);
}
