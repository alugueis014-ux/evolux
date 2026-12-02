import {createClient} from '@supabase/supabase-js';
const criar=(url:string,key:string)=>createClient(url,key);
let cliente:ReturnType<typeof criar>|undefined;
export function clienteEmpresa(url:string,key:string){
 if(typeof window==='undefined')return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 return cliente??=createClient(url,key);
}
