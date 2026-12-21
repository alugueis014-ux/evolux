import 'server-only';
import {createHmac,timingSafeEqual} from 'node:crypto';

type ConsultaVendasGrant={
  userId:string;
  funcionarioId:string;
  empresaId:string;
  exp:number;
  scope:'consulta-vendas';
};

const duracaoMs=15*60*1000;
function chave(){
  const valor=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!valor)throw new Error('Chave de autorização ausente.');
  return valor;
}
function assinar(payload:string){return createHmac('sha256',chave()).update(payload).digest('base64url');}

export function criarConsultaVendasGrant(userId:string,funcionarioId:string,empresaId:string){
  const payload=Buffer.from(JSON.stringify({userId,funcionarioId,empresaId,exp:Date.now()+duracaoMs,scope:'consulta-vendas'} satisfies ConsultaVendasGrant)).toString('base64url');
  return `${payload}.${assinar(payload)}`;
}

export function validarConsultaVendasGrant(token:string|null,userId:string,funcionarioId:string,empresaId:string){
  if(!token||token.length>2048)return false;
  const [payload,assinatura,...extra]=token.split('.');
  if(!payload||!assinatura||extra.length)return false;
  try{
    const esperada=Buffer.from(assinar(payload));
    const recebida=Buffer.from(assinatura);
    if(esperada.length!==recebida.length||!timingSafeEqual(esperada,recebida))return false;
    const grant=JSON.parse(Buffer.from(payload,'base64url').toString('utf8')) as ConsultaVendasGrant;
    return grant.scope==='consulta-vendas'&&grant.exp>Date.now()&&grant.userId===userId&&grant.funcionarioId===funcionarioId&&grant.empresaId===empresaId;
  }catch{return false;}
}
