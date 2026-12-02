# Frete por faixa de CEP — Spec

Card: #202 · Status: aprovada

## Requisitos & critérios de aceite

- R1. O frete sai da faixa em que o CEP cai.
- R2. CEP fora de todas as faixas é recusado com erro claro.

## Implementação

Tabela `FAIXAS` e `calcularFrete` em `src/frete/faixas.ts`.

## Plano de testes

Um CEP por faixa devolve o valor da faixa; CEP 0 lança erro.
