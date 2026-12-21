"use client";
import {useEffect,useRef} from 'react';
import type {RealtimePostgresChangesPayload,SupabaseClient} from '@supabase/supabase-js';
export type EventoCadastro=RealtimePostgresChangesPayload<Record<string,unknown>>;
let sequencia=0;
// Eventos apenas invalidam consultas; dados continuam sujeitos às permissões existentes.
export function observarCadastros(db:SupabaseClient,empresa:string,tabelas:string[],atualizar:()=>void|Promise<void>,intervalo=15000,aoMudar?:(evento:EventoCadastro)=>boolean,reconciliar=30000){
 let conectado=false, falhou=false;
 let ativo=true, ocupado=false, pendente=false, timer:ReturnType<typeof setTimeout>|undefined;
 const executar=async()=>{if(!ativo||document.visibilityState!=='visible')return;if(ocupado){pendente=true;return;}ocupado=true;try{await atualizar();falhou=false;}catch(e){falhou=true;console.warn('EVOLUX: atualização de cadastro',e);}finally{ocupado=false;if(pendente&&ativo){pendente=false;agendar();}}};
 const agendar=()=>{if(!ativo)return;if(timer)clearTimeout(timer);timer=setTimeout(()=>{void executar();},350);};
 const canal=db.channel(`ev-cadastros-${++sequencia}`);
 for(const tabela of tabelas)canal.on('postgres_changes',{event:'*',schema:'public',table:tabela,filter:`empresa_id=eq.${empresa}`},(evento:EventoCadastro)=>{let tratado=false;if(aoMudar){try{tratado=aoMudar(evento)===true;}catch(e){console.warn('EVOLUX: evento de cadastro',e);}}if(!tratado)agendar();});
 canal.subscribe(status=>{conectado=status==='SUBSCRIBED';if(conectado)agendar();});
 // Enquanto o Realtime está conectado, eventos e retomada da tela bastam para atualizar a lista.
 // O intervalo fica apenas como recuperação quando o canal não consegue manter conexão.
 const fallback=setInterval(()=>{if(falhou||!conectado)agendar();},Math.max(intervalo,reconciliar));
 window.addEventListener('focus',agendar);window.addEventListener('online',agendar);document.addEventListener('visibilitychange',agendar);
 return()=>{ativo=false;if(timer)clearTimeout(timer);clearInterval(fallback);window.removeEventListener('focus',agendar);window.removeEventListener('online',agendar);document.removeEventListener('visibilitychange',agendar);void db.removeChannel(canal).catch(()=>{});};
}
export function useAtualizacaoCadastros(db:SupabaseClient|null,empresa:string,tabelas:string[],habilitado:boolean,atualizar:()=>void|Promise<void>,intervalo=15000){
 const ref=useRef(atualizar);useEffect(()=>{ref.current=atualizar;},[atualizar]);
 const chave=tabelas.join(',');
 useEffect(()=>{if(!db||!empresa||!habilitado)return;return observarCadastros(db,empresa,chave.split(','),()=>ref.current(),intervalo);},[db,empresa,chave,habilitado,intervalo]);
}
