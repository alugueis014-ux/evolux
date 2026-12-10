import {createClient} from '@supabase/supabase-js';
import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
import {configurada,distribuir} from '@/lib/sefaz-nfe';

import {abrirCertificado,CertificadoInvalido,limitePfx,protegerCertificado,ufs,validadeCertificado} from '@/lib/sefaz-certificado';

export const maxDuration = 60;
const responder = (dados:object,status=200)=>NextResponse.json(dados,{status,headers:{'Cache-Control':'no-store'}});
type Banco = NonNullable<Awaited<ReturnType<typeof company>>>['admin'];

type Cadastro = {empresa_id:string;cnpj:string;uf:string;segredo:string};
const escopo = (empresaId:string,cnpj:string,uf:string)=>[empresaId,cnpj,uf].join(':');
async function sincronizar(admin:Banco, empresaId:string, cnpj:string, cadastro?:Cadastro) {
  const certificado=cadastro && abrirCertificado(escopo(empresaId,cnpj,cadastro.uf),cadastro.segredo,cadastro.uf);
  const consultas = admin.from('evolux_sefaz_consultas');
  const inicial = await consultas.upsert({empresa_id:empresaId,cnpj},{onConflict:'empresa_id',ignoreDuplicates:true});
  if (inicial.error) throw inicial.error;
  const agora = new Date().toISOString();
  // A reserva também impede duas consultas simultâneas entre o painel e o agendamento.
  const reserva = new Date(Date.now()+65*60_000).toISOString();
  const {data:estado,error} = await consultas.update({proxima_consulta:reserva})
    .eq('empresa_id',empresaId).eq('cnpj',cnpj).lte('proxima_consulta',agora).select('ult_nsu').maybeSingle();
  if (error) throw error;
  if (!estado) return {aguardando:true};
  const {status,ultimo,maximo,notas} = await distribuir(cnpj,estado.ult_nsu,certificado);
  if (status==='138') {
    for (const comXml of [false,true]) {
      const lote = notas.filter(nota=>Boolean(nota.xml)===comXml);
      if (!lote.length) continue;
      // Resumos nunca substituem documentos completos já recebidos.
      const r = await admin.from('evolux_sefaz_notas').upsert(
        lote.map(nota=>({empresa_id:empresaId,...nota})),{onConflict:'empresa_id,chave',ignoreDuplicates:!comXml}
      );
      if (r.error) throw r.error;
    }
  }
  const aceito = status==='137'||status==='138';
  // A rejeição 656 pode informar o último NSU consultado pelo CNPJ.
  const cursor = aceito || (status==='656' && ultimo && /^\d{15}$/.test(ultimo) && ultimo>=estado.ult_nsu)
    ? ultimo : undefined;
  const r = await consultas.update({
    ultima_consulta:agora,situacao:status,
    ...(cursor ? {ult_nsu:cursor} : {}),
    ...(status==='138' && ultimo!==maximo ? {proxima_consulta:new Date().toISOString()} : {}),
  }).eq('empresa_id',empresaId).eq('cnpj',cnpj).eq('proxima_consulta',reserva);
  if (r.error) throw r.error;
  return {status,quantidade:notas.length};
}

export async function GET(req:NextRequest) {
  try {
    const cron = process.env.CRON_SECRET;
    if (cron && req.headers.get('authorization')==='Bearer '+cron) {
      const cnpj = process.env.SEFAZ_CNPJ || '';
      const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!);
      const cadastrados=await admin.from('evolux_sefaz_certificados').select('empresa_id,cnpj,uf,segredo');
      if(cadastrados.error && cadastrados.error.code!=='PGRST205')throw cadastrados.error;
      if(cadastrados.data?.length){
        const resultados=await Promise.allSettled(cadastrados.data.map(async (cadastro:Cadastro)=>{
          const empresa=await admin.from('empresas').select('documento').eq('id',cadastro.empresa_id).single();
          if(empresa.error || String(empresa.data.documento||'').replace(/\D/g,'')!==cadastro.cnpj)throw Error('CNPJ divergente.');
          return sincronizar(admin,cadastro.empresa_id,cadastro.cnpj,cadastro);
        }));
        const falhas=resultados.filter(r=>r.status==='rejected').length;
        return responder({empresas:resultados.length,falhas},falhas?503:200);
      }
      if(!configurada(cnpj))return responder({configurada:false});
      const empresa = await admin.from('empresas').select('id').in('documento',[cnpj,cnpj.replace(/^(..)(...)(...)(....)(..)$/, '$1.$2.$3/$4-$5')]).maybeSingle();
      if (empresa.error || !empresa.data) return responder({error:'Empresa SEFAZ indisponível.'},503);
      return responder(await sincronizar(admin,empresa.data.id,cnpj));
    }
    return await painel(req);
  } catch {
    return responder({error:'Consulta indisponível. Confira o SQL e a configuração do certificado no servidor.'},503);
  }
}

export async function POST(req:NextRequest) {
  try { return await painel(req); }
  catch { return responder({error:'Consulta indisponível. Confira o SQL, a validade do certificado e a conexão com a SEFAZ.'},503); }
}

