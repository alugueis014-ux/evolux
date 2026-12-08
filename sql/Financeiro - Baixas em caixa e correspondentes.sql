begin;

create table if not exists public.evolux_baixas_origens (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  boleto_id uuid not null references public.evolux_contas_pagar(id),
  operador_id uuid not null,
  origem text not null check (origem in ('caixa','correspondente')),
  caixa_turno_id uuid references public.caixa_turnos(id),
  correspondente text,
  referencia text,
  valor numeric(14,2) not null check (valor > 0),
  criado_em timestamptz not null default now(),
  estornado_em timestamptz,
  estornado_por uuid
);
create unique index if not exists evolux_baixas_origens_ativa
  on public.evolux_baixas_origens(empresa_id,boleto_id) where estornado_em is null;

create table if not exists public.evolux_correspondente_repasses (
  id uuid primary key,
  empresa_id uuid not null,
  baixa_id uuid not null references public.evolux_baixas_origens(id),
  operador_id uuid not null,
  caixa_turno_id uuid references public.caixa_turnos(id),
  banco_id uuid references public.evolux_bancos(id),
  data date not null,
  valor numeric(14,2) not null check (valor > 0),
  referencia text,
  criado_em timestamptz not null default now(),
  estornado_em timestamptz,
  estornado_por uuid,
  check ((caixa_turno_id is null) <> (banco_id is null))
);
create index if not exists evolux_correspondente_repasses_baixa
  on public.evolux_correspondente_repasses(empresa_id,baixa_id);

alter table public.evolux_baixas_origens enable row level security;
alter table public.evolux_correspondente_repasses enable row level security;
revoke all on public.evolux_baixas_origens, public.evolux_correspondente_repasses from public, anon, authenticated, service_role;
grant select on public.evolux_baixas_origens, public.evolux_correspondente_repasses to service_role;

create or replace function public.evolux_baixa_movimentar_gaveta(
  p_empresa uuid, p_usuario uuid, p_turno uuid, p_data date, p_tipo text, p_valor numeric, p_motivo text
) returns void language plpgsql security definer set search_path='' as $$
declare
  turno public.caixa_turnos%rowtype;
  saldo numeric;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select t.* into turno from public.caixa_turnos t where t.id=p_turno and t.empresa_id=p_empresa for update;
  if not found or turno.situacao<>'aberto' or turno.fechado_em is not null or p_data is distinct from hoje
    or exists(select 1 from public.evolux_caixa_revisoes r where r.caixa_turno_id=p_turno and r.status in ('pendente','aprovado')) then
    raise exception 'Selecione um caixa aberto e disponível. A movimentação em dinheiro precisa ser registrada na data de hoje.';
  end if;
  if p_tipo='sangria' then
    select turno.saldo_inicial
      + coalesce((select sum(p.valor) from public.venda_pagamentos p join public.vendas v on v.id=p.venda_id
          where v.caixa_turno_id=p_turno and v.empresa_id=p_empresa and v.situacao='concluida' and p.forma='dinheiro'),0)
      - coalesce((select sum(v.troco) from public.vendas v where v.caixa_turno_id=p_turno and v.empresa_id=p_empresa and v.situacao='concluida'),0)
      + coalesce((select sum(case m.tipo when 'sangria' then -m.valor when 'suprimento' then m.valor else 0 end)
          from public.caixa_movimentacoes m where m.caixa_turno_id=p_turno and m.empresa_id=p_empresa),0)
      + coalesce((select sum(p.valor) from public.troca_pagamentos_diferenca p where p.caixa_turno_id=p_turno and p.forma='dinheiro' and p.empresa_id=p_empresa),0)
      - coalesce((select sum(r.valor) from public.troca_reembolsos r where r.caixa_turno_id=p_turno and r.forma='dinheiro' and r.empresa_id=p_empresa and r.situacao='confirmado'),0)
      + coalesce((select sum(c.valor) from public.evolux_crediario_recebimentos c join public.evolux_crediario d on d.venda_id=c.venda_id
          where c.caixa_turno_id=p_turno and d.empresa_id=p_empresa and c.forma='dinheiro'),0)
    into saldo;
    if saldo is null or p_valor>saldo then raise exception 'O saldo esperado na gaveta é insuficiente para este pagamento.'; end if;
  end if;
  insert into public.caixa_movimentacoes(empresa_id,caixa_turno_id,operador_id,tipo,valor,motivo)
  values(p_empresa,p_turno,p_usuario,p_tipo,p_valor,p_motivo);
