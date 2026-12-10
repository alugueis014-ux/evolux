export const digitos = (valor:string) => valor.replace(/\D/g,"");

export const mascaraCPF = (valor:string) => digitos(valor).slice(0,11)
  .replace(/^(\d{3})(\d)/,"$1.$2")
  .replace(/^(\d{3})\.(\d{3})(\d)/,"$1.$2.$3")
  .replace(/\.(\d{3})(\d)/,".$1-$2");

export const mascaraCNPJ = (valor:string) => digitos(valor).slice(0,14)
  .replace(/^(\d{2})(\d)/,"$1.$2")
  .replace(/^(\d{2})\.(\d{3})(\d)/,"$1.$2.$3")
  .replace(/\.(\d{3})(\d)/,".$1/$2")
  .replace(/(\d{4})(\d)/,"$1-$2");

export const mascaraCEP = (valor:string) => digitos(valor).slice(0,8).replace(/^(\d{5})(\d)/,"$1-$2");

export function mascaraTelefone(valor:string){
  const numero=digitos(valor).slice(0,11);
  if(numero.length<=2)return numero;
  const separador=numero.length===11?7:6;
  const local=numero.slice(2,separador);
  const final=numero.slice(separador);
  return `(${numero.slice(0,2)}) ${local}${final?"-"+final:""}`;
}
