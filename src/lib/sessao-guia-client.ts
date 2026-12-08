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


type IdentidadeFuncionario = {
 empresaId: string;
 funcionarioId: string;
 nome: string;
 papel: 'administrador' | 'vendedor';
};

let verificacao: { guia: string; promessa: Promise<IdentidadeFuncionario | null> } | undefined;

export function validarOuRestaurarFuncionario(token: string) {
 const guia = sessionStorage.getItem(CHAVE) || novaSessaoGuia();
 if (verificacao?.guia === guia) return verificacao.promessa;
 const empresaId = sessionStorage.getItem('evolux_empresa_selecionada');
 const funcionarioId = sessionStorage.getItem('evolux_funcionario_validado');
 const headers = { Authorization: `Bearer ${token}` };
 const promessa = (async () => {
  let resposta = await fetchGuia('/api/funcionarios/validar', { headers, cache: 'no-store' });
  if (sessionStorage.getItem(CHAVE) !== guia) return null;
  if (resposta.status === 401) {
   resposta = await fetchGuia('/api/dispositivo', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ esperado: funcionarioId, empresaEsperada: empresaId }),
    signal: AbortSignal.timeout(30000),
   });
  }
  if (sessionStorage.getItem(CHAVE) !== guia || resposta.status === 401 || resposta.status === 403) return null;
  if (!resposta.ok) throw Error('Não foi possível verificar a sessão. Tente novamente.');
  const identidade: IdentidadeFuncionario = await resposta.json();
  if (sessionStorage.getItem(CHAVE) !== guia ||
      (funcionarioId && identidade.funcionarioId !== funcionarioId) ||
      (empresaId && identidade.empresaId !== empresaId)) return null;
  sessionStorage.setItem('evolux_funcionario_validado', identidade.funcionarioId);
  sessionStorage.setItem('evolux_empresa_selecionada', identidade.empresaId);
  return identidade;
 })().finally(() => { if (verificacao?.guia === guia) verificacao = undefined; });
 verificacao = { guia, promessa };
 return promessa;
}
