'use client';

import {useEffect,useState} from 'react';
import CabecalhoModalCaixa from '../pdv/CabecalhoModalCaixa';
import {fetchGuia} from '@/lib/sessao-guia-client';

type Conta={id:string;nome:string;agencia:string;conta:string;tipo:string;saldo_inicial:number;data_inicial:string;ativo:boolean};
type Movimento={id:string;banco_id:string;data:string;descricao:string;valor:number;boleto_id:string|null};
type Recebivel={pagamento_id:string;banco_id:string;venda_numero:number;forma:'pix'|'debito'|'credito';previsto_em:string;bruto:number;liquido_previsto:number|null;confirmado_em:string|null;cancelado_em:string|null};
type Baixa={id:string;descricao:string;pago_em:string;valor_pago:number|null};
const numeroBanco=(s:string)=>s.replace(/\D/g,'').slice(0,20).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
const identificador=(numero:string,digito:string)=>[numero.replace(/\D/g,''),digito].filter(Boolean).join('-');
const hoje=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const cent=(v:number)=>Math.round(Number(v)*100);
const moeda=(v:number)=>(v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const dataBR=(v:string)=>v.split('-').reverse().join('/');
const acoes={entrada:'Entrada',saida:'Saída',transferencia:'Transferência'} as const;

export default function Bancos({fechar,token,cadastro=false}:{fechar:()=>void;token:()=>Promise<string>;cadastro?:boolean}){
  const [contas,C]=useState<Conta[]>([]);
  const [movimentos,M]=useState<Movimento[]>([]);
  const [semVinculo,V]=useState<Baixa[]>([]);
  const [recebiveis,P]=useState<Recebivel[]>([]);
  const [destinoPdv,DP]=useState('');
  const [pdvDisponivel,PD]=useState(false);
  const [selecionada,S]=useState('');
  const [data,D]=useState(hoje);
  const [form,F]=useState<Record<string,string>|null>(null);
  const [erro,E]=useState('');
  const [aviso,A]=useState('');
  const [busy,B]=useState(false);
  const [carregando,L]=useState(true);
  const [revisao,R]=useState(0);

  useEffect(()=>{
    const controle=new AbortController();
    let vigente=true;
    async function carregar(){
      try{
        const r=await fetchGuia('/api/bancos?extrato=1&data='+encodeURIComponent(data),{signal:controle.signal,headers:{Authorization:'Bearer '+await token()}});
        const j=await r.json();
        if(!r.ok)throw Error(j.error);
        if(!vigente)return;
        C(j.contas);M(j.movimentos);V(j.semVinculo||[]);P(j.recebiveis||[]);DP(j.destinoPdv||'');PD(j.pdvDisponivel===true);
        S(s=>j.contas.some((c:Conta)=>c.id===s)?s:j.contas[0]?.id||'');
      }catch(e){
        if(vigente){C([]);M([]);V([]);P([]);DP('');PD(false);E(e instanceof Error?e.message:'Não foi possível consultar as contas.');}
      }finally{if(vigente)L(false);}
    }
    void carregar();
    return ()=>{vigente=false;controle.abort();};
  },[data,revisao,token]);

  useEffect(()=>{
    const h=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        e.stopImmediatePropagation();
        if(!busy){if(form)F(null);else fechar();}
      }
    };
    window.addEventListener('keydown',h,true);
    return ()=>window.removeEventListener('keydown',h,true);
  },[form,busy,fechar]);

  function recarregar(){
    E('');L(true);R(v=>v+1);
  }

  async function salvar(){
    if(!form||busy)return;
    B(true);E('');A('');
    try{
      const dados=['novo','editar'].includes(form.acao)?{
        ...form,
        agencia:identificador(form.agencia||'',form.agencia_digito||''),
        conta:identificador(form.conta||'',form.conta_digito||''),
        saldo_inicial:form.saldo_inicial||'0'
      }:form;
      const r=await fetchGuia('/api/bancos',{method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},body:JSON.stringify(dados)});
      const j=await r.json();
      if(!r.ok)throw Error(j.error);
      if(form.data)D(form.data);
      A(({novo:'Conta cadastrada.',editar:'Conta atualizada.',destino_pdv:'Destino do PDV atualizado.',confirmar_repasse_pdv:'Repasse confirmado.'} as Record<string,string>)[form.acao]||'Movimentação registrada.');
      F(null);recarregar();
    }catch(e){E(e instanceof Error?e.message:'Não foi possível salvar.');}
    finally{B(false);}
  }

  const campo=(k:string,l:string,t='text')=><label key={k}>{l}<input autoComplete="off" required={['nome','data_inicial','data','valor','descricao'].includes(k)} type={t} min={k==='valor'?'0.01':undefined} step={t==='number'?'0.01':undefined} value={form?.[k]||''} onChange={e=>F(f=>f?{...f,[k]:e.target.value}:f)}/></label>;
  const saldoPorConta=new Map(contas.map(c=>[c.id,c.data_inicial<=data?cent(c.saldo_inicial):0]));
  for(const m of movimentos)saldoPorConta.set(m.banco_id,(saldoPorConta.get(m.banco_id)||0)+cent(m.valor));
  const consolidado=[...saldoPorConta.values()].reduce((s,v)=>s+v,0);
  const conta=contas.find(c=>c.id===selecionada);
  const cadastroConta=form?.acao==='novo'||form?.acao==='editar';
  const contaPdv=contas.find(c=>c.id===destinoPdv);
  const extrairDigito=(v:string)=>{const [numero,digito='']=v.split('-');return [numeroBanco(numero),digito.toUpperCase().replace(/[^0-9A-Z]/g,'').slice(0,2)];};
  const extrato=movimentos.filter(m=>m.banco_id===selecionada&&m.data===data);

  return <div className="ev-bank-overlay ev-caixa-modal-fundo"><section className="ev-bank ev-caixa-modal" role="dialog" aria-modal="true" aria-labelledby="ev-bancos-titulo">
    <CabecalhoModalCaixa id="ev-bancos-titulo" titulo={cadastro?'Contas bancárias':'Saldos bancários'} fechar={fechar} desabilitado={busy}/>
    <main>
      {erro&&<p role="alert" className="ev-error">{erro}</p>}
      {aviso&&<p role="status">{aviso}</p>}
      <div className="ev-bank-actions">
        <label>Data do extrato <input type="date" value={data} disabled={!!form||busy} onChange={e=>{if(e.target.value){A('');E('');L(true);D(e.target.value);}}}/></label>
        <button type="button" disabled={busy||!!form||carregando} onClick={recarregar}>Atualizar</button>

      </div>
      {carregando?<p role="status">Consultando saldos…</p>:!erro||contas.length>0?<div className="ev-bank-cards">
        <article className="ev-bank-total">Saldo consolidado registrado <strong>{moeda(consolidado)}</strong></article>
        {contas.map(c=><button type="button" key={c.id} aria-pressed={selecionada===c.id} disabled={!!form||busy} onClick={()=>S(c.id)}>{c.nome}{c.conta?' · '+c.conta:''}{!c.ativo?' · Inativa':''}<strong>{moeda(saldoPorConta.get(c.id)||0)}</strong></button>)}
      </div>:null}
      <div className="ev-bank-actions">
        <button type="button" disabled={busy||!!form} onClick={()=>{E('');A('');F({acao:'novo',data_inicial:hoje(),saldo_inicial:'0',tipo:'corrente'});}}>Nova conta</button>
        <button type="button" disabled={!conta||busy||!!form||!pdvDisponivel} onClick={()=>{
          if(!conta)return;
          const [agencia,agencia_digito]=extrairDigito(conta.agencia||'');
          const [numero,conta_digito]=extrairDigito(conta.conta||'');
          F({acao:'editar',banco_id:conta.id,nome:conta.nome,agencia,agencia_digito,conta:numero,conta_digito,tipo:conta.tipo});
        }}>Editar conta</button>
        <button type="button" disabled={!contas.some(c=>c.ativo&&c.tipo!=='caixa físico')||busy||!!form||!pdvDisponivel} onClick={()=>F({acao:'destino_pdv',banco_id:destinoPdv})}>Destino do PDV</button>
        {Object.entries(acoes).map(([acao,nome])=><button type="button" key={acao} className={acao==="entrada"?undefined:"ev-saida-dinheiro"} disabled={!conta?.ativo||carregando||!!form||busy||(acao==='transferencia'&&!contas.some(c=>c.ativo&&c.id!==selecionada))} onClick={()=>{E('');A('');F({acao,banco_id:selecionada,data,valor:'',descricao:''});}}>{nome}</button>)}
      </div>
      {form?<form onSubmit={e=>{e.preventDefault();void salvar();}}>
        <h3>{form.acao==='novo'?'Nova conta':form.acao==='editar'?'Editar conta':form.acao==='destino_pdv'?'Conta dos recebimentos do PDV':form.acao==='confirmar_repasse_pdv'?'Confirmar repasse da operadora':acoes[form.acao as keyof typeof acoes]+' · '+conta?.nome}</h3>
        <fieldset disabled={busy} className="ev-bank-fields">
        {cadastroConta?<>{campo('nome','Banco / identificação')}{(['agencia','conta'] as const).map(chave=><div className="ev-bank-identificador" key={chave}>
            <label>{chave==='agencia'?'Agência':'Conta'}<input inputMode="numeric" value={form[chave]||''} onChange={e=>F({...form,[chave]:numeroBanco(e.target.value)})}/></label>
            <label>Dígito<input aria-label={chave==='agencia'?'Dígito da agência':'Dígito da conta'} maxLength={2} value={form[chave+'_digito']||''} onChange={e=>F({...form,[chave+'_digito']:e.target.value.toUpperCase().replace(/[^0-9A-Z]/g,'').slice(0,2)})}/></label>
          </div>)}
          {form.acao==='novo'&&<><label>Saldo inicial<input inputMode="decimal" value={form.saldo_inicial?moeda(cent(Number(form.saldo_inicial))):''} onChange={e=>{
            const texto=e.target.value;
            const digitos=texto.replace(/\D/g,'').slice(0,14);
            const sinal=/[-−]/.test(texto)?-1:1;
            F({...form,saldo_inicial:digitos?(sinal*Number(digitos)/100).toFixed(2):''});
          }}/></label>{campo('data_inicial','Data inicial','date')}</>}<label>Tipo<select value={form.tipo} onChange={e=>F({...form,tipo:e.target.value})}>{['caixa físico','corrente','digital','poupança'].map(t=><option key={t}>{t}</option>)}</select></label></>:form.acao==='destino_pdv'?<label>Conta bancária<select value={form.banco_id} onChange={e=>F({...form,banco_id:e.target.value})}><option value="">Sem vínculo automático</option>{contas.filter(c=>c.ativo&&c.tipo!=='caixa físico').map(c=><option key={c.id} value={c.id}>{c.nome} {c.conta}</option>)}</select></label>:form.acao==='confirmar_repasse_pdv'?<>{campo('data','Data do crédito','date')}<label>Valor líquido creditado<input type="number" required min="0" step="0.01" value={form.valor} onChange={e=>F({...form,valor:e.target.value})}/></label>{campo('referencia','Referência (opcional)')}</>:<>
          {campo('data','Data','date')}{campo('descricao','Descrição')}{campo('valor','Valor','number')}
          {form.acao==='transferencia'&&<label>Destino<select required value={form.destino||''} onChange={e=>F({...form,destino:e.target.value})}><option value="">Selecione</option>{contas.filter(c=>c.id!==selecionada&&c.ativo).map(c=><option key={c.id} value={c.id}>{c.nome} {c.conta}</option>)}</select></label>}
        </>}
        </fieldset>
        <div className="ev-bank-form-acoes"><button className="ev-bank-secundario" type="button" disabled={busy} onClick={()=>{F(null);E('');}}>Voltar</button><button className={form.acao==='saida'||form.acao==='transferencia'?'ev-saida-dinheiro':undefined} disabled={busy}>{busy?'Salvando…':form.acao==='saida'?'Confirmar saída':form.acao==='transferencia'?'Confirmar transferência':'Confirmar'}</button></div>
      </form>:<div>
        {pdvDisponivel&&<p><strong>Recebimentos do PDV</strong> · {contaPdv?.nome||'Nenhuma conta vinculada'}. Pix na venda, cartão previsto para o dia seguinte.</p>}
        {!carregando&&!pdvDisponivel&&<p>Para editar contas e configurar os recebimentos do PDV, aplique a migração Contas bancárias e recebimentos do PDV.</p>}
        <h3>Extrato de {dataBR(data)}{conta?' · '+conta.nome:''}</h3>
        {!carregando&&(extrato.length?<table><thead><tr><th>Descrição</th><th>Origem</th><th>Valor</th></tr></thead><tbody>{extrato.map(m=><tr key={m.id}><td>{m.descricao}</td><td>{m.boleto_id?'Contas a pagar':'Movimentação bancária'}</td><td className={cent(m.valor)<0?'ev-bank-debito':'ev-bank-credito'}>{moeda(cent(m.valor))}</td></tr>)}</tbody></table>:<p>{conta?'Nenhuma movimentação nesta data.':'Cadastre uma conta para registrar movimentações.'}</p>)}
        {pdvDisponivel&&conta&&<section className="ev-bank-recebiveis">
          <h3>Repasses e cancelamentos · {conta.nome}</h3>
          {recebiveis.some(r=>r.banco_id===conta.id&&(!r.cancelado_em||r.confirmado_em))?<table><thead><tr><th>Previsão</th><th>Venda</th><th>Forma</th><th>Líquido previsto</th><th>Situação</th></tr></thead><tbody>
            {recebiveis.filter(r=>r.banco_id===conta.id&&(!r.cancelado_em||r.confirmado_em)).map(r=><tr key={r.pagamento_id}>
              <td>{dataBR(r.previsto_em)}</td><td>#{r.venda_numero}</td><td>{({pix:'Pix',credito:'Crédito',debito:'Débito'})[r.forma]}</td>
              <td>{r.liquido_previsto==null?'A conferir':moeda(cent(r.liquido_previsto))}</td>
              <td>{r.cancelado_em?'Venda cancelada · conferir devolução no extrato':<button type="button" disabled={busy||r.previsto_em>hoje()} onClick={()=>F({acao:'confirmar_repasse_pdv',pagamento_id:r.pagamento_id,data:hoje(),valor:r.liquido_previsto==null?'':Number(r.liquido_previsto).toFixed(2),referencia:''})}>Confirmar crédito</button>}</td>
            </tr>)}
          </tbody></table>:<p>Nenhum repasse pendente ou cancelamento com crédito registrado.</p>}
        </section>}
        {!!semVinculo.length&&<details><summary>{semVinculo.length} baixa(s) sem conta vinculada nesta data</summary><ul>{semVinculo.map(b=><li key={b.id}>{b.descricao} · {b.valor_pago==null?'Valor indisponível':moeda(cent(b.valor_pago))}</li>)}</ul></details>}
      </div>}
    </main>
    <footer className="ev-bank-rodape"><button className="ev-bank-secundario" disabled={busy} onClick={fechar}>Fechar (Esc)</button></footer>
  </section><style jsx global>{`
    .ev-bank-overlay{position:fixed;inset:0;z-index:3500;background:#07162f88;backdrop-filter:blur(5px);display:grid;place-items:center;padding:16px}
    .ev-bank{width:min(1100px,95vw);max-height:92vh;background:#fff;color:#10264c;border-radius:14px;overflow:hidden;display:flex;flex-direction:column}
    .ev-bank main{padding:18px;overflow:auto}
    .ev-bank button{background:#10264c;color:#fff;border:0;border-radius:8px;padding:10px;cursor:pointer}
    .ev-bank button:disabled{opacity:.55;cursor:not-allowed}
    .ev-bank-cards,.ev-bank-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,195px),1fr));gap:12px;margin:0 0 16px}
    .ev-bank-fields{border:0;padding:0;min-width:0}.ev-bank-cards button,.ev-bank-total{background:#f4f7fb;color:#10264c;border:1px solid #dbe4ef;text-align:left;padding:13px;border-radius:9px}
    .ev-bank-cards button[aria-pressed=true]{background:#e4efff;border-color:#6593d3}.ev-bank-cards strong{display:block;font-size:22px;margin-top:5px}
    .ev-bank-identificador{display:grid;grid-template-columns:minmax(0,1fr) 58px;gap:8px}.ev-bank-fields label{display:grid;gap:5px;min-width:0}.ev-bank input,.ev-bank select{min-width:0;padding:8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;color:#10264c}
    .ev-bank-actions,.ev-bank-form-acoes{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:16px}
    .ev-bank-table,.ev-bank table{width:100%;border-collapse:collapse}.ev-bank th,.ev-bank td{text-align:left;padding:10px;border-bottom:1px solid #dbe4ef}
    .ev-bank th:last-child,.ev-bank td:last-child{text-align:right}.ev-bank-debito{color:#b91c1c}.ev-bank-credito{color:#087843}
    .ev-bank-rodape{display:flex;justify-content:flex-end;padding:12px 18px;border-top:1px solid #dbe4ef}
  `}</style></div>;
}
