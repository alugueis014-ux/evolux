"use client";

import { useEffect } from "react";

export default function SemPreenchimentoAutomatico() {
  useEffect(() => {
    function preparar(evento: Event) {
      if (!(evento.target instanceof Element)) return;
      const campo = evento.target.closest("input:not([type=hidden]), textarea");
      if (campo?.getAttribute("autocomplete") !== "off") campo?.setAttribute("autocomplete", "off");
      const formulario = (campo as HTMLInputElement | HTMLTextAreaElement | null)?.form;
      if (formulario?.getAttribute("autocomplete") !== "off") formulario?.setAttribute("autocomplete", "off");
    }
    // Só toca no campo que o usuário já está usando, após a hidratação.
    document.addEventListener("pointerdown", preparar, true);
    document.addEventListener("focusin", preparar, true);
    return () => {
      document.removeEventListener("pointerdown", preparar, true);
      document.removeEventListener("focusin", preparar, true);
    };
  }, []);
  return null;
}
