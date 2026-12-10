import {controleZoomRelatorio,estiloZoomRelatorio,iniciarZoomRelatorio} from './zoom-relatorio';
export type LinhaLivro = { tipo: 'cabecalho'|'dia'|'turno'|'total'; celulas: (string|number)[] };
const enc = new TextEncoder();
const xml = (v: unknown) => String(v ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export function baixarLivro(blob: Blob, nome: string) { const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url;a.download=nome;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000); }
// ZIP sem compressão, suficiente para o pequeno pacote Open XML.
function zip(files: Record<string,string>): Blob {
 const chunks: Uint8Array<ArrayBuffer>[]=[]; const central: Uint8Array<ArrayBuffer>[]=[]; let offset=0, size=0;
 const crc=(b:Uint8Array)=>{let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 for(const [name,content] of Object.entries(files)){const n=enc.encode(name),b=enc.encode(content),sum=crc(b);const h=new Uint8Array(30+n.length),d=new DataView(h.buffer);d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint32(14,sum,true);d.setUint32(18,b.length,true);d.setUint32(22,b.length,true);d.setUint16(26,n.length,true);h.set(n,30);chunks.push(h,b);
 const c=new Uint8Array(46+n.length),v=new DataView(c.buffer);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint32(16,sum,true);v.setUint32(20,b.length,true);v.setUint32(24,b.length,true);v.setUint16(28,n.length,true);v.setUint32(42,offset,true);c.set(n,46);central.push(c);offset+=h.length+b.length;size+=c.length;}
 const e=new Uint8Array(22),v=new DataView(e.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,central.length,true);v.setUint16(10,central.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);return new Blob([...chunks,...central,e],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function excelLivro(linhas:LinhaLivro[], mes:string,{titulo="Livro de Caixa",calcularTotalLinha=true}: {titulo?:string;calcularTotalLinha?:boolean}={}){
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main', rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const ultimaCol=String.fromCharCode(64+Math.max(...linhas.map(r=>r.celulas.length)));const diarios:number[]=[];let inicio=0;
 const rows=linhas.map((r,i)=>{const n=i+1;if(r.tipo==='dia')inicio=n+1;const mensal=r.tipo==='total'&&String(r.celulas[0]).includes('MÊS');const cells=r.celulas.map((val,j)=>{const col=String.fromCharCode(65+j),ref=col+n;const s=r.tipo==='total'?(typeof val==='number'?4:3):r.tipo==='dia'||r.tipo==='cabecalho'?2:typeof val==='number'?1:0;let formula='';if(typeof val==='number'&&r.tipo==='total'){formula=mensal?(diarios.length?`SUM(${diarios.map(k=>col+k).join(',')})`:'0'):`SUM(${col}${inicio}:${col}${n-1})`;}else if(calcularTotalLinha&&r.tipo==='turno'&&j===r.celulas.length-1)formula=`SUM(C${n}:${String.fromCharCode(64+j)}${n})`;return typeof val==='number'?`<c r="${ref}" s="${s}">${formula?`<f>${formula}</f>`:''}<v>${val}</v></c>`:`<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(val)}</t></is></c>`;}).join('');if(r.tipo==='total'&&!mensal)diarios.push(n);return `<row r="${n}">${cells}</row>`;}).join('');
 const styles=`<styleSheet xmlns="${ns}"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EFF8"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF10264C"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
 const merges=linhas.flatMap((r,i)=>r.celulas.length===1?[`<mergeCell ref="A${i+1}:${ultimaCol}${i+1}"/>`]:[]);
 baixarLivro(zip({'[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,'_rels/.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,'xl/workbook.xml':`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="${xml(titulo)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,'xl/styles.xml':styles,'xl/worksheets/sheet1.xml':`<worksheet xmlns="${ns}"><cols><col min="1" max="1" width="29" customWidth="1"/><col min="2" max="2" width="30" customWidth="1"/><col min="3" max="${Math.max(...linhas.map(r=>r.celulas.length))}" width="19" customWidth="1"/></cols><sheetData>${rows}</sheetData>${merges.length?`<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>`:''}<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="portrait"/></worksheet>`}),`${titulo.replace(/\s+/g,"-")}-${mes}.xlsx`);
}
export function imprimirLivro(linhas:LinhaLivro[], mes:string, pdf:boolean, titulo="Livro de Caixa"){
 const w=window.open('','_blank','width=1100,height=800');if(!w)throw Error('Permita pop-ups para imprimir o relatório.');
 const colunas=Math.max(...linhas.map(r=>r.celulas.length));
 const rows=linhas.map(r=>`<tr class="${r.tipo}">${r.celulas.map(v=>`<td${r.celulas.length===1?` colspan="${colunas}"`:''}>${xml(typeof v==='number'?v.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):v)}</td>`).join('')}</tr>`).join('');
 const larguras=colunas===3?'<colgroup><col style="width:55%"><col style="width:30%"><col style="width:15%"></colgroup>':'';
 const estilos=`
  @page{size:A4 portrait;margin:9mm}
  body{margin:0;color:#171717;font:10pt/1.2 Arial,sans-serif}
  table{width:100%;border-collapse:collapse;table-layout:fixed}
  td{padding:3px 5px;border-bottom:.5pt solid #d5d5d5;overflow-wrap:anywhere;text-align:right}
  td:first-child,td:nth-child(2){text-align:left}
  td:last-child:not([colspan]){white-space:nowrap}
  tr{break-inside:avoid}
  tr.dia,tr.cabecalho{font-weight:bold;break-after:avoid}
  tr.total{font-weight:bold}
  tr.total td{border-top:.75pt solid #707070;border-bottom:.75pt solid #707070}
  .aviso{padding:10px;background:#eef3fb}
  @media screen{.report-paper{padding:14px}}
  @media print{.aviso{display:none}}
 `;
 w.document.open();
 w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${xml(titulo)} · ${xml(mes)}</title><style>${estilos}${estiloZoomRelatorio}</style></head><body><div class="aviso">${pdf?'Selecione Salvar como PDF na janela de impressão.':'Selecione a impressora.'} <button id="print">${pdf?'Salvar PDF':'Imprimir'}</button> ${controleZoomRelatorio} <button id="fechar-relatorio">Fechar</button></div><div class="report-paper"><table>${larguras}${rows}</table></div></body></html>`);
 w.document.close();
 iniciarZoomRelatorio(w);
 w.document.getElementById('fechar-relatorio')?.addEventListener('click',()=>w.close());
 w.document.getElementById('print')?.addEventListener('click',()=>w.print());
 w.focus();
}
