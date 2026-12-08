export const controleZoomRelatorio = `<label class="report-zoom"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><select id="report-zoom" aria-label="Zoom do relatório"><option>75%</option><option>90%</option><option selected>100%</option><option>110%</option><option>125%</option><option>150%</option><option>175%</option><option>200%</option></select></label>`;
export const estiloZoomRelatorio = '.report-zoom{display:inline-flex;align-items:center;gap:6px;background:white;color:#112c54;border-radius:6px;padding:5px 10px}.report-zoom select{font:inherit;color:inherit}@media print{.report-paper{zoom:1!important}.report-zoom{display:none}}';
export function iniciarZoomRelatorio(w:Window){
  w.document.getElementById('report-zoom')?.addEventListener('change',e=>{
    const painel=w.document.querySelector<HTMLElement>('.report-paper');
    painel?.style.setProperty('zoom',String(parseInt((e.target as HTMLSelectElement).value,10)/100));
  });
}
