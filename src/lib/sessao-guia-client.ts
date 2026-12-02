// O identificador seleciona um cookie HttpOnly; não é uma credencial.
const CHAVE = 'evolux_guia_sessao_v2';
export function novaSessaoGuia(){
 const id=crypto.randomUUID();
 sessionStorage.setItem(CHAVE,id);
 return id;
}
export function limparSessaoGuia(){
 sessionStorage.removeItem(CHAVE);
 sessionStorage.removeItem('evolux_funcionario_validado');
 sessionStorage.removeItem('evolux_empresa_selecionada');
}
export async function fetchGuia(input: string, init: RequestInit = {}){
 const headers=new Headers(init.headers);
 const id=typeof window==='undefined'?null:sessionStorage.getItem(CHAVE);
 if(id)headers.set('X-Evolux-Guia',id);
 // Limita apenas leituras; escritas financeiras não são repetidas automaticamente.
 const leitura=!init.method||init.method.toUpperCase()==='GET';
 const limite=leitura?AbortSignal.timeout(30000):undefined;
 const signal=init.signal&&limite?AbortSignal.any([init.signal,limite]):init.signal??limite;
 try {
  return await fetch(input,{...init,headers,signal,credentials:'same-origin'});
 } catch(e) {
  if(limite?.aborted&&!init.signal?.aborted)throw new Error('A consulta demorou demais. Tente novamente.');
  throw e;
 }
}
