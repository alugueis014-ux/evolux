export type ValoresLivro = { dinheiro: number; pix: number; debito: number; credito: number; diferenca: number };
export function totalLivroCaixa(rows: ValoresLivro[]): number {
  return rows.reduce((sum, row) => sum + ([row.dinheiro,row.pix,row.debito,row.credito,row.diferenca].reduce((a,v)=>{ const n=Number(v); if(v==null || !Number.isFinite(n)) throw new Error("Valor financeiro inválido"); return a+Math.round(n*100); },0)),0)/100;
}
