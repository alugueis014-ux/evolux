"use client";
import type { ComponentPropsWithRef, ChangeEvent } from "react";

type Props = ComponentPropsWithRef<"input"> & { scale?: number; decimalSeparator?: "." | ","; numeric?: boolean; permitirNegativo?:boolean };
export default function NumericInput({scale=2,decimalSeparator=",",numeric=true,permitirNegativo=false,value,onChange,onFocus,onKeyDown,type,min,max,step, ...rest}: Props) {
  if (!numeric) return <input {...rest} type={type} min={min} max={max} step={step} value={value} onChange={onChange} onFocus={onFocus} onKeyDown={onKeyDown}/>;
  const raw=String(value??"");
  const parsed=Number(decimalSeparator===","?raw.replace(/\./g,"").replace(",","."):raw);
  const display=scale===3?raw.replace(".",","):raw===""?"":Number.isFinite(parsed)?parsed.toLocaleString("pt-BR",{minimumFractionDigits:scale,maximumFractionDigits:scale}):raw;
  function change(e:ChangeEvent<HTMLInputElement>) {
    const text=e.target.value;
    if(scale===3){if(!/^\d*(?:[.,]\d{0,3})?$/.test(text))return;const next=text.replace(",",decimalSeparator);onChange?.({...e,target:{...e.target,value:next},currentTarget:{...e.currentTarget,value:next}} as ChangeEvent<HTMLInputElement>);return;}
    const digits=text.replace(/\D/g,"");
    if(digits.length>14)return;
    const n=digits?Number(digits)/10**scale:0;
    // Keep the original form's decimal convention and no thousands separator.
    const sinal=permitirNegativo&&text.trimStart().startsWith("-")?"-":"";
    const next=sinal+(digits?n.toFixed(scale).replace(".",decimalSeparator):"");
    onChange?.({...e,target:{...e.target,value:next},currentTarget:{...e.currentTarget,value:next}} as ChangeEvent<HTMLInputElement>);
  }
  return <input {...rest} type="text" inputMode={scale===3?"decimal":"numeric"} value={display} onChange={change} onFocus={e=>{onFocus?.(e);e.currentTarget.select();}} onKeyDown={onKeyDown}/>;
}
