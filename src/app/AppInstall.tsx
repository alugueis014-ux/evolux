"use client";

import { useEffect } from "react";

export default function AppInstall() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(console.error);
    }
  }, []);

  // A instalação fica a cargo da interface nativa do navegador.
  return null;
}
