-- Somente leitura: não altera vendas, parcelas ou caixas.
SELECT t.numero AS turno, t.situacao, f.nome AS operador,
       r.forma, count(*) AS recebimentos, sum(r.valor) AS total,
       sum(r.principal) AS principal, sum(r.encargos) AS encargos
FROM public.evolux_crediario_recebimentos r
JOIN public.evolux_crediario d ON d.venda_id=r.venda_id
LEFT JOIN public.caixa_turnos t ON t.id=r.caixa_turno_id AND t.empresa_id=d.empresa_id
LEFT JOIN public.evolux_funcionarios f ON f.id=r.funcionario_id AND f.empresa_id=d.empresa_id
GROUP BY t.numero,t.situacao,f.nome,r.forma
ORDER BY t.numero DESC NULLS FIRST,f.nome,r.forma;
