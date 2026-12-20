/* =====================================================================
   CALENDÁRIO DE LANÇAMENTO DAS FERRAMENTAS (horário de Chicago)
   Antes da data, a ferramenta aparece como "surpresa" no índice e a página
   dela mostra só o aviso de quando chega. Na data, abre sozinha.
   Para ver antes da data: acrescente ?preview=1 ao endereço.
   ===================================================================== */
window.LANCAMENTOS = {
  "llc-scorp": "2026-12-20",
  "checklist": "2026-12-21",
  "milhagem":  "2026-12-22",
  "prazos":    "2026-12-23"
};
window.HOJE_CHICAGO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
window.TOOL_LIBERADA = function (id) {
  const d = window.LANCAMENTOS[id];
  return !d || window.HOJE_CHICAGO >= d || /[?&]preview=1/.test(location.search);
};
/* Na página da ferramenta: se ainda não chegou a data, troca o conteúdo pelo aviso */
window.TOOL_TRAVADA = function (id) {
  if (window.TOOL_LIBERADA(id)) return false;
  const d = window.LANCAMENTOS[id];
  const m = document.getElementById("conteudo");
  const pinta = () => {
    const en = document.documentElement.lang === "en";
    const dt = new Date(d + "T12:00:00").toLocaleDateString(en ? "en-US" : "pt-BR", { weekday: "long", day: "numeric", month: "long" });
    m.innerHTML = `<section class="fr-trava"><div class="wrap">
      <p class="eyebrow" style="color:var(--brown)">${en ? "Free tools" : "Ferramentas grátis"}</p>
      <h1>${en ? "This tool arrives " + dt + "." : "Esta ferramenta chega " + dt + "."}</h1>
      <p>${en ? "Come back on the date. In the meantime, the estimated tax calculator is already live." : "Volte na data. Enquanto isso, a calculadora de estimated tax já está no ar."}</p>
      <a class="btn btn-dark" href="tools/">${en ? "See the tools" : "Ver as ferramentas"}</a></div></section>`;
  };
  pinta();
  new MutationObserver(pinta).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  return true;
};
