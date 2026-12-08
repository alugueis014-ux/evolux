type CabecalhoModalCaixaProps = {
  id: string;
  titulo: string;
  fechar: () => void;
  desabilitado?: boolean;
  voltar?: () => void;
  focarAcao?: boolean;
};

export default function CabecalhoModalCaixa({ id, titulo, fechar, desabilitado, voltar, focarAcao }: CabecalhoModalCaixaProps) {
  return <header className="ev-caixa-modal-cabecalho">
    <h2 id={id}>{titulo}</h2>
    <button type="button" className="ev-caixa-modal-fechar" onClick={voltar ?? fechar}
      disabled={desabilitado} autoFocus={focarAcao} aria-label={voltar ? "Voltar à consulta de vendas" : "Fechar"} title={voltar ? "Voltar" : "Fechar"}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={voltar ? "m15 6-6 6 6 6M9 12h11" : "m6 6 12 12M18 6 6 18"} />
      </svg>
    </button>
  </header>;
}
