const fuso = "America/Sao_Paulo";

export function dataValidadeCertificado(validade:string) {
  return new Date(validade).toLocaleDateString("pt-BR",{timeZone:fuso});
}

export function avisoValidadeCertificado(validade:string|null|undefined,agora=new Date()) {
  if(!validade)return null;
  const vencimento=new Date(validade);
  if(!Number.isFinite(vencimento.getTime()))return null;
  const data=dataValidadeCertificado(validade);
  if(vencimento<=agora)return {vencido:true,texto:`O certificado A1 venceu em ${data}.`};
  const formato=new Intl.DateTimeFormat("sv-SE",{timeZone:fuso,year:"numeric",month:"2-digit",day:"2-digit"});
  const dias=(Date.parse(formato.format(vencimento))-Date.parse(formato.format(agora)))/86400000;
  if(dias>30)return null;
  return {vencido:false,texto:dias===0?"O certificado A1 vence hoje.":`O certificado A1 vence em ${data} (faltam ${dias} dias).`};
}
