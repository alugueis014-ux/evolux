import 'server-only';
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {createSecureContext,TLSSocket} from 'node:tls';
import {Socket} from 'node:net';

export const limitePfx = 2*1024*1024;
export const ufs = Object.entries({
  AC:'12',AL:'27',AP:'16',AM:'13',BA:'29',CE:'23',DF:'53',ES:'32',GO:'52',
  MA:'21',MT:'51',MS:'50',MG:'31',PA:'15',PB:'25',PR:'41',PE:'26',PI:'22',
  RJ:'33',RN:'24',RS:'43',RO:'11',RR:'14',SC:'42',SP:'35',SE:'28',TO:'17'
});

function chave() {
  const segredo = process.env.EVOLUX_SESSION_SECRET;
  if (!segredo || segredo.length<32) throw Error('Chave do servidor indisponível.');
  return Buffer.from(hkdfSync('sha256',segredo,'evolux','sefaz-a1-v1',32));
}

export function protegerCertificado(escopo:string,pfx:Buffer,senha:string) {
  try {
    createSecureContext({pfx,passphrase:senha});
  } catch (erro) {
    const mensagem=erro instanceof Error?erro.message:"";
    if (/unsupported|unknown pbe/i.test(mensagem)) {
      throw new CertificadoInvalido('O arquivo usa criptografia incompatível. Exporte novamente o certificado com a chave privada e a opção AES256-SHA256.');
    }
    if (/mac verify|invalid password|bad decrypt/i.test(mensagem)) {
      throw new CertificadoInvalido('A senha não abriu o certificado. Confira a senha ou selecione outra cópia do arquivo.');
    }
    throw new CertificadoInvalido('Arquivo A1 inválido. Selecione um .pfx ou .p12 exportado com a chave privada.');
  }
  const iv=randomBytes(12);
  const cifrador=createCipheriv('aes-256-gcm',chave(),iv);
  cifrador.setAAD(Buffer.from(escopo));
  const pacote=JSON.stringify({pfx:pfx.toString('base64'),senha});
  const cifrado=Buffer.concat([cifrador.update(pacote,'utf8'),cifrador.final()]);
  return Buffer.concat([iv,cifrador.getAuthTag(),cifrado]).toString('base64');
}

export class CertificadoInvalido extends Error {}

export function validadeCertificado(pfx:Buffer,senha:string) {
  const contexto=createSecureContext({pfx,passphrase:senha});
  const socket=new TLSSocket(new Socket(),{secureContext:contexto,isServer:true});
  try {
    const certificado=socket.getX509Certificate();
    return certificado ? new Date(certificado.validTo).toISOString() : null;
  } finally {
    socket.destroy();
  }
}

export function abrirCertificado(escopo:string,segredo:string,uf:string) {
  const bytes=Buffer.from(segredo,'base64');
  const decifrador=createDecipheriv('aes-256-gcm',chave(),bytes.subarray(0,12));
  decifrador.setAAD(Buffer.from(escopo));
  decifrador.setAuthTag(bytes.subarray(12,28));
  const dados=JSON.parse(Buffer.concat([decifrador.update(bytes.subarray(28)),decifrador.final()]).toString('utf8'));
  return {pfx:Buffer.from(dados.pfx,'base64'),senha:String(dados.senha),uf};
}