async function painel(req:NextRequest) {
  const c = await company(req);
  if (!c) return responder({error:'Sessão inválida.'},401);
  const f = await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if (!f || f.papel!=='administrador') return responder({error:'Acesso restrito.'},403);
  const admin = c.admin;
  const empresa = await admin.from('empresas').select('documento').eq('id',f.empresaId).single();
  if (empresa.error) throw empresa.error;
  const cnpj = String(empresa.data.documento || '').replace(/\D/g,'');
  const certificados=admin.from('evolux_sefaz_certificados');
  if(req.nextUrl.searchParams.get('certificado')==='1'){
    if(req.method==='POST'){
      if(!/^\d{14}$/.test(cnpj))return responder({error:'Informe o CNPJ em Dados da empresa.'},400);
      if(Number(req.headers.get('content-length'))>limitePfx+16384)return responder({error:'O arquivo pode ter até 2 MB.'},413);
      const form=await req.formData();
      const arquivo=form.get('arquivo'),senha=form.get('senha'),uf=String(form.get('uf')||'');
      if(!(arquivo instanceof File)||! /\.(pfx|p12)$/i.test(arquivo.name)||!arquivo.size||arquivo.size>limitePfx||
        typeof senha!=='string'||senha.length>512||!ufs.some(([,codigo])=>codigo===uf))return responder({error:'Confira o arquivo A1, a senha e a UF.'},400);
      if((process.env.EVOLUX_SESSION_SECRET?.length??0)<32)return responder({error:'A chave de criptografia do servidor ainda não está configurada.'},503);
      let segredo:string;
      let validade:string|null;
      try{
        const pfx=Buffer.from(await arquivo.arrayBuffer());
        segredo=protegerCertificado(escopo(f.empresaId,cnpj,uf),pfx,senha);
        validade=validadeCertificado(pfx,senha);
        if(!validade)throw new CertificadoInvalido('Não foi possível ler a validade do certificado.');
      }
      catch(e){
        if(e instanceof CertificadoInvalido)return responder({error:e.message},400);
        return responder({error:'Não foi possível proteger o certificado no servidor.'},503);
      }
      const atualizado_em=new Date().toISOString();
      const r=await certificados.upsert({empresa_id:f.empresaId,cnpj,uf,segredo,atualizado_em},{onConflict:'empresa_id'});
      if(r.error)return responder({error:'Não foi possível salvar. Confira o SQL Compras - Cadastro do certificado A1.'},503);
      return responder({ok:true,cadastro:{cnpj,uf,atualizado_em,validade}});
    }
    const r=await certificados.select('cnpj,uf,atualizado_em,segredo').eq('empresa_id',f.empresaId).maybeSingle();
    if(r.error)return responder({error:'Aplique o SQL Compras - Cadastro do certificado A1.'},503);
    if(!r.data)return responder({cnpj,cadastro:null,ufs});
    const {segredo,...cadastro}=r.data;
    let validade:string|null=null;
    try{
      const certificado=abrirCertificado(escopo(f.empresaId,cadastro.cnpj,cadastro.uf),segredo,cadastro.uf);
      validade=validadeCertificado(certificado.pfx,certificado.senha);
    }catch{/* O cadastro continua visível se a validade não puder ser lida. */}
    return responder({cnpj,cadastro:{...cadastro,validade},ufs});
  }
  if (req.method==='POST') {
    const r=await certificados.select('empresa_id,cnpj,uf,segredo').eq('empresa_id',f.empresaId).eq('cnpj',cnpj).maybeSingle();
    if(r.error&&r.error.code!=='PGRST205')throw r.error;
    if(!r.data&&!configurada(cnpj))return responder({error:'Cadastre o certificado A1 em Gestão → Certificado digital.'},409);
    return responder(await sincronizar(admin,f.empresaId,cnpj,r.data??undefined));
  }
  const chave = req.nextUrl.searchParams.get('chave');
  const notas = admin.from('evolux_sefaz_notas');
  if (chave) {
    if (!/^\d{44}$/.test(chave)) return responder({error:'Chave inválida.'},400);
    const r = await notas.select('xml').eq('empresa_id',f.empresaId).eq('chave',chave).maybeSingle();
    if (r.error) throw r.error;
    return r.data?.xml ? responder({xml:r.data.xml}) : responder({error:'XML completo indisponível.'},404);
  }
  const [lista,estado,certificado] = await Promise.all([
    notas.select('chave,fornecedor,emissao,valor,xml_disponivel').eq('empresa_id',f.empresaId)
      .order('emissao',{ascending:false,nullsFirst:false}).order('chave').limit(200),
    admin.from('evolux_sefaz_consultas').select('ultima_consulta,proxima_consulta,situacao').eq('empresa_id',f.empresaId).maybeSingle(),
    certificados.select('empresa_id').eq('empresa_id',f.empresaId).eq('cnpj',cnpj).maybeSingle(),
  ]);
  if (lista.error || estado.error) throw lista.error || estado.error;
  return responder({notas:lista.data,estado:estado.data,configurada:!!certificado.data||configurada(cnpj)});
}
