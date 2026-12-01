// Valores líquidos para consulta; nunca altera os registros originais.
export function pagamentosLiquidos<T extends {forma?:unknown;valor?:unknown}>(pagamentos:T[], venda:{total?:unknown;troco?:unknown}):T[]{
 const cent=(v:unknown)=>Math.round(Number(v??0)*100);
 const bruto=pagamentos.reduce((s,p)=>s+cent(p.valor),0);
 const troco=cent(venda.troco), total=cent(venda.total);
 // Registros já líquidos não devem sofrer novo desconto.
 if(troco<=0||bruto===total)return pagamentos;
 if(bruto-troco!==total)throw new Error("Pagamentos e troco não conferem com o total da venda.");
 const dinheiro=pagamentos.filter(p=>p.forma==='dinheiro').reduce((s,p)=>s+cent(p.valor),0);
 if(dinheiro<troco)throw new Error("Troco superior ao dinheiro recebido.");
 let restante=troco;
 return pagamentos.map(p=>{if(p.forma!=='dinheiro')return p;const valor=cent(p.valor), desconto=Math.min(valor,restante);restante-=desconto;return {...p,valor:(valor-desconto)/100};});
}
