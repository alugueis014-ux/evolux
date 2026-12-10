import 'server-only';
import { request } from 'node:https';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const namespace = 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe';
const endpoint = 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx';

function tag(xml: string, nome: string) {
  return new RegExp('<(?:[\\w.-]+:)?'+nome+'(?:\\s[^>]*)?>([^<]*)</(?:[\\w.-]+:)?'+nome+'\\s*>').exec(xml)?.[1]?.trim();
}

export function configurada(cnpj: string) {
  return /^\d{14}$/.test(cnpj) && cnpj === process.env.SEFAZ_CNPJ &&
    !!((process.env.SEFAZ_A1_ARQUIVO || process.env.SEFAZ_A1_BASE64) &&
      process.env.SEFAZ_A1_SENHA !== undefined && /^\d{2}$/.test(process.env.SEFAZ_UF || ''));
}

export async function distribuir(cnpj: string, nsu: string, certificado?:{pfx:Buffer;senha:string;uf:string}) {
  if ((!certificado && !configurada(cnpj)) || !/^\d{14}$/.test(cnpj) || !/^\d{15}$/.test(nsu)) throw Error('Configuração SEFAZ inválida.');
  const pfx = certificado?.pfx ?? (process.env.SEFAZ_A1_BASE64
    ? Buffer.from(process.env.SEFAZ_A1_BASE64,'base64')
    : await readFile(process.env.SEFAZ_A1_ARQUIVO!));
  const carga = `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeDistDFeInteresse xmlns="${namespace}"><nfeDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>${certificado?.uf ?? process.env.SEFAZ_UF}</cUFAutor><CNPJ>${cnpj}</CNPJ><distNSU><ultNSU>${nsu}</ultNSU></distNSU></distDFeInt></nfeDadosMsg></nfeDistDFeInteresse></soap:Body></soap:Envelope>`;
  const xml = await new Promise<string>((resolve, reject) => {
    const req = request(endpoint, {
      method: 'POST', pfx, passphrase: certificado?.senha ?? process.env.SEFAZ_A1_SENHA,
      headers: {'Content-Type': `application/soap+xml; charset=utf-8; action="${namespace}/nfeDistDFeInteresse"`, 'Content-Length': Buffer.byteLength(carga)},
      signal: AbortSignal.timeout(25000),
    }, res => {
      if (res.statusCode !== 200) { res.resume(); reject(Error('Resposta HTTP inválida da SEFAZ.')); return; }
      const partes: Buffer[] = [];
      let bytes = 0;
      res.on('data', (parte: Buffer) => {
        bytes += parte.length;
        if (bytes > 20*1024*1024) req.destroy(Error('Resposta da SEFAZ excede o limite.'));
        else partes.push(parte);
      });
      res.on('error', reject);
      res.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
    });
    req.on('error', reject);
    req.end(carga);
  });
  const status = tag(xml,'cStat');
  const ultimo = tag(xml,'ultNSU');
  const maximo = tag(xml,'maxNSU');
  const notas = new Map<string,{chave:string;fornecedor:string;emissao:string|null;valor:number|null;xml?:string}>();
  if (status === '138') {
    for (const doc of xml.matchAll(/<(?:[\w.-]+:)?docZip\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?docZip>/g)) {
      const esquema = /\bschema=["'](resNFe|procNFe)_v[\d.]+\.xsd["']/.exec(doc[1])?.[1];
      if (!esquema) continue;
      const conteudo = gunzipSync(Buffer.from(doc[2], 'base64'), {maxOutputLength:12*1024*1024}).toString('utf8');
      const chave = tag(conteudo, 'chNFe');
      if (!chave || !/^\d{44}$/.test(chave)) throw Error('NF-e recebida sem chave válida.');
      if (esquema === 'resNFe' && notas.has(chave)) continue;
      const bruto = tag(conteudo,'vNF');
      notas.set(chave,{
        chave, fornecedor:tag(conteudo,'xNome') || 'Fornecedor não informado',
        emissao:tag(conteudo,'dhEmi') || null, valor:bruto && /^\d+(?:\.\d+)?$/.test(bruto) ? Number(bruto) : null,
        ...(esquema === 'procNFe' ? {xml:conteudo} : {}),
      });
    }
  }
  if (!status || ((status==='137'||status==='138') && (!ultimo||!/^\d{15}$/.test(ultimo)||!maximo||!/^\d{15}$/.test(maximo)||ultimo<nsu||maximo<ultimo))) {
    throw Error('Resposta de distribuição inválida.');
  }
  return {status,ultimo,maximo,notas:[...notas.values()]};
}
