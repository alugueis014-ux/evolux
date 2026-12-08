"use client";

import { useEffect, useRef, useState } from "react";
import { clienteEmpresa } from "@/lib/supabase-browser";
import NumericInput from "../NumericInput";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const db = url && key ? clienteEmpresa(url, key) : null;
const formato = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });

type Variacao = {
  id: string;
  descricao?: string | null;
  atributos: Record<string, string> | null;
  codigo_barras: string | null;
  estoque_atual: number;
  ativo: boolean;
};

function nome(v: Variacao) {
  return v.descricao ?? Object.entries(v.atributos ?? {}).map(([campo, valor]) => campo + ": " + valor).join(" · ");
}

type CamposGrade = { codigo: string; descricao: string; estoque: string; estoqueOriginal?: number };

function camposDaVariacao(v: Variacao): CamposGrade {
  return { codigo: v.codigo_barras ?? "", descricao: nome(v), estoque: String(v.estoque_atual) };
}

const camposNovaVariacao: CamposGrade = { codigo: "", descricao: "", estoque: "0" };
const prefixoRascunho = "nova-";

export default function GradeProduto({ empresaId, produtoId, codigoProduto, onCodigoProduto }: { empresaId: string; produtoId: string; codigoProduto: string | null; onCodigoProduto: (codigo: string) => void }) {
  const [codigoPrincipal, setCodigoPrincipal] = useState(codigoProduto);
  const [lista, setLista] = useState<Variacao[]>([]);
  const [rascunhos, setRascunhos] = useState<Record<string, CamposGrade>>({});
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const avisoSucesso = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mensagem) avisoSucesso.current?.scrollIntoView({ block: "nearest" });
  }, [mensagem]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [revisao, setRevisao] = useState(0);
  const [persistenciaDisponivel, setPersistenciaDisponivel] = useState(true);

  useEffect(() => {
    let vigente = true;
    async function carregar() {
      if (!db) {
        setErro("Supabase não configurado.");
        setCarregando(false);
        return;
      }
      const registros: Variacao[] = [];
      let esquemaAtualizado = true;
      for (let inicio = 0; vigente; inicio += 500) {
        const { data, error } = await db.from("produto_variacoes")
          .select(esquemaAtualizado ? "id,descricao,atributos,codigo_barras,estoque_atual,ativo" : "id,atributos,codigo_barras,estoque_atual,ativo")
          .eq("empresa_id", empresaId).eq("produto_id", produtoId)
          .order("created_at").order("id").range(inicio, inicio + 499).overrideTypes<Variacao[], { merge: false }>();
        if (!vigente) return;
        if (error?.code === "42703" && esquemaAtualizado) {
          esquemaAtualizado = false;
          inicio -= 500;
          continue;
        }
        if (error) {
          setErro("Não foi possível carregar a grade: " + error.message);
          setCarregando(false);
          return;
        }
        registros.push(...data);
        if (data.length < 500) {
          const produto = await db.from("produtos").select("codigo_barras")
            .eq("empresa_id", empresaId).eq("id", produtoId).maybeSingle();
          if (!vigente) return;
          if (produto.data) {
            setCodigoPrincipal(produto.data.codigo_barras);
            if(produto.data.codigo_barras)onCodigoProduto(produto.data.codigo_barras);
          }
          setLista(registros);
          setPersistenciaDisponivel(esquemaAtualizado);
          setCarregando(false);
          return;
        }
      }
    }
    void carregar();
    return () => { vigente = false; };
  }, [empresaId, produtoId, revisao, onCodigoProduto]);

  function alterarCampo(id: string, base: CamposGrade, campo: keyof CamposGrade, valor: string) {
    setMensagem("");
    setRascunhos(atuais => ({ ...atuais, [id]: { ...base, ...atuais[id], [campo]: valor } }));
  }

  function cancelar(id: string) {
    setRascunhos(atuais => {
      const restantes = { ...atuais };
      delete restantes[id];
      return restantes;
    });
    setErro("");
  }

  async function gravarGrade(alvos: { id: string; v: Variacao | null }[], mudarSituacao = false) {
    if (!db || salvando || carregando || !alvos.length) return;
    const envios = [];
    for (const { id, v } of alvos) {
      const campos = rascunhos[id];
      const codigo = campos?.codigo.trim() ?? "";
      const descricao = campos?.descricao.trim() ?? "";
      const estoque = campos?.estoque.trim() ?? "";
      const quantidade = Number(estoque.replace(",", "."));
      const referencia = descricao || codigo || (v ? nome(v) : "Nova variação");
      if (!mudarSituacao) {
        if (codigo && codigo === codigoPrincipal?.trim()) {
          setErro(referencia + ": use um código de barras diferente do código do produto principal (" + codigo + ").");
          return;
        }
        if (!codigo || !descricao) {
          setErro(referencia + ": preencha o código de barras e a descrição.");
          return;
        }
        if (!/^\d+(?:[.,]\d{1,3})?$/.test(estoque) || !Number.isFinite(quantidade)) {
          setErro(referencia + ": informe um estoque válido, com até três casas decimais.");
          return;
        }
      }
      const estoqueOriginal = campos?.estoqueOriginal ?? (v ? Number(v.estoque_atual) : null);
      const ajustar = !mudarSituacao && quantidade !== estoqueOriginal;
      envios.push({
        id,
        referencia,
        parametros: {
          p_empresa_id: empresaId,
          p_produto_id: produtoId,
          p_variacao_id: v?.id ?? null,
          p_codigo_barras: mudarSituacao ? null : codigo,
          p_descricao: mudarSituacao ? null : descricao,
          p_estoque: ajustar ? quantidade : null,
          p_estoque_anterior: ajustar ? estoqueOriginal : null,
          p_ativo: mudarSituacao ? !v?.ativo : null,
        },
      });
    }

    if (!persistenciaDisponivel) {
      setErro("Aplique a migração da Grade Flexível no Supabase para salvar.");
      return;
    }
    setSalvando(true);
    setErro("");
    setMensagem("");
    const gravados = new Set<string>();
    try {
      for (const { id, referencia, parametros } of envios) {
        const { error } = await db.rpc("evolux_gravar_grade_flexivel", parametros);
        if (error) {
          const motivo = error.code === "23505" && !error.message.includes("produto principal") ? "código de barras já cadastrado nesta empresa." : error.message;
          setErro(referencia + ": " + motivo + (gravados.size ? " As linhas já salvas foram mantidas." : ""));
          return;
        }
        gravados.add(id);
      }
      setMensagem(mudarSituacao ? "Situação da variação atualizada." : "Grade salva.");
    } finally {
      if (gravados.size) {
        setRascunhos(atuais => Object.fromEntries(Object.entries(atuais).filter(([id]) => !gravados.has(id))));
        setCarregando(true);
        setRevisao(atual => atual + 1);
      }
      setSalvando(false);
    }
  }
  const linhas = [
    ...lista.map(v => ({ id: v.id, v })),
    ...Object.keys(rascunhos).filter(id => id.startsWith(prefixoRascunho)).map(id => ({ id, v: null })),
  ];
  const total = linhas.reduce((saldo, { id, v }) => {
    if (v && !v.ativo) return saldo;
    const quantidade = Number(rascunhos[id]?.estoque.replace(",", ".") ?? v?.estoque_atual ?? 0);
    return saldo + (Number.isFinite(quantidade) && quantidade >= 0 ? quantidade : Number(v?.estoque_atual ?? 0));
  }, 0);
  const temRascunhos = Object.keys(rascunhos).length > 0;
  const ocupado = salvando || carregando;


  return <form id="ev-grade-form" className="ev-grade" aria-busy={ocupado} noValidate
    onKeyDown={e => {
      if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
    }}
    onSubmit={e => {
      e.preventDefault();
      void gravarGrade(linhas.filter(({ id }) => rascunhos[id]));
    }}>
    {mensagem && <div ref={avisoSucesso} role="status" className="ev-grade-success">
      <span aria-hidden="true">✓</span><strong>{mensagem}</strong>
    </div>}
    <div className="ev-grade-heading"><h3>Produto com grade</h3>
      {!carregando && <span>{lista.some(v => v.ativo) ? "Sim" : "Não"}</span>}
    </div>
    {codigoPrincipal?.trim() && <p className="ev-grade-message ev-grade-product-code">Código de barras do produto principal: <strong>{codigoPrincipal.trim()}</strong></p>}
    {!codigoPrincipal?.trim() && <p className="ev-grade-message ev-grade-product-code">O código de barras do produto principal será gerado ao salvar a grade.</p>}
    <div className="ev-grade-column-titles" aria-hidden="true"><span>Código de barras</span><span>Descrição</span><span>Estoque</span><span /></div>
    <ul className="ev-grade-list" aria-label="Variações do produto" role="list">
      {linhas.map(({ id, v }, indice) => {

        const base = v ? { ...camposDaVariacao(v), estoqueOriginal: Number(v.estoque_atual) } : camposNovaVariacao;
        const campos = rascunhos[id] ?? base;
        const referencia = v ? nome(v) || "variação " + (indice + 1) : "nova variação " + (indice + 1);
        return <li key={id} className={v && !v.ativo ? "ev-grade-inactive" : undefined}>
          <div className="ev-grade-row">
            <input aria-label={`Código de barras · ${referencia}`} placeholder="Código de barras" autoFocus={!v}
              name="codigo_barras" value={campos.codigo} disabled={ocupado}
              onChange={e => alterarCampo(id, base, "codigo", e.target.value)}
              onKeyDown={e => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.parentElement?.querySelector<HTMLInputElement>('input[name="descricao"]')?.focus();
              }} />
            <input aria-label={`Descrição · ${referencia}`} placeholder="Descrição" name="descricao"
              value={campos.descricao} disabled={ocupado} onChange={e => alterarCampo(id, base, "descricao", e.target.value)} />
            <NumericInput aria-label={`Estoque · ${referencia}`} placeholder="Estoque" scale={3} decimalSeparator="."
              type="number" min="0" step="0.001" value={campos.estoque} disabled={ocupado}
              onChange={e => alterarCampo(id, base, "estoque", e.target.value)} />
            {rascunhos[id] ? <div className="ev-grade-row-actions">
              <button type="button" className="ev-grade-cancel" disabled={ocupado} onClick={() => cancelar(id)}
                aria-label={`Descartar alterações · ${referencia}`} title="Descartar alterações">×</button>
              {persistenciaDisponivel && <button type="button" className="ev-grade-save" disabled={ocupado}
                onClick={() => void gravarGrade([{ id, v }])} aria-label={`Salvar variação · ${referencia}`} title="Salvar variação">✓</button>}
            </div> : v && (v.ativo ?
              <button type="button" className="ev-grade-disable" aria-label={`Desativar ${referencia}`} title="Desativar variação"
                disabled={ocupado || !!rascunhos[id] || !persistenciaDisponivel} onClick={() => void gravarGrade([{ id, v }], true)}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" />
                </svg>
              </button> :
              <button type="button" className="ev-grade-restore" disabled={ocupado || !!rascunhos[id] || !persistenciaDisponivel}
                onClick={() => void gravarGrade([{ id, v }], true)}>Reativar</button>)}
          </div>
        </li>;
      })}
    </ul>
    {!carregando && !linhas.length && !erro && <p className="ev-grade-empty">Nenhuma variação cadastrada.</p>}
    <button type="button" className="ev-grade-add" disabled={ocupado} onClick={() => {
      setMensagem("");
      const id = prefixoRascunho + crypto.randomUUID();
      setRascunhos(atuais => ({ ...atuais, [id]: camposNovaVariacao }));
      setErro("");
    }}><span aria-hidden="true">+</span> Adicionar variação</button>
    <div className="ev-grade-total"><strong>Estoque total {temRascunhos && <small>Prévia</small>}</strong><output aria-label="Estoque total das variações ativas">{carregando ? "…" : formato.format(total)}</output></div>
    {!persistenciaDisponivel && <p role="status" className="ev-grade-message">Modo de prévia. A migração da Grade Flexível habilita o salvamento no banco.</p>}

    {erro && <p role="alert" className="ev-grade-error">{erro}</p>}
    <style jsx>{`
      .ev-grade{color:#111827;font-size:14px}
      .ev-grade-heading,.ev-grade-total{display:flex;justify-content:space-between;align-items:center;gap:12px}
      .ev-grade-success{display:flex;align-items:center;gap:12px;margin:0 0 16px;padding:12px 15px;border:1px solid #9bd9ae;border-left:4px solid #178347;border-radius:9px;background:#eaf8ef;color:#14532d;font-size:16px}
      .ev-grade-success span{display:grid;place-items:center;width:25px;height:25px;border-radius:50%;background:#178347;color:white;font-weight:700}
      .ev-grade-heading{margin-bottom:17px}
      .ev-grade-heading h3,.ev-grade-total strong{margin:0;font-size:18px;font-weight:650}
      .ev-grade-heading span{border-radius:999px;padding:5px 17px;background:#f1f3f6;font-weight:600}
      .ev-grade-column-titles,.ev-grade-row{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,4fr) minmax(0,2fr) 72px;align-items:center;gap:clamp(6px,2vw,20px)}
      .ev-grade-column-titles{padding-bottom:10px;font-weight:600}
      .ev-grade-list{list-style:none;padding:0;margin:0}
      .ev-grade-list li{padding:8px 0;border-top:1px solid #eceff2}
      .ev-grade-row :global(input){width:100%;min-width:0;min-height:35px;border:1px solid #d5dae0;border-radius:999px!important;background:white;padding:6px 14px;font:inherit;color:inherit}
      :global(.ev-dashboard .ev-grade-modal) .ev-grade-row :global(input){border-radius:999px!important}
      .ev-grade-row :global(input[type=number]){appearance:textfield}
      .ev-grade-row :global(input::-webkit-inner-spin-button){appearance:none}
      .ev-grade :is(button,input):focus-visible{outline:2px solid #1765d5;outline-offset:2px}
      .ev-grade button{cursor:pointer;font:inherit;font-weight:600;background:white}
      .ev-grade button:disabled{cursor:not-allowed;opacity:.5}
      .ev-grade-row button{justify-self:center;min-height:35px;padding:4px;border:0;color:#0b2454}
      .ev-grade-row .ev-grade-disable{display:grid;place-items:center;width:40px;border-radius:8px;color:#cb2222}
      .ev-grade-disable:hover:not(:disabled){background:#fff1ef}
      .ev-grade-inactive :global(input){background:#f7f8fa;color:#5e6674}
      .ev-grade-row-actions{display:flex;justify-content:center;gap:4px}
      .ev-grade-total small{margin-left:6px;color:#526174;font-size:12px;font-weight:500}
      .ev-grade-row-actions .ev-grade-cancel{color:#64748b;background:#f1f3f6}
      .ev-grade-row-actions button{display:grid;place-items:center;width:31px;min-height:31px;border-radius:8px;font-size:18px;line-height:1}
      .ev-grade-row-actions .ev-grade-save{background:#0b2454;color:white;border-color:#0b2454}
      .ev-grade-add{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;min-height:43px;margin:12px 0 16px;border:1px solid #d5dae0;border-radius:999px;color:inherit}
      .ev-grade-add span{font-size:22px;font-weight:400;line-height:1}
      .ev-grade-total output{font-size:23px;font-weight:700;color:#06743d}
      .ev-grade-empty,.ev-grade-message,.ev-grade-error{margin:12px 0 0}
      .ev-grade-empty,.ev-grade-message{color:#526174}
      .ev-grade-error{color:#a32626}
      .ev-grade-product-code{margin:0 0 15px;font-size:13px}
      @media(max-width:500px){
        .ev-grade-column-titles,.ev-grade-row{grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) minmax(0,.65fr) 66px;font-size:12px}
        .ev-grade-column-titles span:last-child{min-width:32px}
        .ev-grade-row :global(input){padding-inline:7px}
        .ev-grade-row .ev-grade-disable{width:32px}
        .ev-grade-restore{max-width:52px;font-size:10px!important}
      }
    `}</style>
  </form>;
}