end;
$$;
revoke all on function public.evolux_baixa_movimentar_gaveta(uuid,uuid,uuid,date,text,numeric,text) from public, anon, authenticated, service_role;

create or replace function public.evolux_conta_baixa_financeira(
  p_empresa uuid,p_operador uuid,p_usuario uuid,p_acao text,p_dados jsonb
) returns void language plpgsql security definer set search_path='' as $$
declare
  t public.evolux_contas_pagar%rowtype;
  baixa public.evolux_baixas_origens%rowtype;
  repasse public.evolux_correspondente_repasses%rowtype;
  origem text:=p_dados->>'origem';
  nome text:=nullif(btrim(p_dados->>'correspondente'),'');
  ref text:=nullif(btrim(p_dados->>'referencia'),'');
  data_mov date;
  hoje date:=(now() at time zone 'America/Sao_Paulo')::date;
  valor_mov numeric;
  turno_id uuid:=nullif(p_dados->>'caixa_turno_id','')::uuid;
  conta_id uuid:=nullif(p_dados->>'banco_id','')::uuid;
  chave uuid:=nullif(p_dados->>'chave','')::uuid;
  destino text;
begin
  if not exists(select 1 from public.evolux_funcionarios f where f.id=p_operador and f.empresa_id=p_empresa and f.ativo and f.papel='administrador')
    or not exists(select 1 from public.empresa_usuarios eu where eu.empresa_id=p_empresa and eu.usuario_id=p_usuario) then
    raise exception 'Acesso restrito à administração.';
  end if;
  if length(coalesce(ref,''))>160 then raise exception 'A referência deve ter até 160 caracteres.'; end if;
  select * into t from public.evolux_contas_pagar where id=(p_dados->>'id')::uuid and empresa_id=p_empresa for update;
  if not found then raise exception 'Conta a pagar inexistente.'; end if;
  select * into baixa from public.evolux_baixas_origens where boleto_id=t.id and empresa_id=p_empresa and estornado_em is null for update;

  if p_acao='baixar' then
    if origem='banco' then
      perform public.evolux_banco_operacao(p_empresa,p_operador,'baixar',p_dados);
      return;
    end if;
    if origem is null or origem not in ('caixa','correspondente') then raise exception 'Selecione a origem do pagamento.'; end if;
    if origem='correspondente' and (nome is null or length(nome)>100) then raise exception 'Informe o nome do correspondente.'; end if;
    if origem='caixa' and p_dados->>'forma_pagamento' is distinct from 'Dinheiro' then raise exception 'O pagamento pela gaveta deve ser em dinheiro.'; end if;
    perform public.evolux_boleto_operacao(p_empresa,p_operador,'baixar',p_dados);
    select * into t from public.evolux_contas_pagar where id=t.id and empresa_id=p_empresa;
    if origem='caixa' then
      perform public.evolux_baixa_movimentar_gaveta(p_empresa,p_usuario,turno_id,t.pago_em,'sangria',t.valor_pago,'Pagamento de conta: '||t.descricao);
    end if;
    insert into public.evolux_baixas_origens(empresa_id,boleto_id,operador_id,origem,caixa_turno_id,correspondente,referencia,valor)
    values(p_empresa,t.id,p_operador,origem,case when origem='caixa' then turno_id end,case when origem='correspondente' then nome end,ref,t.valor_pago);
  elsif p_acao='estornar' then
    if baixa.id is null then
      perform public.evolux_banco_operacao(p_empresa,p_operador,'estornar',p_dados);
      return;
    end if;
    if exists(select 1 from public.evolux_correspondente_repasses r where r.baixa_id=baixa.id and r.estornado_em is null) then
      raise exception 'Estorne os repasses ativos antes de estornar a baixa da conta.';
    end if;
    if baixa.origem='caixa' then
      perform public.evolux_baixa_movimentar_gaveta(p_empresa,p_usuario,baixa.caixa_turno_id,hoje,'suprimento',baixa.valor,'Estorno de pagamento: '||t.descricao);
    end if;
    perform public.evolux_boleto_operacao(p_empresa,p_operador,'estornar',p_dados);
    update public.evolux_baixas_origens set estornado_em=now(),estornado_por=p_operador where id=baixa.id;
  elsif p_acao in ('repassar','estornar_repasse') then
    if baixa.id is null or baixa.origem<>'correspondente' or t.situacao<>'pago' then raise exception 'A conta não tem adiantamento ativo de correspondente.'; end if;
    destino:='Repasse ao correspondente '||baixa.correspondente||' · '||t.descricao;
    if chave is null then raise exception 'Identificação do repasse inválida.'; end if;
    select * into repasse from public.evolux_correspondente_repasses where id=chave and empresa_id=p_empresa and baixa_id=baixa.id for update;
    if p_acao='estornar_repasse' then
      if repasse.id is null then raise exception 'Repasse não encontrado.'; end if;
      if repasse.estornado_em is not null then return; end if;
      if repasse.caixa_turno_id is not null then
        perform public.evolux_baixa_movimentar_gaveta(p_empresa,p_usuario,repasse.caixa_turno_id,hoje,'suprimento',repasse.valor,'Estorno de '||destino);
      else
        perform public.evolux_banco_operacao(p_empresa,p_operador,'entrada',jsonb_build_object('banco_id',repasse.banco_id,'data',hoje,'valor',repasse.valor,'descricao','Estorno de '||destino));
      end if;
      update public.evolux_correspondente_repasses set estornado_em=now(),estornado_por=p_operador where id=repasse.id;
      return;
    end if;
    if repasse.id is not null then return; end if;
    data_mov:=(p_dados->>'data')::date;
    valor_mov:=(p_dados->>'valor_repasse')::numeric;
    if data_mov is null or data_mov>hoje or data_mov<t.pago_em or valor_mov is null or valor_mov<=0 or valor_mov<>round(valor_mov,2)
      or valor_mov>baixa.valor-coalesce((select sum(r.valor) from public.evolux_correspondente_repasses r where r.baixa_id=baixa.id and r.estornado_em is null),0) then
      raise exception 'Informe uma data válida e um valor de repasse até o saldo em aberto.';
    end if;
    if origem='caixa' then
      perform public.evolux_baixa_movimentar_gaveta(p_empresa,p_usuario,turno_id,data_mov,'sangria',valor_mov,destino);
    elsif origem='banco' then
      perform public.evolux_banco_operacao(p_empresa,p_operador,'saida',jsonb_build_object('banco_id',conta_id,'data',data_mov,'valor',valor_mov,'descricao',destino));
    else raise exception 'Selecione a origem do repasse.';
    end if;
    insert into public.evolux_correspondente_repasses(id,empresa_id,baixa_id,operador_id,caixa_turno_id,banco_id,data,valor,referencia)
    values(chave,p_empresa,baixa.id,p_operador,case when origem='caixa' then turno_id end,case when origem='banco' then conta_id end,data_mov,valor_mov,ref);
  else
    raise exception 'Operação inválida.';
  end if;
end;
$$;
revoke all on function public.evolux_conta_baixa_financeira(uuid,uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.evolux_conta_baixa_financeira(uuid,uuid,uuid,text,jsonb) to service_role;
notify pgrst, 'reload schema';

commit;
