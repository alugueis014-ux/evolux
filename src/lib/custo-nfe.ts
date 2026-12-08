export function calcularCustoXml(valorUnitario:string, quantidade:string, fator:number|string, acrescimos:number){
  const unitario=Number(valorUnitario), qtd=Number(quantidade), conversao=Number(fator);
  if(!valorUnitario.trim()||!Number.isFinite(unitario)||!Number.isFinite(qtd)||qtd<=0||
    !Number.isFinite(conversao)||conversao<=0||!Number.isFinite(acrescimos))return null;
  return Math.round((unitario+acrescimos/qtd)/conversao*10000)/10000;
}