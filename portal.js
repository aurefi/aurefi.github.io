/* Aurea Financial — Área do cliente: painel, relatórios e conta */

// ===== Configuração =====
const SUPABASE_URL = "https://eslputtmlufvxhdanczy.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_-7TaudR-eu2t1e8L6qfgmw_i4cg6Ksa";  // chave publishable (é pública)
const BUCKET = "relatorios";        // uma pasta por cliente (o e-mail dele)
const DATA_FOLDER = "dados";        // dentro da pasta do cliente: exports do QuickBooks (P&L por mês)
const SUMMARY_TABLE = "resumo_mensal";
const PROFILE_TABLE = "perfil_cliente";
const ADMIN_TABLE = "admins";             // e-mails da Aurea que podem ver todas as contas (só leitura)  // nome da empresa e logo que o cliente define em Minha conta  // opcional: notas do mês e valores manuais
const TX_TABLE = "transacoes_mensal";     // quantidade de transações por mês (gravada pela automação mensal)
const PLAN_TABLE = "plano_cliente";       // plano atual do cliente; as faixas vêm da tabela "planos"
const TX_MONTHS = 6, TX_RULE = 3;
const DUV_TABLE = "duvidas";              // dúvidas de transações do mês (aba Pendências), publicadas pelos scripts da Aurea
const REC_MAX = 10 * 1024 * 1024;         // recibo: até 10 MB
const AL_TABLE = "alertas";               // alertas do Painel (sem resposta), publicados pelo script da Aurea         // meses no gráfico; meses seguidos fora da faixa para ajustar o plano

const $ = id => document.getElementById(id);
const T = k => (window.PAGE_DICT[currentLang] || window.PAGE_DICT.pt)[k] || k;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const isSmall = () => window.matchMedia("(max-width: 700px)").matches;
const swap = fn => (document.startViewTransition && !reduceMotion) ? document.startViewTransition(fn) : fn();
function reveal(el) { el.hidden = false; if (reduceMotion) return; el.classList.remove("in"); void el.offsetWidth; el.classList.add("in"); }

function showPre(v) { ["v-loading", "v-setup", "v-login", "v-novasenha"].forEach(id => $(id).hidden = id !== v); }

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !window.supabase) {
  showPre("v-setup");
} else {
  // entrada pelo link do e-mail: o Supabase devolve o login (ou o erro) no endereço; guardar antes de ele limpar
  const lkUrl = location.hash + location.search;
  const lkVeio = /access_token=|[?&]code=/.test(lkUrl), lkErro = /error_code=otp_expired|error=access_denied/.test(lkUrl);
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

  // ---------- Estado ----------
  let folder = "", data = {}, others = [], tx = { meses: {}, plano: null }, duv = [], pdMes = null, pdAberta = {};
  let page = "dash", selYear = null, selPeriod = "ytd", repYear = null, repMonth = null, showTable = false;

  // ---------- Formatação ----------
  const locale = () => currentLang === "en" ? "en-US" : "pt-BR";
  // formato dos números: "auto" segue o idioma; o cliente pode fixar 1.234,56 (Brasil) ou 1,234.56 (EUA) em Configurações
  const numLoc = () => { const f = (typeof cfg !== "undefined" && cfg && cfg.numeros) || "auto"; return f === "br" ? "pt-BR" : f === "us" ? "en-US" : locale(); };
  const numDec = () => numLoc() === "en-US" ? "." : ",";
  // valores em dólar escritos nos textos da Aurea (notas, pendências, recados): reescreve no formato escolhido
  const fmtTxt = t => t == null ? t : String(t).replace(/(US\$\s?|\$\s?)(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d.,]\d)/g, (m, pre, num) => {
    const k = Math.max(num.lastIndexOf("."), num.lastIndexOf(","));
    let dec = 0, inteiro = num, frac = "";
    if (k >= 0 && num.length - k - 1 <= 2) { inteiro = num.slice(0, k); frac = num.slice(k + 1); dec = 2; }
    const v = Number(inteiro.replace(/[.,]/g, "") + (frac ? "." + frac : ""));
    if (!isFinite(v)) return m;
    return pre + new Intl.NumberFormat(numLoc(), { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(v);
  });
  const money = v => v == null || isNaN(v) ? "—" : new Intl.NumberFormat(numLoc(), { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
  const short = v => { const a = Math.abs(v), s = v < 0 ? "-" : ""; return a >= 1e6 ? s + "$" + (a / 1e6).toFixed(1).replace(/\.0$/, "").replace(".", numDec()) + "M" : a >= 1e3 ? s + "$" + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, "").replace(".", numDec()) + "k" : s + "$" + Math.round(a); };
  const pct = v => (v >= 0 ? "+" : "") + v.toFixed(1).replace(".", numDec()) + "%";
  const mName = (y, m, style = "long") => { const s = new Date(y, m - 1, 1).toLocaleDateString(locale(), { month: style }).replace(".", ""); return s.charAt(0).toUpperCase() + s.slice(1); };
  const mTitle = k => { const [y, m] = k.split("-").map(Number); return currentLang === "en" ? `${mName(y, m)} ${y}` : `${mName(y, m)} de ${y}`; };
  const fmtSize = b => !b ? "" : b < 1048576 ? Math.round(b / 1024) + " KB" : (b / 1048576).toFixed(1) + " MB";
  const fmtDate = s => s ? new Date(s).toLocaleDateString(locale(), { day: "2-digit", month: "short", year: "numeric" }) : "";
  const ext = n => (n.split(".").pop() || "").slice(0, 4).toUpperCase();
  const isHtml = n => /\.html?$/i.test(n);   // relatórios interativos da Aurea (ex.: P&L traduzido)
  let viewerUrl = null;                       // endereço temporário do relatório interativo aberto
  // Idioma do relatório: "(traduzido)", " - PT" ou "[PT]" no nome = português; " - EN" ou "[EN]" = inglês; sem marca = inglês (QuickBooks)
  const LANG_PT = /traduzid|[\s_(\[-]PT(-BR)?[\])]?$/i, LANG_EN = /[\s_(\[-]EN[\])]?$/i;
  const fileLang = n => { const b = n.replace(/\.[^.]+$/, "").trim(); return LANG_PT.test(b) ? "pt" : "en"; };
  const FLAGS = {
    en: '<svg viewBox="0 0 19 10" aria-hidden="true"><rect width="19" height="10" fill="#B22234"/><path d="M0 1.15h19M0 2.69h19M0 4.23h19M0 5.77h19M0 7.31h19M0 8.85h19" stroke="#fff" stroke-width=".77"/><rect width="7.6" height="5.38" fill="#3C3B6E"/></svg>',
    pt: '<svg viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#009C3B"/><path d="M10 1.4L18.4 7 10 12.6 1.6 7z" fill="#FFDF00"/><circle cx="10" cy="7" r="3.4" fill="#002776"/><path d="M6.7 6.3c2.2-.5 4.6-.1 6.6 1.1" stroke="#fff" stroke-width=".6" fill="none"/></svg>'
  };
  const langLabel = l => currentLang === "en" ? (l === "pt" ? "Report in Portuguese" : "Report in English") : (l === "pt" ? "Relatório em português" : "Relatório em inglês");
  const cleanName = n => { const b = n.replace(/\.[^.]+$/, "").replace(/\s*[-_]?\s*\[?(PT(-BR)?|EN)\]?$/i, ""); return b.replace(/^\d{4}[-_ ]?\d{2}\s*[-_ ]*\s*/, "").replace(/_+/g, " ").trim() || b; };
  const keyFrom = n => { const m = n.match(/^(\d{4})[-_ ]?(0[1-9]|1[0-2])(?!\d)/); return m ? `${m[1]}-${m[2]}` : null; };
  const prevKey = k => { let [y, m] = k.split("-").map(Number); m--; if (!m) { m = 12; y--; } return `${y}-${String(m).padStart(2, "0")}`; };
  const slot = k => (data[k] = data[k] || { files: [], num: null, note: null });

  // ---------- Leitura do export do QuickBooks (P&L com colunas por mês) ----------
  const MONTHS = { jan:1, january:1, janeiro:1, feb:2, fev:2, february:2, fevereiro:2, mar:3, march:3, marco:3, "março":3, apr:4, abr:4, april:4, abril:4,
    may:5, mai:5, maio:5, jun:6, june:6, junho:6, jul:7, july:7, julho:7, aug:8, ago:8, august:8, agosto:8, sep:9, sept:9, set:9, september:9, setembro:9,
    oct:10, out:10, october:10, outubro:10, nov:11, november:11, novembro:11, dec:12, dez:12, december:12, dezembro:12 };
  function headerKey(cell) {
    if (cell == null) return null;
    const s = String(cell).toLowerCase();
    if (/total/.test(s)) return null;
    const y = s.match(/(19|20)\d{2}/), w = s.match(/[a-zçã]+/g);
    if (!y || !w) return null;
    const m = w.map(x => MONTHS[x]).find(Boolean);
    return m ? `${y[0]}-${String(m).padStart(2, "0")}` : null;
  }
  const toNum = v => {
    if (v == null || v === "") return null;
    if (typeof v === "number") return v;
    let s = String(v).trim(), neg = /^\(.*\)$/.test(s) || /^-/.test(s);
    s = s.replace(/[^0-9.,]/g, "");
    if (!s) return null;
    if (/,\d{2}$/.test(s) && !/\.\d{2}$/.test(s)) s = s.replace(/\./g, "").replace(",", "."); else s = s.replace(/,/g, "");
    const n = parseFloat(s); return isNaN(n) ? null : (neg ? -n : n);
  };
  function parsePL(rows) {
    let hi = -1, cols = {};
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const c = {}; (rows[i] || []).forEach((cell, j) => { const k = j > 0 ? headerKey(cell) : null; if (k) c[j] = k; });  // coluna 0 = descrições
      if (Object.keys(c).length) { hi = i; cols = c; break; }
    }
    if (hi < 0) return {};
    const find = re => rows.slice(hi + 1).find(r => r && re.test(String(r[0] == null ? "" : r[0]).trim().toLowerCase()));
    const rInc = find(/^total (for )?income$/), rCogs = find(/^total (for )?(cost of goods sold|cost of sales|cogs)$/),
          rExp = find(/^total (for )?expenses$/), rOth = find(/^total (for )?other expenses?$/), rNet = find(/^net (income|profit|earnings)$/);
    const out = {};
    Object.entries(cols).forEach(([j, k]) => {
      const g = r => r ? toNum(r[j]) : null;
      const inc = g(rInc), exp = [g(rCogs), g(rExp), g(rOth)].filter(v => v != null);
      const despesas = exp.length ? exp.reduce((a, b) => a + b, 0) : null;
      let net = g(rNet); if (net == null && inc != null && despesas != null) net = inc - despesas;
      // meses zerados (antes de o cliente começar) são ignorados
      if ([inc, despesas, net].some(v => v != null && Math.abs(v) > 0.004)) out[k] = { receita: inc, despesas, lucro: net, cogs: g(rCogs) };
    });
    return out;
  }

  // ---------- Carregar tudo ----------
  async function loadAll(email) {
    folder = email.toLowerCase(); data = {}; others = [];
    const asFile = (f, path) => ({ path, name: f.name, date: f.created_at || f.updated_at, size: f.metadata && f.metadata.size });
    const root = await sb.storage.from(BUCKET).list(folder, { limit: 1000, sortBy: { column: "name", order: "desc" } });
    if (root.error) throw root.error;
    const items = (root.data || []).filter(f => f.name !== ".emptyFolderPlaceholder");
    const monthFolders = [];
    let dataDir = null;  // nome real da pasta de dados (aceita "dados", "Dados"...)
    items.forEach(f => {
      if (!f.id) { if (f.name.toLowerCase() === DATA_FOLDER) dataDir = f.name; else if (keyFrom(f.name)) monthFolders.push(f.name); return; }
      const k = keyFrom(f.name), file = asFile(f, folder + "/" + f.name);
      if (k) slot(k).files.push(file); else others.push(file);
    });
    await Promise.all(monthFolders.map(async sf => {
      const r = await sb.storage.from(BUCKET).list(folder + "/" + sf, { limit: 200 });
      (r.data || []).filter(f => f.id && f.name !== ".emptyFolderPlaceholder").forEach(f => slot(keyFrom(sf)).files.push(asFile(f, folder + "/" + sf + "/" + f.name)));
    }));
    // Exports do QuickBooks na pasta "dados" (os mais novos têm prioridade)
    if (dataDir && window.XLSX) {
      const r = await sb.storage.from(BUCKET).list(folder + "/" + dataDir, { limit: 100, sortBy: { column: "updated_at", order: "asc" } });
      const files = (r.data || []).filter(f => f.id && /\.(xlsx|xls|csv)$/i.test(f.name));
      for (const f of files) {
        try {
          const dl = await sb.storage.from(BUCKET).download(folder + "/" + dataDir + "/" + f.name);
          if (dl.error) continue;
          const buf = await dl.data.arrayBuffer();
          const wb = /\.csv$/i.test(f.name) ? XLSX.read(new TextDecoder().decode(buf), { type: "string" }) : XLSX.read(buf, { type: "array" });
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
          Object.entries(parsePL(rows)).forEach(([k, v]) => { slot(k).num = v; });
        } catch (e) { /* arquivo ignorado */ }
      }
    }
    // Tabela opcional: nota do mês e valores manuais (usados quando não há export)
    const s = await sb.from(SUMMARY_TABLE).select("mes,receita,despesas,lucro_liquido,observacao").eq("cliente_email", folder);
    if (!s.error) (s.data || []).forEach(r => {
      if (!/^\d{4}-\d{2}$/.test(r.mes)) return;
      const d = slot(r.mes);
      if (r.observacao) d.note = r.observacao;
      if (!d.num && (r.receita != null || r.despesas != null || r.lucro_liquido != null)) {
        const rc = r.receita != null ? +r.receita : null, dp = r.despesas != null ? +r.despesas : null;
        d.num = { receita: rc, despesas: dp, lucro: r.lucro_liquido != null ? +r.lucro_liquido : (rc != null && dp != null ? rc - dp : null) };
      }
    });
    const rt = await sb.from(SUMMARY_TABLE).select("mes,retiradas").eq("cliente_email", folder);
    if (!rt.error) (rt.data || []).forEach(r => { if (/^\d{4}-\d{2}$/.test(r.mes) && r.retiradas != null) slot(r.mes).draw = +r.retiradas; });
    await loadTx();
    await loadDuvidas();
    await loadAlertas();
    await loadNatal();
    await loadInd();
    await loadImposto();
    await loadInvoices();
    await loadOrc();
  }

  // Transações por mês + plano atual (se as tabelas ainda não existirem, o cartão mostra o aviso de vazio)
  async function loadTx() {
    tx = { meses: {}, plano: null };
    try {
      const [t, p] = await Promise.all([
        sb.from(TX_TABLE).select("mes,quantidade").eq("cliente_email", folder),
        sb.from(PLAN_TABLE).select("plano, planos(nome,minimo,maximo)").eq("cliente_email", folder).maybeSingle()
      ]);
      if (!t.error) (t.data || []).forEach(r => { if (/^\d{4}-\d{2}$/.test(r.mes) && r.quantidade != null) tx.meses[r.mes] = +r.quantidade; });
      if (!p.error && p.data && p.data.planos) { const f = p.data.planos; tx.plano = { nome: f.nome, min: f.minimo, max: f.maximo }; }
    } catch (e) { /* sem dados de transações */ }
  }

  const years = () => [...new Set(Object.keys(data).map(k => k.slice(0, 4)))].sort().reverse();
  const numYears = () => [...new Set(Object.keys(data).filter(k => data[k].num).map(k => k.slice(0, 4)))].sort().reverse();

  // ---------- Navegação ----------
  function go(p) {
    if (p === "ind" && !parceiro && !ntTem()) p = "dash";   // aba só existe para parceiros e para quem tem o presente de Natal
    if (impSo() && ["dash", "reports", "pend"].includes(p)) p = "imp";   // cliente só de imposto: a aba Imposto é a página inicial
    if (p === "imp" && !impTem()) p = "dash";
    if (p === "inv" && !invTem()) p = impSo() ? "imp" : "dash";
    if (p === "orc" && !orcTem()) p = impSo() ? "imp" : "dash";
    page = p;
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("on", b.dataset.page === p));
    if (typeof maisOn === "function") maisOn();
    $("app-title").textContent = T({ dash: "nav_dash", reports: "nav_reports", pend: "nav_pend", estella: "al_t", imp: "imp_t", inv: "inv_t", orc: "orc_t", ind: "ind_t", account: "nav_account", config: "nav_config" }[p]);
    ["dash", "reports", "pend", "estella", "imp", "inv", "orc", "ind", "account", "config"].forEach(x => { if (x !== p) $("p-" + x).hidden = true; });
    if (p === "dash") renderDash(); if (p === "reports") renderReports(); if (p === "pend") renderPend(); if (p === "estella") renderAlertas(); if (p === "config") renderCfg(); if (p === "ind") renderInd(); if (p === "imp") renderImp(); if (p === "inv") renderInv(); if (p === "orc") { orcEd = null; orcMsg = orcErro = ""; renderOrc(); }
    pendBadge(); alBadge();
    reveal($("p-" + p));
    if (p === "account") renderTx();   // depois de aparecer, para o gráfico medir a largura certa
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  }
  document.querySelectorAll(".nav-btn").forEach(b => b.addEventListener("click", () => swap(() => go(b.dataset.page))));
  document.querySelectorAll("[data-goto]").forEach(b => b.addEventListener("click", () => swap(() => go(b.dataset.goto))));

  // Celular: barra embaixo com Painel, Relatórios, Pendências, Estella e "Mais" (Indicações, Minha conta, Configurações)
  const mqNav = window.matchMedia("(max-width:900px)");
  const navLinks = document.querySelector(".side-links"), navMaisBtn = $("nav-more"), navSheet = $("nav-sheet");
  const NAV_MAIS = ["imp", "inv", "orc", "ind", "account", "config"];
  const navMais = NAV_MAIS.map(p => document.querySelector(`.nav-btn[data-page="${p}"]`));
  function maisOn() {   // pode rodar antes da barra existir: não depende das constantes acima
    const m = $("nav-more"); if (!m) return;
    const soImp = document.body.classList.contains("so-imposto");
    m.classList.toggle("on", ["imp", "inv", "ind", "account", "config"].filter(p => !(soImp && p === "imp")).some(p => { const b = document.querySelector(`.nav-btn[data-page="${p}"]`); return b && b.classList.contains("on"); }));
  }
  function fecharMais() { navSheet.hidden = true; navMaisBtn.setAttribute("aria-expanded", "false"); }
  function arrumarNav() {
    const soImp = document.body.classList.contains("so-imposto");
    navMais.forEach((b, i) => mqNav.matches && !(soImp && NAV_MAIS[i] === "imp") ? navSheet.insertBefore(b, $("nav-sheet-back")) : navLinks.insertBefore(b, navMaisBtn));
    fecharMais(); maisOn();
  }
  navMaisBtn.addEventListener("click", e => {
    e.stopPropagation();
    const abrir = navSheet.hidden; navSheet.hidden = !abrir; navMaisBtn.setAttribute("aria-expanded", String(abrir));
  });
  navSheet.addEventListener("click", e => { if (e.target.closest(".nav-btn")) fecharMais(); });
  document.addEventListener("click", e => { if (!navSheet.hidden && !navSheet.contains(e.target)) fecharMais(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !navSheet.hidden) { fecharMais(); navMaisBtn.focus(); } });
  (mqNav.addEventListener ? mqNav.addEventListener("change", arrumarNav) : mqNav.addListener(arrumarNav));
  arrumarNav();

  // ---------- Painel ----------
  function renderDash() {
    const ys = numYears();
    $("dash-empty").hidden = !!ys.length; $("dash-body").hidden = !ys.length;
    const fy = $("f-year"), fp = $("f-period");
    if (!ys.length) { fy.parentElement.hidden = fp.parentElement.hidden = true; renderDashFiles(null); return; }
    fy.parentElement.hidden = fp.parentElement.hidden = false;
    if (!selYear || !ys.includes(selYear)) selYear = ys[0];
    fy.innerHTML = ys.map(y => `<option value="${y}"${y === selYear ? " selected" : ""}>${y}</option>`).join("");
    const mk = Object.keys(data).filter(k => k.startsWith(selYear) && data[k].num).sort();
    if (selPeriod !== "ytd" && !mk.includes(selPeriod)) selPeriod = "ytd";
    // Acumulado do ano: soma os meses fechados. Se faltar mês no meio (ex.: Jan–Mar e Nov), os trechos
    // aparecem separados e um aviso diz quais meses ainda estão em fechamento.
    const faixasDe = nums => { const f = []; nums.forEach(n => { const u = f[f.length - 1]; if (u && n === u[1] + 1) u[1] = n; else f.push([n, n]); }); return f; };
    const faixaTxt = f => f.map(([a, b]) => a === b ? mName(+selYear, a, "short") : `${mName(+selYear, a, "short")}–${mName(+selYear, b, "short")}`)
      .reduce((s, t, i, arr) => !i ? t : s + (i === arr.length - 1 ? (currentLang === "en" ? " and " : " e ") : ", ") + t, "");
    const nums = mk.map(k => +k.slice(5)), faixas = faixasDe(nums);
    const rng = mk.length ? faixaTxt(faixas) : "";
    const buracos = [];
    for (let n = nums[0]; n <= nums[nums.length - 1]; n++) if (!nums.includes(n)) buracos.push(n);
    fp.innerHTML = `<option value="ytd">${T("ytd")}${rng ? ` (${rng})` : ""}</option>` + mk.slice().reverse().map(k => `<option value="${k}"${k === selPeriod ? " selected" : ""}>${mName(+k.slice(0, 4), +k.slice(5))}</option>`).join("");
    fp.value = selPeriod;

    // KPIs
    let cur, prev = null, sub;
    if (selPeriod === "ytd") {
      cur = mk.reduce((a, k) => { const n = data[k].num; ["receita", "despesas", "lucro"].forEach(f => { if (n[f] != null) a[f] = (a[f] || 0) + n[f]; }); return a; }, {});
      const last = mk[mk.length - 1];
      sub = mk.length === 1 ? mTitle(last) : T("months_in").replace("{n}", mk.length) + " · " + rng;
    } else {
      cur = data[selPeriod].num; prev = data[prevKey(selPeriod)] && data[prevKey(selPeriod)].num; sub = mTitle(selPeriod);
    }
    const margin = cur.receita ? cur.lucro / cur.receita * 100 : null;
    const tiles = [
      ["t_rev", cur.receita, prev && prev.receita, true, "rev"],
      ["t_exp", cur.despesas, prev && prev.despesas, false, "exp"],
      ["t_net", cur.lucro, prev && prev.lucro, true, "net"]
    ];
    $("kpis").innerHTML = "";
    tiles.forEach(([lab, v, p, upGood, cls]) => {
      const t = document.createElement("div"); t.className = "pcard kpi2 " + cls;
      let extra = "";
      if (selPeriod !== "ytd") {
        if (v != null && p != null && p !== 0) {
          const ch = (v - p) / Math.abs(p) * 100, good = ch === 0 ? null : (ch > 0) === upGood;
          extra = `<span class="d ${good == null ? "flat" : good ? "up" : "down"}">${ch > 0 ? "▲" : ch < 0 ? "▼" : "•"} ${pct(ch)} <small>${T("vs_prev")}</small></span>`;
        } else extra = `<span class="d flat">${T("noprev")}</span>`;
      }
      if (cls === "net" && margin != null) extra = `<span class="d flat">${T("margin")}: <b>${pct(margin).replace("+", "")}</b></span>` + extra;
      t.innerHTML = `<span class="kl"><i class="lg ${cls}"></i>${T(lab)}</span><span class="kv${v != null && v < 0 ? " neg" : ""}">${money(v)}</span><span class="ksub">${sub}</span>${extra}`;
      $("kpis").append(t);
    });

    // Aviso de meses faltando no acumulado
    let gap = $("ytd-gap");
    if (!gap) { gap = document.createElement("p"); gap.id = "ytd-gap"; gap.className = "adm-note ytd-gap"; $("kpis").after(gap); }
    gap.hidden = !(selPeriod === "ytd" && buracos.length);
    if (!gap.hidden) gap.textContent = T("ytd_gap").replace("{m}", faixaTxt(faixasDe(buracos)));

    // Nota
    const noteKey = selPeriod !== "ytd" ? selPeriod : mk.slice().reverse().find(k => data[k].note);
    const note = noteKey ? data[noteKey].note : null;
    $("note-card").hidden = !note; $("note-text").textContent = fmtTxt(note) || "";
    $("note-title").textContent = T("note_t") + (noteKey ? " · " + mName(+noteKey.slice(0, 4), +noteKey.slice(5)) : "");

    renderChart(mk);
    renderTable(mk);
    renderDashFiles(selPeriod !== "ytd" ? selPeriod : null);
  }
  $("f-year").addEventListener("change", e => swap(() => { selYear = e.target.value; selPeriod = "ytd"; renderDash(); }));
  $("f-period").addEventListener("change", e => swap(() => { selPeriod = e.target.value; renderDash(); }));

  function renderDashFiles(k) {
    let files, title;
    if (k) { files = data[k] ? data[k].files : []; title = T("files_t").replace("{p}", mTitle(k)); }
    else {
      // Acumulado do ano: todos os relatórios do último mês fechado
      const ult = Object.keys(data).filter(x => /^\d{4}-\d{2}$/.test(x) && data[x].files.length).sort().pop();
      files = ult ? data[ult].files.map(f => Object.assign({ month: ult }, f)) : [];
      title = ult ? T("files_t").replace("{p}", mTitle(ult)) : T("files_latest");
    }
    $("dash-files-t").textContent = title;
    fillFiles($("dash-files"), files, !k);
    $("dash-nofiles").hidden = !!files.length;
  }

  // ---------- Gráfico: receita e despesas (barras) + lucro (linha), um único eixo em US$ (topo = primeira linha redonda acima do maior valor) ----------
  let chartMode = "all", lastMk = [];   // "all" = receita, despesas e lucro; "net" = só o lucro líquido
  // mensal ou trimestral (lembra a escolha neste aparelho)
  let chartGrao = "mes"; try { if (localStorage.getItem("aurea_grao") === "tri") chartGrao = "tri"; } catch (e) {}
  document.querySelectorAll(".cgrao-b").forEach(b => b.addEventListener("click", () => {
    if (chartGrao === b.dataset.grao) return; chartGrao = b.dataset.grao;
    try { localStorage.setItem("aurea_grao", chartGrao); } catch (e) {}
    renderChart(lastMk); renderTable(lastMk);
  }));
  // sombra do ano anterior (mesma cor, tom bem mais claro), liga e desliga; lembra a escolha neste aparelho
  let chartAnt = true; try { if (localStorage.getItem("aurea_ant") === "0") chartAnt = false; } catch (e) {}
  $("cant").addEventListener("click", () => { chartAnt = !chartAnt; try { localStorage.setItem("aurea_ant", chartAnt ? "1" : "0"); } catch (e) {} renderChart(lastMk); });
  // pontos do gráfico: 12 meses ou 4 trimestres (somas de receita, despesas, lucro e retiradas)
  function chartPontos(y) {
    const mes = m => `${y}-${String(m).padStart(2, "0")}`;
    if (chartGrao !== "tri") return Array.from({ length: 12 }, (_, i) => { const k = mes(i + 1), d = data[k];
      return { k, ks: [k], m: i + 1, lab: mName(y, i + 1, "short"), n: d && d.num, draw: d && d.draw != null ? d.draw : null }; });
    return [1, 2, 3, 4].map(q => {
      const ks = [1, 2, 3].map(j => mes((q - 1) * 3 + j)), com = ks.filter(k => data[k] && data[k].num);
      const soma = c => { const v = com.map(k => data[k].num[c]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
      const dr = com.map(k => data[k].draw).filter(x => x != null);
      return { k: `${y}-T${q}`, ks, q, meses: com.length, lab: T("tri_lab").replace("{n}", q),
        n: com.length ? { receita: soma("receita"), despesas: soma("despesas"), lucro: soma("lucro") } : null,
        draw: com.length && dr.length === com.length ? dr.reduce((a, b) => a + b, 0) : null };
    });
  }
  document.querySelectorAll(".cmode-b").forEach(b => b.addEventListener("click", () => {
    if (chartMode === b.dataset.cmode) return; chartMode = b.dataset.cmode; renderChart(lastMk);
  }));
  // linhas do ano anterior no balão: valor de lá e a variação
  function impAntTip(p, soLucro, emPct, valor, fmtV, ya) {
    const varia = (a, b, inv) => a != null && b != null && b !== 0 ? ` <small class="${(a >= b) !== !!inv ? "up" : "down"}">${a >= b ? "▲" : "▼"} ${Math.abs((a - b) / Math.abs(b) * 100).toFixed(0)}%</small>` : "";
    const lin = (rot, v, va, cls) => `<span class="ant"><i class="lg ${cls} ghost"></i>${rot} ${ya}<em>${v}${va}</em></span>`;
    if (soLucro) { const a = valor(p), b = valor(p.ant); return b == null ? "" : lin(T(emPct ? "margin" : "k_net"), emPct ? fmtV(b) : money(b), emPct ? "" : varia(a, b), "net2"); }
    return lin(T("k_rev"), money(p.ant.n.receita), varia(p.n.receita, p.ant.n.receita), "rev") + lin(T("k_exp"), money(p.ant.n.despesas), varia(p.n.despesas, p.ant.n.despesas, true), "exp");   // despesa que cai é bom: verde
  }
  function renderChart(mk) {
    lastMk = mk;
    // Modos de uma série só: lucro, margem (%) e lucro após as retiradas do dono
    const temDraw = mk.some(k => data[k].draw != null);
    document.querySelectorAll(".cgrao-b").forEach(b => { const on = b.dataset.grao === chartGrao; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
    if (chartMode === "after" && !temDraw) chartMode = "all";
    const box = $("chart"), y = +selYear, soLucro = chartMode !== "all", emPct = chartMode === "margin";
    const serie = n => n.receita == null && chartMode !== "net" ? null
      : chartMode === "net" ? n.lucro
      : chartMode === "margin" ? (n.receita && n.lucro != null ? n.lucro / n.receita * 100 : null)
      : null;
    const valor = p => chartMode === "after" ? (p.n.lucro != null && p.draw != null ? p.n.lucro - p.draw : null) : serie(p.n);
    const fmtV = v => emPct ? v.toFixed(1).replace(".", numDec()) + "%" : short(v);
    $("chart-title").textContent = `${T("chart_t")} · ${selYear}`;
    $("chart-title-net").textContent = `${T("chart_net")} · ${selYear}`;
    $("chart-title-margin").textContent = `${T("chart_margin")} · ${selYear}`;
    $("chart-title-after").textContent = `${T("chart_after")} · ${selYear}`;
    $("chart-title-after").hidden = !temDraw;
    document.querySelectorAll(".cmode-b").forEach(b => { const on = b.dataset.cmode === chartMode; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    $("chart-legend").hidden = soLucro;
    $("chart-legend2").hidden = !soLucro;
    $("lg2-bar").textContent = T(chartGrao === "tri" ? (emPct ? "lg_tri_m" : "lg_tri") : (emPct ? "lg_mes_m" : "lg_mes"));
    $("lg2-acc").textContent = T(emPct ? "lg_acc_m" : chartMode === "after" ? "lg_acc_a" : "lg_acc");
    const pts = chartPontos(y), tri = chartGrao === "tri", porK = {}; pts.forEach((p, i) => { p.i = i; porK[p.k] = p; });
    const ant = chartPontos(y - 1), temAnt = ant.some(p => p.n), comparar = temAnt && chartAnt;
    pts.forEach((p, i) => { p.ant = ant[i] && ant[i].n ? ant[i] : null; });
    $("cant").hidden = !temAnt; $("cant").setAttribute("aria-pressed", comparar); $("cant").classList.toggle("on", comparar);
    $("cant-t").textContent = T("ant_t").replace("{a}", y - 1);
    $("cant").classList.toggle("so1", soLucro);
    // Linha do acumulado no ano (lucro e lucro após retiradas) ou da margem acumulada (lucro somado ÷ receita somada)
    const acc = {}; let sV = 0, sL = 0, sR = 0, nAcc = 0;
    if (soLucro) pts.forEach(p => {
      if (!p.n) return;
      if (emPct) { if (p.n.receita && p.n.lucro != null) { sL += p.n.lucro; sR += p.n.receita; acc[p.k] = sL / sR * 100; nAcc++; } }
      else { const v = valor(p); if (v != null) { sV += v; acc[p.k] = sV; nAcc++; } }
    });
    // acumulado do ano anterior (mesma conta), para a sombra da linha
    const accAnt = {}; let aV = 0, aL = 0, aR = 0;
    if (soLucro && comparar) pts.forEach(p => {
      const a = p.ant; if (!a) return;
      if (emPct) { if (a.n.receita && a.n.lucro != null) { aL += a.n.lucro; aR += a.n.receita; accAnt[p.k] = aL / aR * 100; } }
      else { const v = valor(a); if (v != null) { aV += v; accAnt[p.k] = aV; } }
    });
    const vals = pts.filter(p => p.n).flatMap(p => soLucro ? [valor(p), acc[p.k]] : [p.n.receita, p.n.despesas, p.n.lucro]).filter(v => v != null);
    if (comparar) pts.forEach(p => { if (accAnt[p.k] != null) vals.push(accAnt[p.k]); if (!soLucro && p.ant && p.ant.n.lucro != null) vals.push(p.ant.n.lucro); });
    if (comparar) pts.forEach(p => { if (p.ant) (soLucro ? [valor(p.ant)] : [p.ant.n.receita, p.ant.n.despesas]).forEach(v => { if (v != null) vals.push(v); }); });
    const W = Math.max(320, Math.round(box.clientWidth || 800)), H = W < 560 ? 220 : 280, L = 50, R = 6, Tp = 14, B = 28;
    const nice = v => { if (!v) return 0; const p = Math.pow(10, Math.floor(Math.log10(Math.abs(v)))), n = Math.abs(v) / p; const s = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(x => n <= x + 1e-9); return Math.sign(v) * s * p; };
    const vmax = Math.max(0, ...vals), vmin = Math.min(0, ...vals);
    // o topo é a primeira linha redonda acima do maior valor (receita ou despesa), com uma folga mínima de 3%
    // entre 3 e 5 faixas, fica a que deixa o topo mais perto do maior valor
    const opc = [4, 5, 3].map(n => { const st = nice((vmax - vmin) / n) || 1;
      return { st, tp: Math.max(st, Math.ceil(vmax * 1.03 / st) * st), bt: vmin < 0 ? Math.floor(vmin * (soLucro ? 1.15 : 1.03) / st) * st : 0 }; })   // espaço para o valor embaixo das barras negativas
      .sort((a, b) => (a.tp - a.bt) - (b.tp - b.bt))[0];
    const step = opc.st, top = opc.tp, bot = opc.bt;
    const yy = v => Tp + (top - v) / (top - bot) * (H - Tp - B);
    const cw = (W - L - R) / pts.length, bw = soLucro ? Math.max(8, Math.min(tri ? 64 : 30, cw - 18)) : Math.max(4, Math.min(tri ? 34 : 16, (cw - 14) / 2));
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${T("chart_t")} ${selYear}">`;
    const ticks = []; for (let t = bot; t <= top + 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
    ticks.forEach(t => { s += `<line x1="${L}" x2="${W - R}" y1="${yy(t)}" y2="${yy(t)}" class="${Math.abs(t) < 1e-9 ? "base" : "grid"}"/><text x="${L - 8}" y="${yy(t) + 4}" text-anchor="end" class="ax">${emPct ? Math.round(t) + "%" : short(t)}</text>`; });
    const bar = (x, v, cls, larg) => {
      if (v == null) return "";
      const w = larg || bw;
      const y0 = yy(0), y1 = yy(v), h = Math.max(1.5, Math.abs(y1 - y0)), r = Math.min(4, h / 2, w / 2);
      return v >= 0
        ? `<path class="b ${cls}" d="M${x},${y0} V${y0 - h + r} Q${x},${y0 - h} ${x + r},${y0 - h} H${x + w - r} Q${x + w},${y0 - h} ${x + w},${y0 - h + r} V${y0} Z"/>`
        : `<path class="b ${cls}" d="M${x},${y0} V${y0 + h - r} Q${x},${y0 + h} ${x + r},${y0 + h} H${x + w - r} Q${x + w},${y0 + h} ${x + w},${y0 + h - r} V${y0} Z"/>`;
    };
    const line = [];
    pts.forEach((p, i) => {
      const cx = L + cw * i + cw / 2;
      if (p.ks.includes(selPeriod)) s += `<rect x="${L + cw * i}" y="${Tp}" width="${cw}" height="${H - Tp - B}" class="selband"/>`;
      if (comparar && p.ant) {   // sombra do ano anterior, atrás das barras do ano, um pouco mais larga
        const gw = tri ? 10 : 6;
        if (soLucro) { const va = valor(p.ant); if (va != null) s += bar(cx - (bw + gw) / 2, va, "ghost netb" + (va < 0 ? " neg" : ""), bw + gw); }
        else { s += bar(cx - bw - 1 - gw / 2, p.ant.n.receita, "ghost rev", bw + gw) + bar(cx + 1 - gw / 2, p.ant.n.despesas, "ghost exp", bw + gw); }
      }
      s += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="ax${p.ks.includes(selPeriod) ? " on" : ""}">${tri ? p.lab : cw < 38 ? p.lab.charAt(0) : p.lab.slice(0, 3)}</text>`;
      if (!p.n) return;
      if (soLucro) {   // uma série só: uma barra por mês, verde (ou vermelha quando negativa), com o valor em cima
        const v = valor(p); if (v == null) return;
        s += bar(cx - bw / 2, v, "netb" + (v < 0 ? " neg" : ""));
        if (cw >= 38) { const yv = yy(v); s += `<text x="${cx}" y="${v >= 0 ? yv - 6 : yv + 14}" text-anchor="middle" class="vlab">${fmtV(v)}</text>`; }
        return;
      }
      s += bar(cx - bw - 1, p.n.receita, "rev") + bar(cx + 1, p.n.despesas, "exp");
      if (p.n.lucro != null) line.push([cx, yy(p.n.lucro)]);
    });
    // sombras das linhas do ano anterior: lucro (no gráfico completo) e acumulado (nos de uma série), em tom claro, atrás das linhas do ano
    if (comparar && !soLucro) {
      const la = pts.filter(p => p.ant && p.ant.n.lucro != null).map(p => [L + cw * p.i + cw / 2, yy(p.ant.n.lucro)]);
      if (la.length > 1) s += `<polyline class="net-line ghost" points="${la.map(a => a.join(",")).join(" ")}"/>`;
      la.forEach(([x, yv]) => { s += `<circle class="net-dot ghost" cx="${x}" cy="${yv}" r="3.5"/>`; });
    }
    if (comparar && soLucro) {
      const aa = pts.filter(p => accAnt[p.k] != null).map(p => [L + cw * p.i + cw / 2, yy(accAnt[p.k])]);
      if (aa.length > 1) s += `<polyline class="acc-line ghost" points="${aa.map(a => a.join(",")).join(" ")}"/>`;
      aa.forEach(([x, yv]) => { s += `<circle class="acc-dot ghost" cx="${x}" cy="${yv}" r="3.5"/>`; });
    }
    if (soLucro && nAcc > 1) {   // com um mês só, o acumulado é igual à barra
      const al = pts.filter(p => acc[p.k] != null).map(p => [L + cw * p.i + cw / 2, yy(acc[p.k]), acc[p.k]]);
      s += `<polyline class="acc-line" points="${al.map(a => a[0] + "," + a[1]).join(" ")}"/>`;
      al.forEach(([x, yv]) => { s += `<circle class="acc-dot" cx="${x}" cy="${yv}" r="4"/>`; });
      const [lx, ly, lv] = al[al.length - 1];
      s += `<text x="${lx - bw / 2 - 6}" y="${ly + 4}" text-anchor="end" class="acc-lab">${fmtV(lv)}</text>`;
    }
    if (line.length > 1) s += `<polyline class="net-line" points="${line.map(p => p.join(",")).join(" ")}"/>`;
    line.forEach(([x, yv]) => { s += `<circle class="net-dot" cx="${x}" cy="${yv}" r="4.5"/>`; });
    s += `<line class="cross" id="cross" x1="0" x2="0" y1="${Tp}" y2="${H - B}" visibility="hidden"/>`;
    pts.forEach((p, i) => { if (p.n) s += `<rect class="hit" x="${L + cw * i}" y="${Tp}" width="${cw}" height="${H - Tp - B}" data-k="${p.k}" data-cx="${L + cw * i + cw / 2}" tabindex="0"/>`; });
    s += "</svg>";
    box.innerHTML = s;

    const tip = $("tip"), cross = box.querySelector("#cross"), card = box.closest(".pcard");
    const showTip = el => {
      const p = porK[el.dataset.k], n = p.n;
      const titulo = tri ? T("tri_t").replace("{n}", p.q).replace("{a}", y) + (p.meses < 3 ? ` <small>· ${T("tri_parcial").replace("{n}", p.meses)}</small>` : "") : mTitle(el.dataset.k);
      tip.innerHTML = `<b>${titulo}</b><span><i class="lg rev"></i>${T("k_rev")}<em>${money(n.receita)}</em></span><span><i class="lg exp"></i>${T("k_exp")}<em>${money(n.despesas)}</em></span><span><i class="lg net"></i>${T("k_net")}<em>${money(n.lucro)}</em></span>`
        + (n.receita && n.lucro != null ? `<span>${T("margin")}<em>${(n.lucro / n.receita * 100).toFixed(1).replace(".", numDec())}%</em></span>` : "")
        + (p.draw != null && n.lucro != null ? `<span>${T("k_draw")}<em>${money(-p.draw)}</em></span><span>${T("k_after")}<em>${money(n.lucro - p.draw)}</em></span>` : "")
        + (comparar && p.ant ? impAntTip(p, soLucro, emPct, valor, fmtV, y - 1) : "")
        + (comparar && !soLucro && p.ant && p.ant.n.lucro != null ? `<span class="ant"><i class="lg net ghost"></i>${T("k_net")} ${y - 1}<em>${money(p.ant.n.lucro)}</em></span>` : "")
        + (comparar && soLucro && accAnt[el.dataset.k] != null ? `<span class="ant"><i class="lg acc ghost"></i>${T(emPct ? "lg_acc_m" : chartMode === "after" ? "lg_acc_a" : "lg_acc")} ${y - 1}<em>${emPct ? fmtV(accAnt[el.dataset.k]) : money(accAnt[el.dataset.k])}</em></span>` : "")
        + (soLucro && acc[el.dataset.k] != null ? `<span><i class="lg acc"></i>${T(emPct ? "lg_acc_m" : chartMode === "after" ? "lg_acc_a" : "lg_acc")}<em>${emPct ? fmtV(acc[el.dataset.k]) : money(acc[el.dataset.k])}</em></span>` : "");
      tip.hidden = false;
      const br = el.getBoundingClientRect(), cr = card.getBoundingClientRect();
      let left = br.left - cr.left + br.width + 6; if (left + tip.offsetWidth > cr.width - 8) left = br.left - cr.left - tip.offsetWidth - 6;
      tip.style.left = Math.max(8, left) + "px"; tip.style.top = (br.top - cr.top) + "px";
      cross.setAttribute("x1", el.dataset.cx); cross.setAttribute("x2", el.dataset.cx); cross.setAttribute("visibility", "visible");
    };
    const hide = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); };
    box.querySelectorAll(".hit").forEach(h => {
      h.addEventListener("mouseenter", () => showTip(h)); h.addEventListener("focus", () => showTip(h)); h.addEventListener("blur", hide);
      // no mensal, clicar escolhe o mês; no trimestral, escolhe o último mês com dados do trimestre
      const pick = () => swap(() => { const p = porK[h.dataset.k]; selPeriod = tri ? p.ks.filter(k => data[k] && data[k].num).pop() : h.dataset.k; renderDash(); });
      h.addEventListener("click", pick); h.addEventListener("keydown", e => { if (e.key === "Enter") pick(); });
    });
    box.addEventListener("mouseleave", hide);
  }

  // Tabela (alternativa acessível ao gráfico)
  function renderTable(mk) {
    $("tbl-toggle").textContent = T(showTable ? "hide_table" : "show_table");
    $("tbl").hidden = !showTable;
    if (!showTable) return;
    const linhas = chartGrao === "tri" ? chartPontos(+selYear).filter(p => p.n).map(p => ({ k: p.k, on: p.ks.includes(selPeriod), nome: T("tri_t").replace("{n}", p.q).replace("{a}", selYear) + (p.meses < 3 ? ` (${T("tri_parcial").replace("{n}", p.meses)})` : ""), n: p.n }))
      : mk.map(k => ({ k, on: k === selPeriod, nome: mName(+k.slice(0, 4), +k.slice(5)), n: data[k].num }));
    const rows = linhas.map(({ on, nome, n }) => { return `<tr${on ? ' class="on"' : ""}><td>${nome}</td><td>${money(n.receita)}</td><td>${money(n.despesas)}</td><td class="${n.lucro < 0 ? "neg" : ""}">${money(n.lucro)}</td></tr>`; }).join("");
    $("tbl").innerHTML = `<table><thead><tr><th>${T(chartGrao === "tri" ? "th_tri" : "th_month")}</th><th>${T("k_rev")}</th><th>${T("k_exp")}</th><th>${T("k_net")}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  $("tbl-toggle").addEventListener("click", () => { showTable = !showTable; renderTable(Object.keys(data).filter(k => k.startsWith(selYear) && data[k].num).sort()); });

  // ---------- Minha conta: transações por mês e faixa do plano ----------
  const nFmt = n => new Intl.NumberFormat(numLoc()).format(n);
  const lastClosed = () => { const d = new Date(); return prevKey(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); };
  const txSide = q => !tx.plano || q == null ? 0 : (tx.plano.max != null && q > tx.plano.max) ? 1 : (tx.plano.min > 0 && q < tx.plano.min) ? -1 : 0;
  function renderTx() {
    const ks = []; for (let k = lastClosed(), i = 0; i < TX_MONTHS; i++, k = prevKey(k)) ks.unshift(k);
    const has = ks.some(k => tx.meses[k] != null), pl = tx.plano;
    // Sem plano e sem contagem (ex.: Export, que soma na Extreme): o cartão nem aparece
    $("tx-card").hidden = !has && !pl && !Object.keys(tx.meses).length;
    $("tx-empty").hidden = has;
    ["tx-chart", "tx-legend"].forEach(id => $(id).hidden = !has);
    $("tx-status").hidden = !has || !pl;
    $("tx-lg-lim").hidden = !pl; $("tx-legend").querySelector(".tx-out").parentElement.hidden = !pl;

    // Plano e faixa
    $("tx-plan").hidden = !pl;
    if (pl) {
      $("tx-plan-name").textContent = pl.nome;
      $("tx-plan-range").textContent = (pl.max == null ? T("tx_from") : pl.min > 0 ? T("tx_range") : T("tx_upto")).replace("{a}", nFmt(pl.min)).replace("{b}", nFmt(pl.max));
    }
    if (!has) { $("tx-chart").innerHTML = ""; return; }

    // Meses seguidos fora da faixa, do mês mais recente com dados para trás
    if (pl) {
      let i = ks.length - 1; while (i >= 0 && tx.meses[ks[i]] == null) i--;
      const side = txSide(tx.meses[ks[i]]); let n = 0;
      if (side) while (i >= 0 && tx.meses[ks[i]] != null && txSide(tx.meses[ks[i]]) === side) { n++; i--; }
      const st = $("tx-status");
      st.classList.toggle("ok", !side); st.classList.toggle("alert", n >= TX_RULE);
      $("tx-dots").hidden = !side;
      $("tx-dots").innerHTML = Array.from({ length: TX_RULE }, (_, j) => `<i class="${j < n ? "on" : ""}"></i>`).join("");
      $("tx-status-text").textContent = !side ? T("tx_ok") : T(side > 0 ? (n >= TX_RULE ? "tx_up3" : "tx_up") : (n >= TX_RULE ? "tx_down3" : "tx_down")).replace("{n}", n);
    }

    // Gráfico de barras com as linhas da faixa
    const box = $("tx-chart");
    const W = Math.max(280, Math.round(box.clientWidth || 520)), H = W < 420 ? 210 : 240, L = 6, R = pl ? 62 : 6, Tp = 24, B = 28;
    const vals = ks.map(k => tx.meses[k]).filter(v => v != null);
    const ref = pl ? [pl.min > 0 ? pl.min : 0, pl.max != null ? pl.max : 0] : [];
    const top = Math.max(10, ...vals, ...ref) * 1.15;
    const yy = v => Tp + (1 - v / top) * (H - Tp - B);
    const cw = (W - L - R) / ks.length, bw = Math.min(46, cw * 0.58);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${T("tx_aria")}">`, labels = "";
    s += `<line class="base" x1="${L}" x2="${W - R}" y1="${yy(0)}" y2="${yy(0)}"/>`;
    ks.forEach((k, i) => {
      const [y, m] = k.split("-").map(Number), cx = L + cw * i + cw / 2, q = tx.meses[k];
      const lab = mName(y, m, "short").slice(0, 3) + (m === 1 || i === 0 ? ` ${String(y).slice(2)}` : "");
      s += `<text class="ax" x="${cx}" y="${H - 8}" text-anchor="middle">${lab}</text>`;
      if (q == null) { s += `<g><title>${mTitle(k)}: ${T("tx_none")}</title><text class="tx-na" x="${cx}" y="${yy(0) - 8}" text-anchor="middle">—</text></g>`; return; }
      const y0 = yy(0), h = Math.max(2, y0 - yy(q)), r = Math.min(5, h / 2, bw / 2), x = cx - bw / 2;
      const cls = txSide(q) ? "out" : "in";
      s += `<g><title>${mTitle(k)}: ${q === 1 ? T("tx_n1") : T("tx_n").replace("{n}", nFmt(q))}</title>`
        + `<path class="tb ${cls}" d="M${x},${y0} V${y0 - h + r} Q${x},${y0 - h} ${x + r},${y0 - h} H${x + bw - r} Q${x + bw},${y0 - h} ${x + bw},${y0 - h + r} V${y0} Z"/>`
        + `</g>`;
      labels += `<text class="tv ${cls}" x="${cx}" y="${y0 - h - 7}" text-anchor="middle">${nFmt(q)}</text>`;  // números por cima das linhas
    });
    if (pl) {
      const lim = (v, key) => `<line class="tx-lim" x1="${L}" x2="${W - R + 4}" y1="${yy(v)}" y2="${yy(v)}"/><text class="tx-lim-t" x="${W - R + 8}" y="${yy(v) + 4}">${T(key).replace("{n}", nFmt(v))}</text>`;
      if (pl.max != null) s += lim(pl.max, "tx_max");
      if (pl.min > 0) s += lim(pl.min, "tx_min");
    }
    box.innerHTML = s + labels + "</svg>";
  }

  // ---------- Alertas do Painel (avisos sem resposta) ----------
  let alertas = [], alTodos = [], alVerVistos = false, alParc = [];
  async function loadAlertas() {
    alTodos = []; alertas = [];
    const sel = "id,chave,nivel,titulo,texto,valor,vence_em,ativo_ate,criado_em,visto_em,resolvido_em";
    const busca = campos => sb.from(AL_TABLE).select(campos).eq("cliente_email", folder).is("resolvido_em", null).order("criado_em", { ascending: false });
    try {
      let r = await busca(sel + ",tipo");
      if (r.error) r = await busca(sel);   // coluna "tipo" ainda não criada
      if (!r.error) alTodos = (r.data || []).filter(a => !a.ativo_ate || a.ativo_ate >= hojeISO());
    } catch (e) { /* tabela ainda não criada */ }
    alParc = [];
    try { const p = await sb.from("retiradas_parciais").select("mes,valor,ate,atualizado_em").eq("cliente_email", folder); if (!p.error) alParc = p.data || []; } catch (e) { /* tabela ainda não criada */ }
    await loadCfg();
    alFiltrar();
  }

  // ---------- Configurações (preferências do cliente: geral, avisos, Estella e relatórios) ----------
  const CFG_TABLE = "cliente_config";
  const CFG_PADRAO = {
    idioma: null, painel: "all", numeros: "auto",
    aviso_pend_portal: true, aviso_pend_whats: false, aviso_pend_email: false, aviso_rel_portal: true, aviso_rel_whats: false, aviso_rel_email: false, pend_lembrete: 0,
    contato2: false, contato2_nome: null, contato2_email: null, contato2_whats: null,
    resumo: "mensal", contas: true, contas_dias: 7, invoices: true, impostos: true, retirada: false, retirada_limite: null, retirada_rollover: false,
    relatorios: "juntos"
  };
  // Cada cartão salva só os próprios campos
  const CFG_CARDS = {
    geral: ["idioma", "painel", "numeros"],
    avisos: ["aviso_pend_portal", "aviso_pend_whats", "aviso_pend_email", "aviso_rel_portal", "aviso_rel_whats", "aviso_rel_email", "pend_lembrete", "contato2", "contato2_nome", "contato2_email", "contato2_whats"],
    estella: ["resumo", "contas", "contas_dias", "invoices", "impostos", "retirada", "retirada_limite", "retirada_rollover"],
    rel: ["relatorios"]
  };
  let cfg = Object.assign({}, CFG_PADRAO), cfgEd = Object.assign({}, CFG_PADRAO), cfgSalvo = false, cfgOk = false, cfgEm = null, cfgMsg = {};
  async function loadCfg() {
    cfg = Object.assign({}, CFG_PADRAO); cfgSalvo = false; cfgOk = false; cfgEm = null; cfgMsg = {};
    try {
      const r = await sb.from(CFG_TABLE).select("*").eq("cliente_email", folder).maybeSingle();
      if (!r.error) { cfgOk = true; if (r.data) { cfgSalvo = true; cfgEm = r.data.atualizado_em; for (const k in CFG_PADRAO) if (r.data[k] != null) cfg[k] = r.data[k]; } }
    } catch (e) { /* tabela ainda não criada */ }
    if (cfg.retirada_limite != null) cfg.retirada_limite = Number(cfg.retirada_limite);
    cfgEd = Object.assign({}, cfg);
    chartMode = cfg.painel || "all";
    // Idioma salvo na conta vale em qualquer aparelho (o admin vendo um cliente não muda de idioma)
    if (!somenteLeitura() && cfg.idioma && cfg.idioma !== currentLang && typeof setLang === "function") { setLang(cfg.idioma); markLang(); }
  }
  // Recado com tipo desligado pelo cliente não aparece. Conta a vencer só aparece dentro da antecedência escolhida.
  function alVisivel(a) {
    switch (a.tipo) {
      case "resumo": return cfg.resumo !== "nenhum";
      case "conta": return cfg.contas && (a.vence_em == null || alDias(a) <= cfg.contas_dias);
      case "invoice": return cfg.invoices;
      case "imposto": return cfg.impostos;
      case "retirada": return cfg.retirada;
      default: return true;
    }
  }
  function alFiltrar() { alertas = alTodos.filter(alVisivel).concat(alRetiradaAuto()); }
  // Limite de retirada automático: o portal compara as retiradas do último mês publicado com o limite das Configurações.
  // Vermelho acima do limite, amarelo a partir de 85%. Se a Aurea publicar um recado de retirada, vale o dela.
  // "Ok, entendi" fica guardado no navegador (não há linha no banco).
  function alRetiradaAuto() {
    try {
      if (!cfg.retirada || !(cfg.retirada_limite > 0) || alTodos.some(a => a.tipo === "retirada")) return [];
      // mês mais recente entre o relatório publicado (valor final) e a retirada parcial gravada pela Aurea (até uma data)
      const fin = {}; Object.keys(data).forEach(k => { if (/^\d{4}-\d{2}$/.test(k) && data[k].draw != null) fin[k] = Math.abs(+data[k].draw); });
      const par = {}; alParc.forEach(r => { if (r && r.mes && r.valor != null) par[r.mes] = r; });
      const meses = [...new Set(Object.keys(fin).concat(Object.keys(par)))].sort(), mes = meses[meses.length - 1];
      const d0 = new Date(); d0.setDate(1); d0.setMonth(d0.getMonth() - 2);
      if (!mes || mes < `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}`) return [];   // só o mês recente (até 2 meses atrás)
      const parcial = fin[mes] == null ? par[mes] : null, x = parcial ? Math.abs(+parcial.valor) : fin[mes], base = +cfg.retirada_limite;
      // Rollover (opção do cliente): o que passou do limite no mês anterior sai do limite deste mês. A sobra não passa adiante.
      const [py, pm] = mes.split("-").map(Number), ant = pm === 1 ? `${py - 1}-12` : `${py}-${String(pm - 1).padStart(2, "0")}`;
      const xAnt = fin[ant] != null ? fin[ant] : par[ant] ? Math.abs(+par[ant].valor) : 0;
      const exc = cfg.retirada_rollover ? Math.max(0, Math.round((xAnt - base) * 100) / 100) : 0, lim = Math.max(0, base - exc);
      const acima = x > lim, perto = !acima && x >= lim * 0.85, neutro = !acima && !perto, pct = lim > 0 ? Math.round(x / lim * 100) : 100;
      const id = `auto-ret-${mes}-${acima ? "r" : perto ? "y" : "n"}`;
      let visto = null; try { visto = localStorage.getItem(`aurea_al_${folder}_${id}`); } catch (e) {}
      const [y, m] = mes.split("-").map(Number);
      let nm = new Date(y, m - 1, 1).toLocaleDateString(locale(), { month: "long" });
      const nmAnt = new Date(pm === 1 ? py - 1 : py, (pm + 10) % 12, 1).toLocaleDateString(locale(), { month: "long" }), nmMes = nm;
      if (parcial) nm = T("al_ret_ate").replace("{m}", nm).replace("{d}", new Date(parcial.ate + "T12:00:00").toLocaleDateString(locale(), { day: "2-digit", month: "2-digit" }));
      const v = n => money(n);
      return [{ id, auto: true, neutro, pct, sobra: Math.round((lim - x) * 100) / 100, xTxt: v(x), atualizado: parcial ? (parcial.atualizado_em || parcial.ate + "T12:00:00") : null, fechado: !parcial, tipo: "retirada", nivel: acima ? "atencao" : "info", valor: -x, criado_em: mes + "-28T12:00:00Z", visto_em: neutro ? null : visto,
        titulo: acima ? T("al_ret_r_t").replace("{m}", nm) : (perto ? T("al_ret_y_t") : T("al_ret_n_t")).replace("{p}", pct).replace("{m}", nm),
        texto: (acima ? T("al_ret_r_d").replace("{x}", v(x)).replace("{d}", v(x - lim)).replace("{l}", v(lim)) : T("al_ret_y_d").replace("{x}", v(x)).replace("{l}", v(lim)).replace("{f}", v(lim - x)))
          + (exc > 0 ? " " + T("al_ret_roll").replace("{m}", nmMes).replace("{l}", v(lim)).replace("{b}", v(base)).replace("{e}", v(exc)).replace("{p}", nmAnt) : "") }];
    } catch (e) { return []; }
  }
  const cfgMudou = c => CFG_CARDS[c].some(k => (cfgEd[k] ?? null) !== (cfg[k] ?? null));
  const ICO_CFG = {
    geral: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="7" cy="18" r="2" fill="currentColor"/>',
    avisos: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" stroke-linejoin="round"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    estella: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5l-5.4 3 1.2-6L3.3 9.3l6.1-.7z" stroke-linejoin="round"/>',
    rel: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>'
  };
  function renderCfg() {
    const box = $("cfg-wrap"), ro = somenteLeitura();
    box.hidden = !cfgOk; $("cfg-adm").hidden = !ro;
    if (ro) $("cfg-adm").textContent = `${T("es_adm")} ${cfgSalvo && cfgEm ? T("es_upd").replace("{d}", dataLonga(cfgEm.slice(0, 10))) : T("es_def")}`;
    if (!cfgOk) return;
    const dis = ro ? " disabled" : "";
    const seg = (campo, vals) => `<div class="es-seg" role="group">${vals.map(([v, t]) => `<button type="button" data-escampo="${campo}" data-esv="${v}" aria-pressed="${String(cfgEd[campo]) === String(v)}"${dis}>${t}</button>`).join("")}</div>`;
    const sw = (campo, rot) => `<button type="button" class="es-sw" role="switch" aria-checked="${!!cfgEd[campo]}" aria-label="${rot}" data-essw="${campo}"${dis}></button>`;
    const linha = (rot, desc, ctrl, extra) => `<div class="es-row"><div class="es-lbl"><b>${rot}</b>${desc ? `<small>${desc}</small>` : ""}</div>${ctrl}${extra || ""}</div>`;
    const txt = (campo, rot, tipo, ph, max) => `<label class="es-field"><span>${rot}</span><input type="${tipo}" data-estxt="${campo}" maxlength="${max}" value="${escH(cfgEd[campo] || "")}" placeholder="${ph}"${dis}></label>`;
    // Portal, WhatsApp e E-mail: o cliente marca um, dois ou os três
    const canais = base => `<div class="es-seg es-multi" role="group">${[["portal", "Portal"], ["whats", "WhatsApp"], ["email", T("cf_c_email")]].map(([v, t]) => `<button type="button" data-escanal="${base}_${v}" aria-pressed="${!!cfgEd[base + "_" + v]}"${dis}><i aria-hidden="true"></i>${t}</button>`).join("")}</div>`;
    const card = (id, corpo) => `<div class="pcard es-cfg" data-cfgcard="${id}">
      <h2><svg viewBox="0 0 24 24" aria-hidden="true">${ICO_CFG[id]}</svg>${T("cf_t_" + id)}</h2><p class="es-sub">${T("cf_s_" + id)}</p>${corpo}
      ${ro ? "" : `<div class="es-foot"><button type="button" class="es-save" data-cfgsave="${id}"${cfgMudou(id) ? "" : " disabled"}>${T("es_save")}</button><span class="es-msg${cfgMsg[id] && cfgMsg[id].e ? " err" : ""}" role="status">${cfgMsg[id] ? T(cfgMsg[id].k) : ""}</span></div>`}</div>`;
    const lim = cfgEd.retirada_limite != null && !isNaN(cfgEd.retirada_limite) ? String(cfgEd.retirada_limite) : "";
    const idiomaAtual = cfgEd.idioma || currentLang;
    box.innerHTML =
      card("geral",
        linha(T("cf_idioma"), T("cf_idioma_d"), `<div class="es-seg" role="group">${[["pt", "Português"], ["en", "English"]].map(([v, t]) => `<button type="button" data-escampo="idioma" data-esv="${v}" aria-pressed="${idiomaAtual === v}"${dis}>${t}</button>`).join("")}</div>`)
        + linha(T("cf_num"), T("cf_num_d"), seg("numeros", [["auto", T("cf_n_auto")], ["br", "1.234,56"], ["us", "1,234.56"]]))
        + linha(T("cf_painel"), T("cf_painel_d"), seg("painel", [["all", T("cf_p_all")], ["net", T("cf_p_net")], ["margin", T("cf_p_margin")], ["after", T("cf_p_after")]])))
      + card("avisos",
        linha(T("cf_av_pend"), T("cf_av_pend_d"), canais("aviso_pend"))
        + linha(T("cf_av_rel"), T("cf_av_rel_d"), canais("aviso_rel"))
        + linha(T("cf_lemb"), T("cf_lemb_d"), seg("pend_lembrete", [[0, T("cf_lemb_0")], [1, T("cf_lemb_n1")], [2, T("cf_lemb_n").replace("{n}", 2)], [3, T("cf_lemb_n").replace("{n}", 3)]]))
        + linha(T("cf_c2"), T("cf_c2_d"), sw("contato2", T("cf_c2")),
            cfgEd.contato2 ? `<div class="es-sub2 es-fields">${txt("contato2_nome", T("cf_c2_nome"), "text", "", 80)}${txt("contato2_email", T("cf_c2_email"), "email", "nome@empresa.com", 120)}${txt("contato2_whats", "WhatsApp", "tel", "+1 555 123 4567", 30)}</div>` : ""))
      + card("estella",
        linha(T("es_resumo"), T("es_resumo_d"), seg("resumo", [["semanal", T("es_sem")], ["mensal", T("es_men")], ["nenhum", T("es_nen")]]))
        + linha(T("es_contas"), T("es_contas_d"), sw("contas", T("es_contas")), cfgEd.contas ? `<div class="es-sub2">${T("es_dias")} ${seg("contas_dias", [3, 7, 14].map(n => [n, T("es_dias_n").replace("{n}", n)]))} ${T("es_dias_s")}</div>` : "")
        + linha(T("es_inv"), T("es_inv_d"), sw("invoices", T("es_inv")))
        + linha(T("es_imp"), T("es_imp_d"), sw("impostos", T("es_imp")))
        + linha(T("es_ret"), T("es_ret_d"), sw("retirada", T("es_ret")), cfgEd.retirada ? `<div class="es-sub2">${T("es_ret_v")} <label class="es-money"><span>US$</span><input type="text" inputmode="decimal" id="es-lim" value="${escH(lim)}" placeholder="8,000" aria-label="${T("es_ret_v")}"${dis}></label></div>`
            + `<div class="es-sub2 es-roll">${sw("retirada_rollover", T("es_roll"))}<span><b>${T("es_roll")}</b><small>${T("es_roll_d")}</small></span></div>` : ""))
      + card("rel",
        linha(T("cf_rel"), T("cf_rel_d"), seg("relatorios", [["traduzido", T("cf_r_pt")], ["original", T("cf_r_en")], ["juntos", T("cf_r_all")]])));
  }
  const cfgNum = s => { const t = String(s || "").replace(/[^0-9.,]/g, ""); if (!t) return null;
    const n = Number(t.replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".")); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : NaN; };
  function cfgValidar(c) {
    if (c === "estella" && cfgEd.retirada && !(cfgEd.retirada_limite > 0)) return "es_e_lim";
    if (c === "avisos" && cfgEd.contato2) {
      const nome = (cfgEd.contato2_nome || "").trim(), em = (cfgEd.contato2_email || "").trim(), wa = (cfgEd.contato2_whats || "").replace(/\D/g, "");
      if (!nome) return "cf_e_nome";
      if (!em && !wa) return "cf_e_contato";
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return "cf_e_email";
      if (cfgEd.contato2_whats && (wa.length < 8 || wa.length > 15)) return "cf_e_whats";
    }
    return null;
  }
  $("cfg-wrap").addEventListener("click", async e => {
    if (somenteLeitura()) return;
    const b = e.target.closest("button"); if (!b) return;
    const d = b.dataset, cardEl = b.closest("[data-cfgcard]"), c = cardEl && cardEl.dataset.cfgcard;
    if (d.escampo) { cfgEd[d.escampo] = ["contas_dias", "pend_lembrete"].includes(d.escampo) ? Number(d.esv) : d.esv; delete cfgMsg[c]; renderCfg(); return; }
    if (d.escanal) {   // não deixa desmarcar o último canal
      const base = d.escanal.replace(/_(portal|whats|email)$/, "");
      const outros = ["portal", "whats", "email"].map(v => base + "_" + v).filter(k => k !== d.escanal);
      if (cfgEd[d.escanal] && !outros.some(k => cfgEd[k])) { cfgMsg[c] = { k: "cf_e_canal", e: true }; renderCfg(); return; }
      cfgEd[d.escanal] = !cfgEd[d.escanal]; delete cfgMsg[c]; renderCfg(); return;
    }
    if (d.essw) { cfgEd[d.essw] = !cfgEd[d.essw]; delete cfgMsg[c]; renderCfg(); const f = d.essw === "retirada" ? $("es-lim") : d.essw === "contato2" ? document.querySelector('[data-estxt="contato2_nome"]') : null; if (f && cfgEd[d.essw]) f.focus(); return; }
    if (!d.cfgsave) return;
    const erro = cfgValidar(c);
    if (erro) { cfgMsg[c] = { k: erro, e: true }; renderCfg(); return; }
    b.disabled = true; const m = cardEl.querySelector(".es-msg"); if (m) { m.textContent = T("es_saving"); m.classList.remove("err"); }
    const linhaDb = { cliente_email: folder };
    CFG_CARDS[c].forEach(k => { let v = cfgEd[k]; if (typeof v === "string") v = v.trim() || null; linhaDb[k] = v; });
    if (c === "estella" && !(linhaDb.retirada_limite > 0)) linhaDb.retirada_limite = null;
    if (c === "avisos" && !linhaDb.contato2) { linhaDb.contato2_nome = linhaDb.contato2_email = linhaDb.contato2_whats = null; }
    if (c === "geral" && !linhaDb.idioma) linhaDb.idioma = currentLang;
    const { data: row, error } = await sb.from(CFG_TABLE).upsert(linhaDb, { onConflict: "cliente_email" }).select("atualizado_em").single();
    if (error) { cfgMsg[c] = { k: /limite/.test(error.message || "") ? "es_e_lim" : "es_e", e: true }; renderCfg(); return; }
    CFG_CARDS[c].forEach(k => { cfg[k] = linhaDb[k]; cfgEd[k] = linhaDb[k]; });
    cfgSalvo = true; cfgEm = row && row.atualizado_em; cfgMsg[c] = { k: "es_saved" };
    if (c === "estella") { alFiltrar(); alBadge(); }
    if (c === "geral") { chartMode = cfg.painel; if (cfg.idioma !== currentLang && typeof setLang === "function") { setLang(cfg.idioma); relang(); return; } }
    renderCfg();
  });
  $("cfg-wrap").addEventListener("input", e => {
    const t = e.target, cardEl = t.closest("[data-cfgcard]"); if (!cardEl) return;
    const c = cardEl.dataset.cfgcard;
    if (t.id === "es-lim") cfgEd.retirada_limite = cfgNum(t.value);
    else if (t.dataset.estxt) cfgEd[t.dataset.estxt] = t.value;
    else return;
    const s = cardEl.querySelector(".es-save"); if (s) s.disabled = !cfgMudou(c);
    const m = cardEl.querySelector(".es-msg"); if (m) { m.textContent = ""; m.classList.remove("err"); }
    delete cfgMsg[c];
  });
  // Vermelho = alerta: nível "atencao" ou vencimento a 3 dias ou menos (ou vencido). Amarelo = recado.
  const alDias = a => a.vence_em ? Math.round((Date.parse(a.vence_em + "T12:00:00") - Date.parse(hojeISO() + "T12:00:00")) / 864e5) : null;
  const alVermelho = a => a.nivel !== "info" || (a.vence_em != null && alDias(a) <= 3);
  const alPrazo = a => { const n = alDias(a); if (n == null) return "";
    const t = n < 0 ? T("al_dp").replace("{n}", -n) : n === 0 ? T("al_d0") : n === 1 ? T("al_d1") : T("al_dn").replace("{n}", n);
    return `<span class="al-due">${t} · ${dataCurta(a.vence_em)}</span>`; };
  const alOrdem = (x, y) => (alVermelho(y) - alVermelho(x)) || ((x.vence_em || "9999") < (y.vence_em || "9999") ? -1 : (x.vence_em || "9999") > (y.vence_em || "9999") ? 1 : 0) || (y.criado_em || "").localeCompare(x.criado_em || "");
  function alItem(a, ro) {
    const dt = a.visto_em ? new Date(a.visto_em).toLocaleDateString(locale(), { day: "2-digit", month: "2-digit" }) : "";
    const lado = ro
      ? `<small>${a.auto ? T("al_auto") : a.visto_em ? T("al_cli_seen").replace("{d}", dt) : T("al_cli_new")}</small>`
      : a.neutro ? "" : (a.visto_em ? `<small>${T("al_seen_on").replace("{d}", dt)}</small>` : `<button type="button" data-alok="${a.id}">${T("al_ok")}</button>`);
    const barra = a.pct != null ? `<div class="al-bar" role="img" aria-label="${a.pct}%"><span style="width:${Math.min(100, a.pct)}%"></span></div>` : "";
    return `<div class="al-item ${a.neutro ? "neutral" : alVermelho(a) ? "red" : "yellow"} ${a.visto_em ? "seen" : ""}">
      <div class="al-body"><b>${escH(fmtTxt(a.titulo))}</b>${a.texto ? `<p>${a.xTxt ? escH(fmtTxt(a.texto)).replace(escH(fmtTxt(a.xTxt)), m => `<strong>${m}</strong>`) : escH(fmtTxt(a.texto))}</p>` : ""}${barra}${alPrazo(a)}</div>
      <div class="al-side">${a.sobra != null ? `<span class="al-sobra ${a.sobra < 0 ? "neg" : ""}"><small>${T(a.sobra < 0 ? "al_sobra_neg" : "al_sobra")}</small><b>${money(Math.abs(a.sobra))}</b></span>` : a.valor != null ? `<span class="al-val">${a.valor < 0 ? "-" : ""}${money2(a.valor)}</span>` : ""}${lado}</div></div>`;
  }
  // Números no menu: vermelho = alertas não vistos, amarelo = recados não vistos (não aparecem no modo admin)
  function alBadge() {
    const ro = somenteLeitura(), nv = alertas.filter(a => !a.visto_em && !a.neutro), nr = nv.filter(alVermelho).length, ny = nv.length - nr;
    const r = $("nav-al-red"), y = $("nav-al-yel");
    r.hidden = !nr; r.textContent = nr; r.title = T("al_red_t").replace("{n}", nr);
    y.hidden = !ny; y.textContent = ny; y.title = T("al_yel_t").replace("{n}", ny);
  }
  function renderAlertas() {
    const ro = somenteLeitura(), card = $("al-card");
    $("al-adm").hidden = !ro; $("al-empty").hidden = !!alertas.length;
    // na visão do admin, todos ficam na lista principal, com a informação de visto
    const lista = alertas.slice().sort(alOrdem);
    const novos = lista.filter(a => ro || !a.visto_em), vistos = ro ? [] : lista.filter(a => a.visto_em);
    card.hidden = !alertas.length;
    if (!alertas.length) return;
    const naoVistos = alertas.filter(a => !a.visto_em && !a.neutro), nr = naoVistos.filter(alVermelho).length, ny = naoVistos.length - nr;
    const red = $("al-n-red"), yel = $("al-n-yel");
    red.hidden = !nr; red.textContent = nr; red.title = T("al_red_t").replace("{n}", nr);
    yel.hidden = !ny; yel.textContent = ny; yel.title = T("al_yel_t").replace("{n}", ny);
    $("al-list").innerHTML = novos.map(a => alItem(a, ro)).join("");
    $("al-list").hidden = !novos.length;
    $("al-more").hidden = !vistos.length;
    $("al-more").textContent = alVerVistos ? T("al_hide") : T("al_seen_n").replace("{n}", vistos.length);
    $("al-seen").hidden = !vistos.length || !alVerVistos;
    $("al-seen").innerHTML = vistos.map(a => alItem(a, ro)).join("");
  }
  $("al-card").addEventListener("click", async e => {
    if (e.target.closest("#al-more")) { alVerVistos = !alVerVistos; renderAlertas(); return; }
    const b = e.target.closest("[data-alok]"); if (!b || somenteLeitura()) return;
    const a = alertas.find(x => x.id === b.dataset.alok); if (!a) return;
    if (a.auto) { a.visto_em = new Date().toISOString(); try { localStorage.setItem(`aurea_al_${folder}_${a.id}`, a.visto_em); } catch (e) {} renderAlertas(); alBadge(); return; }
    b.disabled = true;
    const { data: row, error } = await sb.from(AL_TABLE).update({ visto_em: new Date().toISOString() }).eq("id", a.id).select("visto_em").single();
    if (error) { b.disabled = false; b.textContent = T("al_e"); return; }
    a.visto_em = row.visto_em; renderAlertas(); alBadge();
  });

  // ---------- Pendências: dúvidas de transações do mês ----------
  async function loadDuvidas() {
    duv = [];
    try {
      const r = await sb.from(DUV_TABLE)
        .select("id,mes,conta,data_transacao,descricao,valor,pergunta,palpite,opcoes,pede_recibo,prazo,resposta,resposta_texto,recibo_path,respondido_em,status")
        .eq("cliente_email", folder).order("data_transacao", { ascending: true });
      if (!r.error) duv = r.data || [];
    } catch (e) { /* tabela ainda não criada */ }
    const meses = pdMeses();
    if (!meses.includes(pdMes)) pdMes = meses.find(m => pdAbertas(m).length) || meses[0] || null;
    // link do aviso de WhatsApp (aureafi.com/pendencias ou portal.html?pend=2026-11): depois do login, abre direto a aba Pendências, no mês do aviso
    let pdLink = null; try { pdLink = sessionStorage.getItem("aurea_pend"); sessionStorage.removeItem("aurea_pend"); } catch (e) {}
    if (pdLink && meses.length && !somenteLeitura()) {
      if (meses.includes(pdLink)) pdMes = pdLink;
      setTimeout(() => swap(() => go("pend")), 300);
    }
  }
  try { const m = location.search.match(/[?&]pend=([0-9]{4}-[0-9]{2}|1)\b/); if (m) { sessionStorage.setItem("aurea_pend", m[1]); history.replaceState(null, "", location.pathname + location.hash); } } catch (e) {}
  const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const pdVencida = x => hojeISO() > x.prazo;
  const pdFechada = x => pdVencida(x) || !["pendente", "respondida"].includes(x.status);
  const pdRespondida = x => !!x.resposta && (!x.pede_recibo || !!x.recibo_path);
  // "lancada" = a Aurea já lançou (por exemplo, com o que o cliente contou numa conversa): não falta mais nada
  const pdLancada = x => x.status === "lancada" && !pdRespondida(x);
  const pdResolvida = x => pdRespondida(x) || pdLancada(x);
  const pdMeses = () => [...new Set(duv.map(x => x.mes))].sort().reverse();
  const pdAbertas = m => duv.filter(x => (!m || x.mes === m) && !pdFechada(x) && !pdRespondida(x));
  const dataCurta = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale(), { day: "2-digit", month: "short" }).replace(".", ""); };
  const dataLonga = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale(), { day: "2-digit", month: "2-digit", year: "numeric" }); };
  const money2 = v => new Intl.NumberFormat(numLoc(), { style: "currency", currency: "USD" }).format(Math.abs(v));
  const escH = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const somenteLeitura = () => document.body.classList.contains("admin-view");

  // ---------- Campanha de Natal 2026: presente no portal (só quem está na tabela natal_presente) ----------
  // Aparece até 31/12/2026 (ou com ?natal=1 para testar). Quem aderiu continua com tudo na aba Indicações, sem prazo.
  let natal = null, ntFoco = null;
  const NT_FIM = "2026-12-31";
  const ntNoAr = () => /[?&]natal=1\b/.test(location.search) || hojeISO() <= NT_FIM;
  const ntMes = iso => { const [y, m] = iso.split("-").map(Number); return new Date(y, m, 1).toLocaleDateString(locale(), { month: "long", year: "numeric" }); };   // mês seguinte ao fim do fundador
  try { if (/[?&]presente=1\b/.test(location.search)) sessionStorage.setItem("aurea_presente", "1"); } catch (e) {}
  async function loadNatal() {
    natal = null;
    try {
      const r = await sb.from("natal_presente").select("cliente_email,slug,nome,empresa,fundador_ate,aberto_em,aderiu_em").eq("cliente_email", folder).maybeSingle();
      if (!r.error && r.data) natal = r.data;
    } catch (e) { /* tabela ainda não existe */ }
    ntSync();
    if (!somenteLeitura()) {
      let pedido = false; try { pedido = sessionStorage.getItem("aurea_presente") === "1"; sessionStorage.removeItem("aurea_presente"); } catch (e) {}
      if (pedido && ntTem()) setTimeout(() => swap(() => go("ind")), 300);   // link do e-mail: depois do login, vai direto para a árvore
    }
  }
  // O presente fica embaixo da árvore, na aba Indicações; o cartão do Painel leva até lá
  const ntTem = () => !!natal && ntNoAr();
  function ntSync() {
    const on = ntTem(), ab = !!(natal && natal.aberto_em);
    $("nt-card").hidden = !on || ab;
    $("nt-arvore").hidden = !on;
    $("nt-gift").classList.toggle("aberto", ab);
    $("nt-gift-t").textContent = T(ab ? "nt_click2" : "nt_click");
    // Presentinho no menu (no lugar do número): some quando o cliente abre o presente
    $("nav-ind-gift").hidden = $("nav-more-gift").hidden = !on || ab;
    // Texto ao lado da árvore: antes de abrir, depois de abrir e depois de aderir; contagem até 31/12
    if (natal) {
      const ad = !!natal.aderiu_em, est = ad ? 2 : ab ? 1 : 0;
      $("nt-h").textContent = T("nt_h" + est);
      $("nt-d").textContent = T("nt_d" + est);
      const dias = Math.round((new Date(NT_FIM + "T12:00:00") - new Date(hojeISO() + "T12:00:00")) / 864e5);
      $("nt-prazo").hidden = ad || dias < 0;
      $("nt-dias").hidden = dias === 0;
      $("nt-dias").textContent = dias;
      $("nt-prazo-t").textContent = dias === 0 ? T("nt_ult") : T(dias === 1 ? "nt_dia1" : est === 1 ? "nt_dias_ad" : "nt_dias");
    }
    $("nav-ind").hidden = !parceiro && !on;
  }
  function renderNt(erro) {
    const ro = somenteLeitura(), b = $("nt-body");
    if (natal.aderiu_em && parceiro && ntUsado()) {
      const p = ntPrimeiro();
      b.innerHTML = `<p class="nt-ok">${T("nt_in").replace("{d}", dataLonga(natal.aderiu_em.slice(0, 10)))}</p><p>${T("nt_usado").replace("{n}", escH(p.nome)).replace("{x}", ntExt(p))}</p>`
        + `<button type="button" class="nt-btn" id="nt-go">${T("nt_go_ind")}</button>`;
    } else if (natal.aderiu_em) {
      const u = ntLink((parceiro && parceiro.slug) || natal.slug);
      b.innerHTML = `<p class="nt-ok">${T("nt_in").replace("{d}", dataLonga(natal.aderiu_em.slice(0, 10)))}</p><p>${T("nt_share")}</p>
        <div class="ind-link"><input type="text" readonly id="nt-url" value="${escH(u)}" aria-label="Link"><button class="btn btn-gold sm" type="button" id="nt-copy">${T("ind_copy")}</button>
        <a class="btn btn-line sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(T("nt_wa_msg").replace("{u}", u))}">${T("ind_wa")}</a></div>
        <p class="ind-ok" id="nt-copied" hidden>${T("ind_copied")}</p>`
        + (parceiro ? `<button type="button" class="nt-btn" id="nt-go">${T("nt_go_ind")}</button>` : "");
    } else {
      b.innerHTML = `<p>${T("nt_p1")}</p><p class="nt-dest">${T("nt_p2")}</p><p>${natal.fundador_ate ? T("nt_p3d").replace("{m}", ntMes(natal.fundador_ate)) : T("nt_p3")}</p>
        <button type="button" class="nt-btn" id="nt-join"${ro ? " disabled" : ""}>${T("nt_join")}</button>`
        + (ro ? `<p class="nt-fine">${T("nt_adm")}</p>` : "") + (erro ? `<p class="nt-err" role="alert">${erro}</p>` : "")
        + `<p class="nt-fine">${T("nt_fine")}</p>`;
    }
  }
  function ntAbrir() {
    if (!natal) return;
    renderNt();
    ntFoco = document.activeElement;
    $("nt-ov").hidden = false; document.body.style.overflow = "hidden";
    $("nt-x").focus();
    if (!natal.aberto_em && !somenteLeitura()) {
      natal.aberto_em = new Date().toISOString(); ntSync();
      sb.rpc("natal_abrir").then(() => {}, () => {});
    }
  }
  function ntFechar() {
    $("nt-ov").hidden = true; document.body.style.overflow = "";
    if (ntFoco && ntFoco.focus) ntFoco.focus();
  }
  $("nt-gift").addEventListener("click", ntAbrir);
  $("nt-card").addEventListener("click", () => swap(() => go("ind")));
  $("nt-x").addEventListener("click", ntFechar);
  $("nt-ov").addEventListener("click", e => { if (e.target === $("nt-ov")) ntFechar(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("nt-ov").hidden) ntFechar(); });
  document.addEventListener("click", e => { const a = e.target.closest("[data-nt-open]"); if (a) { e.preventDefault(); ntAbrir(); } });
  $("nt-body").addEventListener("click", async e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.id === "nt-copy") {
      const u = $("nt-url").value;
      try { await navigator.clipboard.writeText(u); } catch (x) { $("nt-url").select(); try { document.execCommand("copy"); } catch (y) {} }
      $("nt-copied").hidden = false;
    } else if (t.id === "nt-go") {
      ntFechar(); swap(() => go("ind"));
    } else if (t.id === "nt-join" && !somenteLeitura()) {
      t.disabled = true; t.textContent = T("nt_joining");
      let r; try { r = await sb.rpc("natal_aderir"); } catch (x) { r = { error: x }; }
      if (r.error) { renderNt(T(/encerrada/.test(String(r.error.message || "")) ? "nt_e_fim" : "nt_e")); return; }
      natal.aderiu_em = new Date().toISOString(); natal.aberto_em = natal.aberto_em || natal.aderiu_em;
      await loadInd();
      renderNt(); ntSync(); if (page === "ind") renderInd();
    }
  });

  // ---------- Indicações (só quem é parceiro: parceiros.email = login do portal) ----------
  let parceiro = null, indicacoes = [];
  const IND_COLS = "id,parceiro_slug,nome,criado_em,status,servico_fechado,data_fechamento,credito_valor,credito_aplicado_em";
  const IND_COLS2 = IND_COLS + ",campanha,meses_ativos";   // colunas da campanha de Natal (SQL de 03/12)
  // ---------- Imposto: declarações, checklist, questionário, fatura (Relay) e resumo ----------
  // Documentos e a declaração em PDF ficam no portal do software de imposto (link_docs): nada com SSN/ITIN passa por aqui.
  let imp = { decls: [], docs: {}, q: {}, ano: null }, servicos = { bookkeeping: true, imposto: false };
  const IMP_PASSOS = ["docs", "preparo", "revisao", "assinatura", "transmitida", "aceita"];
  // cliente novo (prospect): Documentos → Orçamento → Carta e sinal → Preparação ...
  const IMP_PASSOS_ORC = ["docs", "orcamento", "carta", "preparo", "revisao", "assinatura", "transmitida", "aceita"];
  // "docs_depois": documentos iniciais para o orçamento e, depois da carta e do sinal, os documentos completos
  const IMP_PASSOS_ORC2 = ["inicial", "orcamento", "carta", "docs", "preparo", "revisao", "assinatura", "transmitida", "aceita"];
  // cliente novo: Documentos pré-assinatura → Orçamento → Carta e sinal → Documentos de <ano> → Preparação ...
  const impNovo = d => !!(d.com_orcamento || d.docs_depois || ["inicial", "orcamento", "carta"].includes(d.status));
  const impPassos = d => impNovo(d) ? IMP_PASSOS_ORC2 : IMP_PASSOS;
  const impEtapa = (d, p) => p === "docs" && impNovo(d) ? T("imp_s_docs2").replace("{a}", d.ano) : T("imp_s_" + p);
  const IMP_ANTES = ["inicial", "docs", "orcamento", "carta"];   // ainda não começou a preparação
  let impAprovando = null;
  const IMP_Q = [
    ["endereco", "Você mudou de endereço ou de estado em {a}?", "Did you move (new address or new state) in {a}?"],
    ["civil", "O seu estado civil mudou (casou, separou, ficou viúvo)?", "Did your marital status change (married, separated, widowed)?"],
    ["dependentes", "Nasceu, foi adotado ou passou a morar com você algum dependente? Ou algum deixou de ser?", "Did you have, adopt or take in a dependent? Or did someone stop being one?"],
    ["w2", "Você (ou o cônjuge) trabalhou com salário em folha (W-2)?", "Did you (or your spouse) work for wages (W-2)?"],
    ["autonomo", "Trabalhou por conta própria ou recebeu 1099 (NEC, MISC, K)?", "Did you work for yourself or receive a 1099 (NEC, MISC, K)?"],
    ["casa", "Comprou ou vendeu imóvel, ou paga financiamento de casa (Form 1098)?", "Did you buy or sell a home, or do you pay a mortgage (Form 1098)?"],
    ["saude", "Teve plano de saúde do Marketplace / Obamacare (Form 1095-A)?", "Did you have Marketplace / Obamacare health insurance (Form 1095-A)?"],
    ["creche", "Pagou creche, babá ou escola de verão para filhos menores de 13 anos?", "Did you pay for daycare, a babysitter or summer camp for children under 13?"],
    ["estudo", "Pagou faculdade (Form 1098-T) ou juros de empréstimo estudantil?", "Did you pay college tuition (Form 1098-T) or student loan interest?"],
    ["investimentos", "Vendeu ações, criptomoedas ou outros investimentos?", "Did you sell stocks, crypto or other investments?"],
    ["aposentadoria", "Colocou dinheiro ou tirou dinheiro de IRA ou 401(k)?", "Did you put money into or take money out of an IRA or 401(k)?"],
    ["estimado", "Pagou imposto estimado durante o ano (federal ou estadual)?", "Did you make estimated tax payments during the year (federal or state)?"],
    ["carta", "Recebeu carta do IRS ou do estado?", "Did you get a letter from the IRS or the state?"],
    ["banco", "A conta para receber a restituição mudou desde a última declaração?", "Has the account for your refund changed since your last return?"]
  ];
  // A aba aparece para quem tem declaração e também para todo cliente de bookkeeping (quem não contratou vê o convite)
  const impTem = () => imp.decls.length > 0 || !!servicos.bookkeeping || !!servicos.imposto;   // só imposto: a aba existe mesmo antes da ficha publicada
  const impSo = () => !servicos.bookkeeping && impTem();
  async function loadImposto() {
    imp = { decls: [], docs: {}, q: {}, ano: imp.ano };
    servicos = { bookkeeping: true, imposto: false };
    try {
      const sv = await sb.from("cliente_servicos").select("bookkeeping,imposto").eq("cliente_email", folder).maybeSingle();
      if (!sv.error && sv.data) servicos = sv.data;
      const d = await sb.from("imposto_declaracoes").select("*").eq("cliente_email", folder).order("ano", { ascending: false }).order("chave");
      if (!d.error) imp.decls = d.data || [];
      if (imp.decls.length) {
        const [docs, q] = await Promise.all([
          sb.from("imposto_documentos").select("id,declaracao_id,chave,nome,detalhe,ordem,status,cliente_em").in("declaracao_id", imp.decls.map(x => x.id)).order("ordem"),
          sb.from("imposto_questionario").select("ano,respostas,enviado_em,atualizado_em").eq("cliente_email", folder)
        ]);
        if (!docs.error) (docs.data || []).forEach(x => (imp.docs[x.declaracao_id] = imp.docs[x.declaracao_id] || []).push(x));
        if (!q.error) (q.data || []).forEach(x => { imp.q[x.ano] = x; });
      }
    } catch (e) { /* tabelas ainda não criadas */ }
    const anos = impAnos();
    if (!anos.includes(imp.ano)) imp.ano = anos[0] || null;
    impSync();
  }
  const impAnos = () => [...new Set(imp.decls.map(x => x.ano))].sort((a, b) => b - a);
  // Quantas coisas o cliente precisa fazer (documentos faltando + assinatura + fatura em aberto + questionário não enviado)
  function impPendentes() {
    let n = 0;
    imp.decls.filter(d => d.ano === imp.ano).forEach(d => {
      if (["docs", "inicial"].includes(d.status)) n += (imp.docs[d.id] || []).filter(x => x.status === "falta").length;
      if (d.status === "assinatura") n++;
      if (d.status === "orcamento" && d.orcamento_valor != null && !d.orcamento_aprovado_em) n++;
      if (d.status === "carta") { if (d.carta_link && !d.carta_assinada_em) n++; if (d.sinal_link && !d.sinal_pago_em) n++; }
      if (d.fatura_valor != null && d.fatura_link && !d.fatura_paga_em) n++;
    });
    if (imp.ano && impQAberto() && !(imp.q[imp.ano] && imp.q[imp.ano].enviado_em)) n++;
    return n;
  }
  // questionário do ano: some quando todas as declarações do ano vêm com "questionario": false (ex.: cliente que já respondeu o formulário)
  // perguntas do ano: as próprias do cliente (campo "perguntas" das declarações) ou, sem elas, as 14 fixas
  function impQLista() {
    const proprias = [], vistas = new Set();
    imp.decls.filter(d => d.ano === imp.ano && d.questionario !== false && Array.isArray(d.perguntas)).forEach(d => d.perguntas.forEach(p => {
      if (p && p.chave && p.texto && !vistas.has(p.chave)) { vistas.add(p.chave); proprias.push([p.chave, p.texto, p.texto_en || p.texto, p.tipo || "sim_nao"]); }
    }));
    return proprias.length ? proprias : IMP_Q.map(q => [q[0], q[1], q[2], "sim_nao"]);
  }
  const impQUsa = () => imp.decls.some(d => d.ano === imp.ano && d.questionario !== false);
  const impQAberto = () => impQUsa() && imp.decls.some(d => d.ano === imp.ano && ["inicial", "docs", "orcamento", "carta", "preparo"].includes(d.status));
  function impSync() {
    document.body.classList.toggle("so-imposto", impSo());
    $("nav-imp").hidden = !impTem();
    const n = impTem() ? impPendentes() : 0;
    $("nav-imp-n").hidden = !n; $("nav-imp-n").textContent = n;
    if (typeof arrumarNav === "function") arrumarNav();
  }
  function impLinkBtn(d, chave, cls = "btn btn-gold sm") {
    return d.link_docs ? `<a class="${cls}" href="${escH(d.link_docs)}" target="_blank" rel="noopener">${T(chave)}</a>` : "";
  }
  // Orçamento: o cliente aprova no portal (confirmação em 2 cliques)
  function impOrcBtn(d, ro) {
    if (d.orcamento_valor == null) return "";
    if (d.orcamento_aprovado_em) return `<span class="imp-feito">✓ ${T("imp_orc_ok").replace("{d}", dataLonga(d.orcamento_aprovado_em.slice(0, 10)))}</span>`;
    if (impAprovando === d.id) return `<div class="imp-conf"><span>${T("imp_orc_conf").replace("{v}", money2(d.orcamento_valor))}</span>
      <button type="button" class="btn btn-gold sm" data-imp-aprovar-ok="${d.id}">${T("imp_orc_sim")}</button>
      <button type="button" class="btn btn-line sm" data-imp-aprovar-nao="1">${T("imp_orc_nao")}</button></div>`;
    return `<button type="button" class="btn btn-gold sm" data-imp-aprovar="${d.id}"${ro ? " disabled" : ""}>${T("imp_orc_btn").replace("{v}", money2(d.orcamento_valor))}</button>`;
  }
  // Carta de engajamento e sinal: links de fora (assinatura e Relay); a Aurea marca no JSON quando assinou/pagou
  function impCartaBtns(d) {
    const b = [];
    if (d.carta_assinada_em) b.push(`<span class="imp-feito">✓ ${T("imp_carta_ok").replace("{d}", dataLonga(d.carta_assinada_em))}</span>`);
    else if (d.carta_link) b.push(`<a class="btn btn-gold sm" href="${escH(d.carta_link)}" target="_blank" rel="noopener">${T("imp_carta_btn")}</a>`);
    if (d.sinal_pago_em) b.push(`<span class="imp-feito">✓ ${T("imp_sinal_ok").replace("{d}", dataLonga(d.sinal_pago_em))}</span>`);
    else if (d.sinal_link) b.push(`<a class="btn ${d.carta_assinada_em ? "btn-gold" : "btn-line"} sm" href="${escH(d.sinal_link)}" target="_blank" rel="noopener">${T("imp_sinal_btn").replace("{v}", d.sinal_valor != null ? money2(d.sinal_valor) : "")}</a>`);
    return b.length ? `<div class="imp-btns">${b.join("")}</div>` : "";
  }
  // Prazo do preço early bird (até a carta assinada e o sinal pago)
  function impEarly(d) {
    if (!d.early_bird_ate) return "";
    const depoisCarta = impNovo(d) && d.status === "docs";   // documentos completos depois da carta
    if (!["inicial", "docs", "orcamento", "carta"].includes(d.status)) return "";
    if (d.carta_assinada_em && d.sinal_pago_em) return `<div class="imp-early ok">✓ ${T("imp_eb_ok")}</div>`;
    if (depoisCarta) return "";
    const [y, m, dd] = d.early_bird_ate.split("-").map(Number), fim = new Date(y, m - 1, dd), hoje0 = new Date(); hoje0.setHours(0, 0, 0, 0);
    const dias = Math.round((fim - hoje0) / 864e5);
    if (dias < 0) return `<div class="imp-early fim">${T("imp_eb_fim").replace("{d}", dataLonga(d.early_bird_ate))}</div>`;
    return `<div class="imp-early"><b>${T("imp_eb_t")}</b> ${T("imp_eb_d").replace("{d}", dataLonga(d.early_bird_ate))}
      <span class="imp-eb-n">${dias === 0 ? T("imp_eb_hoje") : (dias === 1 ? T("imp_eb_1") : T("imp_eb_n").replace("{n}", dias))}</span></div>`;
  }
  function impAvisarOrc(d) {
    const chave = (typeof WEB3FORMS_KEY !== "undefined") ? WEB3FORMS_KEY : "";
    if (!chave) return;
    const nome = perfil.nome || folder;
    fetch("https://api.web3forms.com/submit", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ access_key: chave, from_name: "Aurea portal", subject: `${nome} ✧ Aprovou o orçamento do imposto`,
        message: `${nome} aprovou no portal o orçamento da declaração.\n\nLogin: ${folder}\nDeclaração: ${d.titulo} (${d.ano})\nValor: ${money2(d.orcamento_valor)}\n\nPróximo passo: mandar a carta de engajamento e o link do sinal (carta_link e sinal_link no JSON, status "carta").` })
    }).catch(() => {});
  }
  function impDecl(d, ro) {
    const PASSOS = impPassos(d);
    const idx = ["aceita", "concluida"].includes(d.status) ? PASSOS.length : PASSOS.indexOf(d.status);
    // Datas do passo a passo: etapa feita mostra quando terminou; etapa que falta mostra o prazo (laranja se passou)
    const et = d.etapas || {}, hoje = hojeISO();
    const feitoEm = p => (et[p] && et[p].feito) || (p === "transmitida" && d.transmitida_em) || (p === "aceita" && d.aceita_em)
      || (p === "orcamento" && d.orcamento_aprovado_em && d.orcamento_aprovado_em.slice(0, 10)) || null;
    const prazoDe = p => (et[p] && et[p].prazo) || (p === "docs" && d.prazo_docs) || (p === "transmitida" && d.prazo) || (p === "carta" && d.early_bird_ate) || null;
    const diaMes = iso => { const [y, m, dd] = iso.split("-").map(Number); return new Date(y, m - 1, dd).toLocaleDateString(locale(), { day: "2-digit", month: "2-digit" }); };
    const passos = PASSOS.map((p, i) => {
      const f = feitoEm(p), pz = prazoDe(p), feito = i < idx;
      const sub = feito ? (f ? `<small class="imp-dt ok">${diaMes(f)}</small>` : "")
        : pz ? `<small class="imp-dt${pz < hoje ? " late" : ""}">${T("imp_ate").replace("{d}", diaMes(pz))}</small>` : "";
      return `<li class="${feito ? "feito" : i === idx ? "atual" : ""}"><span>${impEtapa(d, p)}</span>${sub}</li>`;
    }).join("");
    const acao = ["inicial", "docs", "assinatura", "orcamento", "carta"].includes(d.status);
    const chip = d.status === "concluida" || d.status === "aceita" ? "ok" : acao ? "acao" : "";
    const botao = ["docs", "inicial"].includes(d.status) ? impLinkBtn(d, "imp_b_docs") : d.status === "assinatura" ? impLinkBtn(d, "imp_b_assinar")
      : ["aceita", "concluida", "transmitida"].includes(d.status) ? impLinkBtn(d, "imp_b_baixar", "btn btn-line sm")
      : d.status === "orcamento" ? impOrcBtn(d, ro) : d.status === "carta" ? impCartaBtns(d) : "";
    let h = `<div class="pcard imp-card"><div class="imp-head"><h2>${escH(d.titulo)}</h2>${d.formulario ? `<small>Form ${escH(d.formulario)}</small>` : ""}
      <span class="imp-chip ${chip}">${impEtapa(d, d.status)}</span></div>
      <ol class="imp-linha" style="--np:${PASSOS.length}">${passos}</ol>
      <div class="imp-agora${acao ? " acao" : ""}"><p>${T("imp_a_" + d.status + (impNovo(d) && d.status === "carta" ? "2" : "") + (impNovo(d) && d.status === "docs" ? "2" : "")).replace("{a}", d.ano)}</p>${botao}</div>${impEarly(d)}`;
    // Checklist
    const docs = imp.docs[d.id] || [];
    if (docs.length) {
      const prontos = docs.filter(x => x.status !== "falta").length;
      h += `<div class="imp-sec"><h3>${T("imp_docs_t")} <small>${T("imp_docs_n").replace("{a}", prontos).replace("{b}", docs.length)}</small></h3>
        <div class="imp-bar"><i style="width:${Math.round(prontos / docs.length * 100)}%"></i></div><ul class="imp-docs">`
        + docs.map(x => {
          const pode = !ro && IMP_ANTES.includes(d.status) && x.status !== "recebido";
          const acts = x.status === "falta"
            ? `<button type="button" data-imp-doc="${x.id}" data-st="enviado"${pode ? "" : " disabled"}>${T("imp_d_enviei")}</button><button type="button" data-imp-doc="${x.id}" data-st="nao_tem"${pode ? "" : " disabled"}>${T("imp_d_naotenho")}</button>`
            : x.status === "recebido" ? "" : `<button type="button" data-imp-doc="${x.id}" data-st="falta"${pode ? "" : " disabled"}>${T("imp_d_desfazer")}</button>`;
          return `<li><div class="imp-doc-t"><b>${escH(x.nome)}</b>${x.detalhe ? `<span>${escH(x.detalhe)}</span>` : ""}</div>
            <span class="imp-st ${x.status}">${T("imp_d_" + x.status)}</span><div class="imp-acts">${acts}</div></li>`;
        }).join("") + `</ul><p class="imp-q-msg err" id="imp-doc-e-${d.id}" hidden>${T("imp_d_e")}</p></div>`;
    }
    // Honorários
    if (d.fatura_valor != null || d.orcamento_valor != null) {
      const fat = d.fatura_valor != null;
      h += `<div class="imp-sec"><h3>${T("imp_fat_t")}</h3><div class="imp-fat"><span>${T(fat ? "imp_fat" : "imp_orc")}</span><b>${money2(fat ? d.fatura_valor : d.orcamento_valor)}</b>`
        + (fat ? (d.fatura_paga_em ? `<span class="pago">${T("imp_pago").replace("{d}", dataLonga(d.fatura_paga_em))}</span>`
          : `<span>${T("imp_aberto")}</span>${d.fatura_link ? `<a class="btn btn-gold sm" href="${escH(d.fatura_link)}" target="_blank" rel="noopener">${T("imp_pagar")}</a>` : ""}`) : "")
        + `</div></div>`;
    }
    // Resultado
    if (d.resultado || d.transmitida_em || d.aceita_em || d.estadual) {
      const cx = [];
      if (d.resultado === "restituicao") cx.push(`<span class="bom"><b>${money2(d.resultado_valor || 0)}</b>${T("imp_rest")}</span>`);
      if (d.resultado === "a_pagar") cx.push(`<span><b>${money2(d.resultado_valor || 0)}</b>${T("imp_pagarirs")}</span>`);
      if (d.resultado === "zero") cx.push(`<span><b>US$ 0</b>${T("imp_zero")}</span>`);
      if (d.estadual) cx.push(`<span><b style="font-size:15px">${escH(d.estadual)}</b>${T("imp_estadual")}</span>`);
      if (d.transmitida_em) cx.push(`<span><b style="font-size:16px">${dataLonga(d.transmitida_em)}</b>${T("imp_transm")}</span>`);
      if (d.aceita_em) cx.push(`<span><b style="font-size:16px">${dataLonga(d.aceita_em)}</b>${T("imp_aceita")}</span>`);
      h += `<div class="imp-sec"><h3>${T("imp_res_t")}</h3><div class="imp-res">${cx.join("")}</div></div>`;
    }
    if (d.nota) h += `<div class="imp-nota"><b>${T("imp_nota")}:</b> ${escH(fmtTxt(d.nota))}</div>`;
    return h + `</div>`;
  }
  let impQEditando = false;
  function impQRender(msg, erro) {
    const box = $("imp-q"), ano = imp.ano, ro = somenteLeitura();
    box.hidden = !ano || !impQUsa();
    if (box.hidden) return;
    const q = imp.q[ano] || { respostas: {} }, r = q.respostas || {};
    const aberto = impQAberto();
    let h = `<h2>${T("imp_q_t").replace("{a}", ano)}</h2>`;
    const emRevisao = imp.decls.some(d => d.ano === ano && ["revisao", "assinatura"].includes(d.status));
    if (q.enviado_em && !impQEditando) {
      h += `<p class="imp-q-ok">${T("imp_q_enviado").replace("{d}", dataLonga(q.enviado_em.slice(0, 10)))}</p>`
        + (aberto ? `<div class="imp-q-acts"><button type="button" class="btn btn-line sm" id="imp-q-edit"${ro ? " disabled" : ""}>${T("imp_q_editar")}</button></div>`
          : emRevisao ? `<p class="imp-seg" style="margin-top:10px">${T("imp_q_trava")}</p>` : "");
      box.innerHTML = h; return;
    }
    if (!aberto) { box.hidden = true; return; }   // declaração já adiantada e questionário nunca enviado: o cartão some
    const pt = currentLang !== "en";
    const lista = impQLista(), proprias = lista.some(x => x[3] !== "sim_nao") || lista.length !== IMP_Q.length || lista[0][0] !== IMP_Q[0][0];
    h += `<p class="ind-help">${T(proprias ? "imp_q_d2" : "imp_q_d")}</p><ol class="imp-q-lista">` + lista.map(([id, qp, qe, tipo]) => {
      const v = r[id] || {}, txt = escH((pt ? qp : qe).replace("{a}", ano));
      if (tipo === "texto") return `<li><div class="imp-q-p"><span>${txt}</span></div>
        <textarea class="imp-q-d" data-impq-t="${id}" maxlength="1000"${ro ? " disabled" : ""}>${escH(v.d || "")}</textarea></li>`;
      if (tipo === "data") return `<li><div class="imp-q-p"><span>${txt}</span><input type="date" class="imp-q-dt" data-impq-dt="${id}" value="${escH(v.d || "")}"${ro ? " disabled" : ""}></div></li>`;
      return `<li><div class="imp-q-p"><span>${txt}</span><div class="imp-sn">
        <label><input type="radio" name="impq-${id}" value="sim"${v.r === "sim" ? " checked" : ""}${ro ? " disabled" : ""}>${T("imp_q_sim")}</label>
        <label><input type="radio" name="impq-${id}" value="nao"${v.r === "nao" ? " checked" : ""}${ro ? " disabled" : ""}>${T("imp_q_nao")}</label></div></div>
        <textarea class="imp-q-d" data-impq-d="${id}" maxlength="400" placeholder="${escH(T("imp_q_det"))}"${v.r === "sim" ? "" : " hidden"}${ro ? " disabled" : ""}>${escH(v.d || "")}</textarea></li>`;
    }).join("") + `<li><div class="imp-q-p"><span>${T("imp_q_mais")}</span></div><textarea class="imp-q-d" id="impq-mais" maxlength="1000"${ro ? " disabled" : ""}>${escH(r._mais || "")}</textarea></li></ol>
      <div class="imp-q-acts"><button type="button" class="btn btn-gold sm" id="imp-q-env"${ro ? " disabled" : ""}>${T("imp_q_env")}</button>
      <button type="button" class="btn btn-line sm" id="imp-q-rasc"${ro ? " disabled" : ""}>${T("imp_q_rasc")}</button>
      <span class="imp-q-msg${erro ? " err" : ""}" id="imp-q-msg" role="status">${msg || ""}</span></div>`;
    box.innerHTML = h;
  }
  function impQColetar() {
    const r = {};
    impQLista().forEach(([id, , , tipo]) => {
      if (tipo === "texto" || tipo === "data") {
        const el = document.querySelector(tipo === "texto" ? `[data-impq-t="${id}"]` : `[data-impq-dt="${id}"]`), val = el ? el.value.trim().slice(0, 1000) : "";
        if (val) r[id] = { r: tipo, d: val };
        return;
      }
      const sel = document.querySelector(`input[name="impq-${id}"]:checked`), d = document.querySelector(`[data-impq-d="${id}"]`);
      if (sel) r[id] = { r: sel.value, d: sel.value === "sim" && d ? d.value.trim().slice(0, 400) : "" };
    });
    const m = $("impq-mais"); if (m && m.value.trim()) r._mais = m.value.trim().slice(0, 1000);
    return r;
  }
  function renderImp() {
    const ro = somenteLeitura();
    $("imp-adm").hidden = !ro;
    const anos = impAnos();
    if (!anos.length && servicos.imposto) {   // cliente de imposto cuja ficha a Aurea ainda não publicou: aviso de preparação (não o convite)
      $("imp-top").innerHTML = "";
      $("imp-decls").innerHTML = `<div class="pcard imp-card imp-convite"><span class="nt-tag">${T("imp_prep_tag")}</span><h2>${T("imp_prep_t")}</h2><p>${T("imp_prep_d")}</p></div>`;
      $("imp-q").hidden = true; return;
    }
    if (!anos.length) {   // cliente de bookkeeping que ainda não contratou o imposto com a Aurea: convite
      const wa = "https://wa.me/13259565160?text=" + encodeURIComponent(T("imp_cv_wa"));
      $("imp-top").innerHTML = "";
      $("imp-decls").innerHTML = `<div class="pcard imp-card imp-convite"><span class="nt-tag">${T("imp_cv_tag")}</span><h2>${T("imp_cv_t")}</h2>
        <p>${T("imp_cv_d")}</p><ul class="imp-cv-lista"><li>${T("imp_cv_1")}</li><li>${T("imp_cv_2")}</li><li>${T("imp_cv_3")}</li></ul>
        <div class="imp-q-acts"><a class="btn btn-gold sm" href="https://aureafi.com/orcamento-impostos" target="_blank" rel="noopener">${T("imp_cv_form")}</a>
        <a class="btn btn-line sm" href="${wa}" target="_blank" rel="noopener">${T("imp_cv_whats")}</a></div></div>`;
      $("imp-q").hidden = true; return;
    }
    const ds = imp.decls.filter(d => d.ano === imp.ano);
    const pzD = ds.map(d => d.prazo_docs).filter(Boolean).sort()[0], pzE = ds.map(d => d.prazo).filter(Boolean).sort()[0];
    $("imp-top").innerHTML = (anos.length > 1 ? `<label>${T("imp_ano")} <select id="imp-ano">${anos.map(a => `<option value="${a}"${a === imp.ano ? " selected" : ""}>${T("imp_ano_v").replace("{a}", a)}</option>`).join("")}</select></label>` : "")
      + `<div class="imp-prazos">${pzD ? `<span>${T("imp_pz_docs")} <b>${dataLonga(pzD)}</b></span>` : ""}${pzE && ds.length === 1 ? `<span>${T("imp_pz_ent")} <b>${dataLonga(pzE)}</b></span>` : ""}</div>`;
    $("imp-decls").innerHTML = ds.map(d => impDecl(d, ro)).join("");
    impQRender();
  }
  $("p-imp").addEventListener("change", e => {
    if (e.target.id === "imp-ano") { imp.ano = +e.target.value; impQEditando = false; impSync(); renderImp(); return; }
    const m = /^impq-(.+)$/.exec(e.target.name || "");
    if (m) { const d = document.querySelector(`[data-impq-d="${m[1]}"]`); if (d) d.hidden = e.target.value !== "sim"; }
  });
  $("p-imp").addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b || somenteLeitura()) return;
    if (b.dataset.impAprovar) { impAprovando = b.dataset.impAprovar; renderImp(); return; }
    if (b.dataset.impAprovarNao) { impAprovando = null; renderImp(); return; }
    if (b.dataset.impAprovarOk) {
      const d = imp.decls.find(x => x.id === b.dataset.impAprovarOk); b.disabled = true;
      let r; try { r = await sb.rpc("imposto_aprovar_orcamento", { p_id: d.id }); } catch (x) { r = { error: x }; }
      impAprovando = null;
      if (r.error) { renderImp(); const e2 = $("imp-doc-e-" + d.id); if (e2) e2.hidden = false; return; }
      d.orcamento_aprovado_em = r.data || new Date().toISOString(); d.status = "carta";
      impAvisarOrc(d); impSync(); renderImp(); return;
    }
    if (b.dataset.impDoc) {
      const id = b.dataset.impDoc, st = b.dataset.st, doc = Object.values(imp.docs).flat().find(x => x.id === id);
      b.closest(".imp-acts").querySelectorAll("button").forEach(x => { x.disabled = true; });
      let r; try { r = await sb.rpc("imposto_marcar_doc", { p_id: id, p_status: st }); } catch (x) { r = { error: x }; }
      if (r.error) { const e2 = $("imp-doc-e-" + (doc && doc.declaracao_id)); if (e2) e2.hidden = false; renderImp(); return; }
      if (doc) { doc.status = st; doc.cliente_em = new Date().toISOString(); }
      impSync(); renderImp();
    } else if (b.id === "imp-q-edit") {
      impQEditando = true; impQRender();
    } else if (b.id === "imp-q-env" || b.id === "imp-q-rasc") {
      const enviar = b.id === "imp-q-env", r = impQColetar();
      if (enviar) { const falta = impQLista().filter(([id]) => !r[id]).length; if (falta) { impQRender(T("imp_q_falta").replace("{n}", falta), true); return; } }
      const msg = $("imp-q-msg"); msg.className = "imp-q-msg"; msg.textContent = T("imp_q_salvando"); b.disabled = true;
      let res; try { res = await sb.rpc("imposto_salvar_questionario", { p_ano: imp.ano, p_respostas: r, p_enviar: enviar }); } catch (x) { res = { error: x }; }
      if (res.error) { b.disabled = false; msg.className = "imp-q-msg err"; msg.textContent = T("imp_q_e"); return; }
      const ant = imp.q[imp.ano] || {}, agora = new Date().toISOString();
      imp.q[imp.ano] = { ano: imp.ano, respostas: r, enviado_em: enviar ? agora : ant.enviado_em || null, atualizado_em: agora };
      if (enviar) { impQEditando = false; impSync(); impQRender(); } else { impQRender(T("imp_q_salvo")); impSync(); }
    }
  });

  // ---------- Invoices (extra de emissão de invoices): a receber, pedidos, lista, PDF e gráfico com a faixa ----------
  let inv = { ativo: false, faixa: null, incluso: false, testeAte: null, testeUsado: false, clientes: [], invoices: [], pedidos: [], faixas: [] }, invFiltro = "abertas", invForm = false, invMsg = "", invConfirma = false, invErro = "";
  const invTem = () => !!servicos.bookkeeping || inv.ativo;   // cliente só de imposto não vê a aba (a não ser que tenha o extra)
  async function loadInvoices() {
    inv = { ativo: false, faixa: null, incluso: false, testeAte: null, testeUsado: false, clientes: [], invoices: [], pedidos: [], faixas: [] };
    try {
      const sv = await sb.from("cliente_servicos").select("invoices,invoices_faixa,invoices_incluso,invoices_teste_ate,invoices_teste_em").eq("cliente_email", folder).maybeSingle();
      if (!sv.error && sv.data) {
        inv.ativo = !!sv.data.invoices; inv.faixa = sv.data.invoices_faixa; inv.incluso = !!sv.data.invoices_incluso;
        inv.testeAte = sv.data.invoices_teste_ate; inv.testeUsado = !!sv.data.invoices_teste_em;
      }
      if (inv.ativo) {
        const [c, i, p, f] = await Promise.all([
          sb.from("inv_clientes").select("id,nome,email").eq("cliente_email", folder).eq("ativo", true).order("nome"),
          sb.from("inv_invoices").select("*").eq("cliente_email", folder).order("data", { ascending: false }),
          sb.from("inv_pedidos").select("id,criado_em,cliente_id,cliente_novo,total,status,prazo,invoice_numero").eq("cliente_email", folder).order("criado_em", { ascending: false }),
          sb.from("invoices_faixas").select("nome,minimo,maximo").order("ordem")
        ]);
        if (!c.error) inv.clientes = c.data || [];
        if (!i.error) inv.invoices = i.data || [];
        if (!p.error) inv.pedidos = p.data || [];
        if (!f.error) inv.faixas = f.data || [];
      }
    } catch (e) { /* tabelas ainda não criadas */ }
    invSync();
  }
  const invDiasAtraso = x => x.vencimento ? Math.round((new Date(hojeISO() + "T12:00:00") - new Date(x.vencimento + "T12:00:00")) / 864e5) : 0;
  function invStatus(x) {
    if (x.anulada) return "anulada";
    if (+x.saldo <= 0) return "paga";
    if (invDiasAtraso(x) > 0) return "vencida";
    return +x.saldo < +x.total ? "parcial" : "aberta";
  }
  function invSync() {
    $("nav-inv").hidden = !invTem();
    const venc = inv.invoices.filter(x => invStatus(x) === "vencida").length;
    $("nav-inv-n").hidden = !venc; $("nav-inv-n").textContent = venc;
  }
  // Contagem do mês: cada invoice vale 1, a recorrente vale meia; anuladas não contam
  function invPorMes() {
    const m = {};
    inv.invoices.filter(x => !x.anulada).forEach(x => { const k = x.data.slice(0, 7); m[k] = (m[k] || 0) + (x.recorrente ? 0.5 : 1); });
    return m;
  }
  const invClienteNome = p => p.cliente_novo ? p.cliente_novo.nome : ((inv.clientes.find(c => c.id === p.cliente_id) || {}).nome || "—");
  function renderInv() {
    const ro = somenteLeitura();
    $("inv-adm").hidden = !ro;
    const box = $("inv-body");
    if (!inv.ativo) {
      const wa = "https://wa.me/13259565160?text=" + encodeURIComponent(T("inv_cv_wa"));
      const podeTeste = !inv.testeUsado;
      box.innerHTML = `<div class="pcard inv-convite"><span class="nt-tag">${T("inv_cv_tag")}</span><h2>${T("inv_cv_t")}</h2><p>${T("inv_cv_d")}</p>
        <ul><li>${T("inv_cv_1")}</li><li>${T("inv_cv_2")}</li><li>${T("inv_cv_3")}</li><li>${T("inv_cv_4")}</li></ul>`
        + (invConfirma ? `<div class="inv-teste-box"><b>${T("inv_teste_t")}</b><p>${T("inv_teste_d")}</p>${invErro ? `<p class="inv-err" role="alert">${invErro}</p>` : ""}
            <div class="imp-q-acts"><button type="button" class="btn btn-gold sm" id="inv-teste-ok"${ro ? " disabled" : ""}>${T("inv_teste_ok")}</button><button type="button" class="btn btn-line sm" id="inv-teste-nao">${T("inv_teste_nao")}</button></div></div>`
          : `<div class="imp-q-acts">${podeTeste ? `<button type="button" class="btn btn-gold sm" id="inv-teste"${ro ? " disabled" : ""}>${T("inv_teste_btn")}</button>` : ""}
            <a class="btn ${podeTeste ? "btn-line" : "btn-gold"} sm" href="${wa}" target="_blank" rel="noopener">${T("inv_cv_whats")}</a></div>`) + `</div>`;
      return;
    }
    const validas = inv.invoices.filter(x => !x.anulada && +x.saldo > 0);
    const receber = validas.reduce((t, x) => t + +x.saldo, 0);
    const vencidas = validas.filter(x => invDiasAtraso(x) > 0), vencido = vencidas.reduce((t, x) => t + +x.saldo, 0);
    const mesAtual = hojeISO().slice(0, 7), noMes = invPorMes()[mesAtual] || 0;
    const ag = [0, 0, 0, 0, 0];
    validas.forEach(x => { const d = invDiasAtraso(x); ag[d <= 0 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : d <= 90 ? 3 : 4] += +x.saldo; });
    let h = `<div class="inv-wrap"><div class="inv-kpis">
        <div class="inv-kpi"><small>${T("inv_receber")}</small><b>${money2(receber)}</b><span>${validas.length === 1 ? T("inv_n1") : T("inv_n").replace("{n}", validas.length)}</span></div>
        <div class="inv-kpi${vencido ? " alerta" : ""}"><small>${T("inv_vencido")}</small><b>${money2(vencido)}</b><span>${vencidas.length === 1 ? T("inv_n1") : T("inv_n").replace("{n}", vencidas.length)}</span></div>
        <div class="inv-kpi"><small>${T("inv_mes")}</small><b>${nFmt(noMes)}</b><span>${mTitle(mesAtual)}</span></div></div>
      <div class="inv-aging">${["inv_a0", "inv_a1", "inv_a2", "inv_a3", "inv_a4"].map((k, i) => `<div class="a${i}"><small>${T(k)}</small><b>${money2(ag[i])}</b></div>`).join("")}</div>
      <div class="inv-acoes" style="margin-top:16px"><button type="button" class="btn btn-gold sm" id="inv-novo"${ro ? " disabled" : ""}>${T("inv_pedir")}</button><span class="inv-hint">${T("inv_prazo_info")}</span></div>`;
    if (inv.testeAte && !inv.faixa) h += `<div class="inv-teste-ban">${T(inv.testeAte >= hojeISO() ? "inv_teste_ate" : "inv_teste_fim").replace("{d}", dataLonga(inv.testeAte))}${!inv.clientes.length ? " " + T("inv_teste_lista") : ""}</div>`;
    if (invMsg) h += `<p class="inv-ok" role="status">${invMsg}</p>`;
    if (invForm) h += invFormHtml();
    // Pedidos em andamento
    const ped = inv.pedidos.filter(p => ["novo", "em_andamento"].includes(p.status));
    if (ped.length) h += `<div class="pcard inv-card"><h2>${T("inv_pedidos")}</h2><table class="inv-tab ped"><thead><tr><th>${T("inv_c_cli")}</th><th>${T("inv_c_data")}</th><th class="n">${T("inv_c_total")}</th><th>${T("inv_c_st")}</th><th></th></tr></thead><tbody>`
      + ped.map(p => `<tr><td><span class="cli">${escH(invClienteNome(p))}</span></td><td>${dataLonga(p.criado_em.slice(0, 10))}</td><td class="n">${money2(p.total)}</td>
        <td><span class="inv-st ${p.status}">${T("inv_ped_st_" + p.status)}</span>${p.prazo ? `<span class="sub">${T("inv_ped_prazo").replace("{d}", dataLonga(p.prazo))}</span>` : ""}</td>
        <td class="n">${p.status === "novo" ? `<button type="button" class="inv-pdf" data-inv-cancel="${p.id}"${ro ? " disabled" : ""}>${T("inv_cancelar")}</button>` : ""}</td></tr>`).join("") + `</tbody></table></div>`;
    // Gráfico mensal com a faixa
    h += `<div class="pcard inv-card tx-card"><h2>${T("inv_graf")}</h2><div class="tx-plan" id="inv-plan" hidden><span class="tx-plan-l">${T("inv_faixa")}</span><b id="inv-plan-name"></b><span class="tx-plan-r" id="inv-plan-range"></span></div>
      <div class="tx-chart" id="inv-chart"></div><p class="inv-hint" id="inv-media"></p><p class="inv-hint">${T("inv_rec_nota")}</p></div>`;
    // Lista de invoices
    const filtros = { abertas: x => ["aberta", "parcial", "vencida"].includes(invStatus(x)), vencidas: x => invStatus(x) === "vencida", pagas: x => invStatus(x) === "paga", todas: () => true };
    const lista = inv.invoices.filter(filtros[invFiltro]);
    h += `<div class="pcard inv-card"><h2>${T("inv_lista")}</h2><div class="inv-tabs">${Object.keys(filtros).map(f => `<button type="button" data-inv-f="${f}" class="${f === invFiltro ? "on" : ""}">${T("inv_f_" + f)}</button>`).join("")}</div>`
      + (lista.length ? `<table class="inv-tab"><thead><tr><th>${T("inv_c_num")}</th><th>${T("inv_c_cli")}</th><th class="hm">${T("inv_c_data")}</th><th>${T("inv_c_venc")}</th><th class="n">${T("inv_c_total")}</th><th class="n">${T("inv_c_saldo")}</th><th>${T("inv_c_st")}</th><th></th></tr></thead><tbody>`
        + lista.map(x => { const st = invStatus(x), d = invDiasAtraso(x);
          return `<tr><td class="c-num">${escH(x.numero ? "#" + x.numero : "—")}</td><td class="c-cli"><span class="cli">${escH(x.cliente_nome)}</span>${x.recorrente ? `<span class="sub">${T("inv_rec")}</span>` : ""}</td>
          <td class="hm">${dataLonga(x.data)}</td><td class="c-venc">${x.vencimento ? dataLonga(x.vencimento) : "—"}${st === "vencida" ? `<span class="sub" style="color:#B3261E">${T(d === 1 ? "inv_venc_ha1" : "inv_venc_ha").replace("{n}", d)}</span>` : st === "paga" && x.paga_em ? `<span class="sub">${T("inv_paga_em").replace("{d}", dataLonga(x.paga_em))}</span>` : ""}</td>
          <td class="n hm">${money2(x.total)}</td><td class="n c-saldo"><span class="dk">${money2(x.saldo)}</span><span class="mb">${money2(st === "paga" ? x.total : x.saldo)}</span></td><td class="c-st"><span class="inv-st ${st}">${T("inv_st_" + st)}</span></td>
          <td class="n c-pdf">${x.pdf_path ? `<button type="button" class="inv-pdf" data-inv-pdf="${escH(x.pdf_path)}">${T("inv_pdf")}</button>` : ""}${!ro && inv.ativo && !x.anulada ? `<button type="button" class="inv-pdf inv-rep" data-inv-rep="${escH(String(x.id))}" title="${escH(T("inv_q_rep_d"))}">↻ ${T("inv_q_rep")}</button>` : ""}</td></tr>`; }).join("") + `</tbody></table>`
        : `<p class="inv-vazio">${T("inv_vazio")}</p>`) + `</div>`;
    h += `</div>`;
    box.innerHTML = h;
    invGrafico();
  }
  function invGrafico() {
    const box = $("inv-chart"); if (!box) return;
    const por = invPorMes(), ks = []; for (let k = lastClosed(), i = 0; i < TX_MONTHS; i++, k = prevKey(k)) ks.unshift(k);
    const f = inv.faixas.find(x => x.nome === inv.faixa), pl = f ? { nome: f.nome, min: +f.minimo, max: f.maximo == null ? null : +f.maximo } : null;
    $("inv-plan").hidden = !pl;
    if (pl) {
      $("inv-plan-name").innerHTML = escH(pl.nome) + (inv.incluso ? `<span class="inv-incl">${T("inv_incluso")}</span>` : "");
      $("inv-plan-range").textContent = (pl.min > 0 ? T("inv_faixa_r") : T("inv_faixa_u")).replace("{a}", nFmt(pl.min)).replace("{b}", nFmt(pl.max));
    }
    const lado = q => !pl ? 0 : q > (pl.max == null ? Infinity : pl.max) ? 1 : q < pl.min ? -1 : 0;
    const ult3 = ks.slice(-3).map(k => por[k] || 0), media = Math.round(ult3.reduce((a, b) => a + b, 0) / 3 * 10) / 10;
    $("inv-media").textContent = T("inv_media").replace("{n}", nFmt(media)) + (pl ? " · " + T(lado(media) > 0 ? "inv_media_up" : lado(media) < 0 ? "inv_media_down" : "inv_media_ok") : "");
    const W = Math.max(280, Math.round(box.clientWidth || 520)), H = W < 420 ? 210 : 240, L = 6, R = pl ? 62 : 6, Tp = 24, B = 28;
    const vals = ks.map(k => por[k] || 0), ref = pl ? [pl.min, pl.max || 0] : [];
    const top = Math.max(10, ...vals, ...ref) * 1.15, yy = v => Tp + (1 - v / top) * (H - Tp - B);
    const cw = (W - L - R) / ks.length, bw = Math.min(46, cw * 0.58);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escH(T("inv_graf"))}"><line class="base" x1="${L}" x2="${W - R}" y1="${yy(0)}" y2="${yy(0)}"/>`, labels = "";
    ks.forEach((k, i) => {
      const [y, m] = k.split("-").map(Number), cx = L + cw * i + cw / 2, q = por[k] || 0;
      s += `<text class="ax" x="${cx}" y="${H - 8}" text-anchor="middle">${mName(y, m, "short").slice(0, 3)}${m === 1 || i === 0 ? " " + String(y).slice(2) : ""}</text>`;
      const y0 = yy(0), hh = Math.max(2, y0 - yy(q)), r = Math.min(5, hh / 2, bw / 2), x = cx - bw / 2, cls = lado(q) ? "out" : "in";
      s += `<g><title>${mTitle(k)}: ${nFmt(q)}</title><path class="tb ${cls}" d="M${x},${y0} V${y0 - hh + r} Q${x},${y0 - hh} ${x + r},${y0 - hh} H${x + bw - r} Q${x + bw},${y0 - hh} ${x + bw},${y0 - hh + r} V${y0} Z"/></g>`;
      labels += `<text class="tv ${cls}" x="${cx}" y="${y0 - hh - 7}" text-anchor="middle">${nFmt(q)}</text>`;
    });
    if (pl) {
      const lim = (v, key) => `<line class="tx-lim" x1="${L}" x2="${W - R + 4}" y1="${yy(v)}" y2="${yy(v)}"/><text class="tx-lim-t" x="${W - R + 8}" y="${yy(v) + 4}">${T(key).replace("{n}", nFmt(v))}</text>`;
      if (pl.max != null) s += lim(pl.max, "tx_max");
      if (pl.min > 0) s += lim(pl.min, "tx_min");
    }
    box.innerHTML = s + labels + "</svg>";
  }
  let invItens = [{ descricao: "", qtd: 1, valor: "" }];
  // pedido rápido: para quem + o que foi feito + valor (+ anexo, repetir todo mês); o resto em "Mais detalhes"
  let invQ = { repetirDe: null, arq: null, detalhes: false };
  function invFormHtml(erro) {
    const ops = inv.clientes.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map(c => `<option value="${c.id}">${escH(c.nome)}</option>`).join("");
    const tot = invItens.reduce((t, x) => t + (+x.qtd || 0) * (+x.valor || 0), 0);
    const wa = "https://wa.me/13259565160?text=" + encodeURIComponent(T("inv_q_wa_msg"));
    return `<div class="pcard inv-card" id="inv-form-card"><h2>${T(invQ.repetirDe ? "inv_q_t_rep" : "inv_form_t").replace("{n}", escH(invQ.repetirDe || ""))}</h2><div class="inv-form">
      <div><label for="inv-cli">${T("inv_q_quem")}</label><select id="inv-cli"><option value="">${T("inv_form_esc")}</option>${ops}<option value="novo">${T("inv_form_novo")}</option></select></div>
      <div class="inv-novo" id="inv-novo-box" hidden><div class="inv-g2"><div><label for="inv-n-nome">${T("inv_form_nome")}</label><input id="inv-n-nome" maxlength="120"></div>
        <div><label for="inv-n-email">${T("inv_form_email")}</label><input id="inv-n-email" type="email" maxlength="200"></div></div></div>
      <div class="inv-g2 inv-q">
        <div><label for="inv-q-txt">${T("inv_q_oque")}</label><textarea id="inv-q-txt" maxlength="300" placeholder="${escH(T("inv_q_oque_ph"))}"></textarea></div>
        <div><label for="inv-q-val">${T("inv_q_valor")}</label><input id="inv-q-val" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0,00"></div></div>
      <div class="inv-q-linha">
        <label class="inv-q-anexo"><input type="file" id="inv-q-arq" accept="image/*,application/pdf" hidden><span class="btn btn-line sm">📎 ${T("inv_q_anexo")}</span><span class="inv-q-arqn" id="inv-q-arqn">${invQ.arq ? escH(invQ.arq.name) : T("inv_q_anexo_d")}</span></label>
        <label class="inv-q-rec"><input type="checkbox" id="inv-q-rec"> <span>${T("inv_q_rec")}</span></label>
      </div>
      <details class="inv-det" id="inv-det"${invQ.detalhes ? " open" : ""}><summary>${T("inv_q_mais")}</summary><div class="inv-form">
        <div><label>${T("inv_form_itens")}</label><p class="inv-hint" style="margin:0 0 6px">${T("inv_q_itens_d")}</p><div class="inv-itens" id="inv-itens">${invItens.map((x, i) => `<div class="inv-item">
          <div>${i === 0 ? `<label>${T("inv_form_desc")}</label>` : ""}<input data-inv-it="${i}" data-k="descricao" value="${escH(x.descricao)}" maxlength="300"></div>
          <div>${i === 0 ? `<label>${T("inv_form_qtd")}</label>` : ""}<input data-inv-it="${i}" data-k="qtd" type="number" min="0" step="any" value="${escH(x.qtd)}"></div>
          <div>${i === 0 ? `<label>${T("inv_form_valor")}</label>` : ""}<input data-inv-it="${i}" data-k="valor" type="number" min="0" step="0.01" value="${escH(x.valor)}"></div>
          <button type="button" data-inv-rm="${i}" aria-label="Remover"${invItens.length === 1 ? " disabled" : ""}>×</button></div>`).join("")}</div>
          <div class="inv-acoes" style="margin:8px 0 0;justify-content:space-between"><button type="button" class="btn btn-line sm" id="inv-add">${T("inv_form_add")}</button><span class="inv-total">${T("inv_form_total")} <b id="inv-tot">${money2(tot)}</b></span></div></div>
        <div class="inv-g2"><div><label for="inv-data">${T("inv_form_data")}</label><input id="inv-data" type="date" value="${hojeISO()}"></div>
          <div><label for="inv-venc">${T("inv_form_venc")}</label><select id="inv-venc">${["padrao", "recebimento", "15", "30", "60"].map(v => `<option value="${v}"${v === "padrao" ? " selected" : ""}>${T("inv_v_" + v)}</option>`).join("")}</select></div></div>
        <div class="inv-g2"><div><label for="inv-n-tel">${T("inv_form_tel")}</label><input id="inv-n-tel" maxlength="40"></div><div><label for="inv-n-end">${T("inv_form_end")}</label><input id="inv-n-end" maxlength="300"></div></div>
        <div><label for="inv-msg">${T("inv_form_msg")}</label><textarea id="inv-msg" maxlength="1000"></textarea></div>
        <div><label for="inv-obs">${T("inv_form_obs")}</label><textarea id="inv-obs" maxlength="1000"></textarea></div>
      </div></details>
      ${erro ? `<p class="inv-err" role="alert">${erro}</p>` : ""}
      <div class="inv-acoes"><button type="button" class="btn btn-gold sm" id="inv-enviar">${T("inv_form_env")}</button><button type="button" class="btn btn-line sm" id="inv-fechar">${T("inv_form_canc")}</button><span class="inv-hint">${T("inv_prazo_info")}</span></div>
      <p class="inv-q-wa">${T("inv_q_wa")} <a href="${wa}" target="_blank" rel="noopener">${T("inv_q_wa_l")}</a></p>
      </div></div>`;
  }
  function invTotal() { const t = $("inv-tot"); if (t) t.textContent = money2(invItens.reduce((s, x) => s + (+x.qtd || 0) * (+x.valor || 0), 0)); }
  function invAvisarAurea(p, cliente) {
    const chave = (typeof WEB3FORMS_KEY !== "undefined") ? WEB3FORMS_KEY : "";
    if (!chave) return;
    const nome = perfil.nome || folder;
    fetch("https://api.web3forms.com/submit", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ access_key: chave, from_name: "Aurea portal", subject: `${nome} ✧ Nova invoice pedida`,
        message: `${nome} pediu uma invoice no portal.\n\nLogin: ${folder}\nCliente final: ${cliente}\nO que foi feito: ${(p.itens || []).map(x => x.descricao + (x.qtd !== 1 ? " × " + x.qtd : "")).join("; ")}\nTotal: ${money2(p.total)}${p.repetir_de ? "\nRepetir a invoice #" + p.repetir_de : ""}${p.recorrente ? "\nREPETIR TODO MÊS (montar recorrência no QuickBooks)" : ""}${p.anexo_path ? "\nTem anexo (foto/PDF)" : ""}\nPrazo para emitir: ${p.prazo}\n\nDetalhes: no Mac, python3 ler_invoices.py <cliente>` })
    }).catch(() => {});
  }
  function invAvisarTeste(ate) {
    const chave = (typeof WEB3FORMS_KEY !== "undefined") ? WEB3FORMS_KEY : "";
    if (!chave) return;
    const nome = perfil.nome || folder;
    fetch("https://api.web3forms.com/submit", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ access_key: chave, from_name: "Aurea portal", subject: `${nome} ✧ Ativou o teste de invoices (30 dias)`,
        message: `${nome} ativou no portal o teste grátis de 30 dias da emissão de invoices.\n\nLogin: ${folder}\nTeste até: ${ate}\n\nPróximo passo: publicar a lista de clientes do QuickBooks (_invoices/<apelido>.json com "clientes") e combinar com o cliente o que acontece depois do teste.` })
    }).catch(() => {});
  }
  $("p-inv").addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.invIt != null) { invItens[+t.dataset.invIt][t.dataset.k] = t.value; invTotal(); }
  });
  $("p-inv").addEventListener("change", e => {
    if (e.target.id === "inv-cli") $("inv-novo-box").hidden = e.target.value !== "novo";
  });
  $("p-inv").addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.invF) { invFiltro = b.dataset.invF; renderInv(); return; }
    if (b.dataset.invPdf) {
      const { data: s2 } = await sb.storage.from(BUCKET).createSignedUrl(b.dataset.invPdf, 600);
      if (s2 && s2.signedUrl) window.open(s2.signedUrl, "_blank", "noopener");
      return;
    }
    if (b.id === "inv-teste-nao") { invConfirma = false; invErro = ""; renderInv(); return; }
    if (somenteLeitura()) return;
    if (b.id === "inv-teste") { invConfirma = true; invErro = ""; renderInv(); return; }
    if (b.id === "inv-teste-ok") {
      b.disabled = true; b.textContent = T("inv_form_enviando");
      let r; try { r = await sb.rpc("inv_ativar_teste"); } catch (x) { r = { error: x }; }
      if (r.error || !r.data) { invErro = T(/ja_usado/.test(String((r.error && r.error.message) || "")) ? "inv_teste_usado" : "inv_e"); renderInv(); return; }
      inv.ativo = true; inv.testeAte = r.data; inv.testeUsado = true; invConfirma = false;
      invMsg = T("inv_teste_feito").replace("{d}", dataLonga(r.data));
      invAvisarTeste(r.data); invSync();
      await loadInvoices(); inv.testeAte = inv.testeAte || r.data;
      renderInv(); return;
    }
    if (b.id === "inv-novo") { invAbrirForm(null); return; }
    if (b.dataset.invRep) { const x = inv.invoices.find(z => String(z.id) === b.dataset.invRep); if (x) invAbrirForm(x); return; }
    if (b.id === "inv-fechar") { invForm = false; renderInv(); return; }
    if (b.id === "inv-add") { invItens.push({ descricao: "", qtd: 1, valor: "" }); invRefazerForm(); return; }
    if (b.dataset.invRm != null) { invItens.splice(+b.dataset.invRm, 1); invRefazerForm(); return; }
    if (b.dataset.invCancel) {
      b.disabled = true;
      let r; try { r = await sb.rpc("inv_cancelar", { p_id: b.dataset.invCancel }); } catch (x) { r = { error: x }; }
      if (!r.error) { const p = inv.pedidos.find(x => x.id === b.dataset.invCancel); if (p) p.status = "cancelado"; }
      renderInv(); return;
    }
    if (b.id === "inv-enviar") {
      const cli = $("inv-cli").value, erro = m => invRefazerForm(m);
      let novo = null;
      if (!cli) return erro(T("inv_e_cli"));
      if (cli === "novo") {
        novo = { nome: $("inv-n-nome").value.trim(), email: $("inv-n-email").value.trim(), telefone: $("inv-n-tel").value.trim(), endereco: $("inv-n-end").value.trim() };
        if (novo.nome.length < 2) return erro(T("inv_e_cli"));
        if (!/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(novo.email)) return erro(T("inv_e_email"));
      }
      // itens: os de "Mais detalhes", se preenchidos; senão, o pedido rápido vira 1 item (o que foi feito × valor)
      const det = invItens.map(x => ({ descricao: String(x.descricao).trim(), qtd: +x.qtd || 0, valor: x.valor === "" ? NaN : +x.valor })).filter(x => x.descricao || !isNaN(x.valor));
      let itens;
      if (det.length) {
        if (det.some(x => x.descricao.length < 2 || !(x.qtd > 0) || !(x.valor >= 0))) return erro(T("inv_e_itens"));
        itens = det;
      } else {
        const txt = $("inv-q-txt").value.trim(), vs = $("inv-q-val").value.trim(), val = vs === "" ? NaN : +vs;
        if (txt.length < 2 && !invQ.arq) return erro(T("inv_e_oque"));
        if (!(val >= 0) && !invQ.arq) return erro(T("inv_e_valor"));
        itens = [{ descricao: (txt.length >= 2 ? txt : T("inv_q_ver_anexo")).slice(0, 300), qtd: 1, valor: val >= 0 ? val : 0 }];
      }
      const extra = { data: $("inv-data").value || null, venc: $("inv-venc").value, msg: $("inv-msg").value, obs: $("inv-obs").value, rec: $("inv-q-rec").checked };
      b.disabled = true; b.textContent = T("inv_form_enviando");
      // anexo (foto do orçamento, contrato, anotação): vai para a pasta de recibos do cliente
      let anexo = null;
      if (invQ.arq) {
        const f = invQ.arq; let ext = (f.name.split(".").pop() || "").toLowerCase(); if (ext === "jpeg") ext = "jpg";
        const nome = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
        const path = `${folder}/recibos/invoices/${nome}.${ext}`;
        const tipo = f.type || (ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "jpg" ? "image/jpeg" : "image/heic");
        const up = await sb.storage.from(BUCKET).upload(path, f, { upsert: false, contentType: tipo, cacheControl: "60" });
        if (up.error) { b.disabled = false; b.textContent = T("inv_form_env"); return erro(T("inv_e_anexo")); }
        anexo = path;
      }
      let r; try { r = await sb.rpc("inv_pedir", { p_cliente_id: cli === "novo" ? null : cli, p_cliente_novo: novo, p_itens: itens, p_data_servico: extra.data, p_vencimento: extra.venc, p_mensagem: extra.msg, p_obs: extra.obs,
        p_recorrente: extra.rec, p_repetir_de: invQ.repetirDe, p_anexo: anexo }); } catch (x) { r = { error: x }; }
      if (r.error || !r.data || !r.data.length) { b.disabled = false; b.textContent = T("inv_form_env"); const m2 = String((r.error && r.error.message) || ""); return erro(T(/cliente_email/.test(m2) ? "inv_e_email" : /cliente/.test(m2) ? "inv_e_cli" : /item/.test(m2) ? "inv_e_itens" : "inv_e")); }
      const novoPed = { id: r.data[0].id, criado_em: new Date().toISOString(), cliente_id: novo ? null : cli, cliente_novo: novo, status: "novo", prazo: r.data[0].prazo,
        total: itens.reduce((t, x) => t + Math.round(x.qtd * x.valor * 100) / 100, 0), recorrente: extra.rec, repetir_de: invQ.repetirDe, anexo_path: anexo, itens };
      inv.pedidos.unshift(novoPed);
      invAvisarAurea(novoPed, invClienteNome(novoPed));
      invForm = false; invQ = { repetirDe: null, arq: null, detalhes: false };
      invMsg = T("inv_form_ok").replace("{d}", dataLonga(novoPed.prazo));
      renderInv();
    }
  });
  $("p-inv").addEventListener("change", e => {
    if (e.target.id !== "inv-q-arq") return;
    const f = e.target.files[0]; if (!f) return;
    let ext = (f.name.split(".").pop() || "").toLowerCase(); if (ext === "jpeg") ext = "jpg";
    if (!["jpg", "png", "heic", "heif", "pdf"].includes(ext)) { invQ.arq = null; $("inv-q-arqn").textContent = T("pd_e_type"); return; }
    if (f.size > REC_MAX) { invQ.arq = null; $("inv-q-arqn").textContent = T("pd_e_big"); return; }
    invQ.arq = f; $("inv-q-arqn").textContent = f.name;
  });
  // Refaz só o formulário (mantendo o que já foi digitado nos outros campos)
  function invRefazerForm(erro) {
    const guarda = ["inv-cli", "inv-n-nome", "inv-n-email", "inv-n-tel", "inv-n-end", "inv-data", "inv-venc", "inv-msg", "inv-obs", "inv-q-txt", "inv-q-val"].reduce((o, id) => { const el = $(id); if (el) o[id] = el.value; return o; }, {});
    const recOn = $("inv-q-rec") && $("inv-q-rec").checked; if ($("inv-det")) invQ.detalhes = $("inv-det").open;
    const card = $("inv-form-card"); if (!card) return;
    card.outerHTML = invFormHtml(erro);
    Object.entries(guarda).forEach(([id, v]) => { const el = $(id); if (el) el.value = v; });
    $("inv-novo-box").hidden = $("inv-cli").value !== "novo";
    if (recOn) $("inv-q-rec").checked = true;
  }
  // abre o formulário; "Repetir" já vem preenchido com o cliente, a descrição e o valor da invoice
  function invAbrirForm(rep) {
    invForm = true; invMsg = ""; invItens = [{ descricao: "", qtd: 1, valor: "" }]; invQ = { repetirDe: rep ? rep.numero || null : null, arq: null, detalhes: false };
    renderInv();
    if (rep) {
      const c = inv.clientes.find(x => x.nome === rep.cliente_nome);
      if (c) $("inv-cli").value = c.id; else { $("inv-cli").value = "novo"; $("inv-novo-box").hidden = false; $("inv-n-nome").value = rep.cliente_nome || ""; }
      $("inv-q-txt").value = T("inv_q_rep_txt").replace("{n}", rep.numero || "");
      $("inv-q-val").value = rep.total != null ? rep.total : "";
      if (rep.recorrente) $("inv-q-rec").checked = true;
    }
    const card = $("inv-form-card"); if (card) card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    setTimeout(() => { const f = rep ? $("inv-q-val") : $("inv-cli"); if (f) f.focus(); }, 300);
  }


  // ===================== Orçamentos (estimates): ferramenta que o próprio cliente preenche =====================
  // Extra pago separado com 30 dias grátis. O PDF para o cliente final sai sempre em inglês.
  let orc = { ativo: false, testeAte: null, testeUsado: false, lista: [], cat: [], mod: [], clientes: [], fixos: null };
  // v1.1: "Meus custos" (catálogo de materiais, equipe e outros custos), modelos de obra e margem mínima pelos custos fixos
  let orcAba = "orc", orcCatEd = null, orcCatErro = "", orcEscolhe = false, orcPausado = null, orcModNome = null, orcModDel = null;
  let orcModo = "editar", orcFotoUrl = {}, orcEnviandoFoto = false;   // "resumo" (cartão para mostrar/compartilhar) ou "editar"
  let orcView = null, orcEd = null, orcFiltro = "todos", orcMsg = "", orcErro = "", orcConfirma = false, orcInvEscolha = false;
  const ORC_TIPOS = ["material", "mao_de_obra", "subcontratado", "outro"];
  const orcTem = () => !!servicos.bookkeeping || orc.ativo;
  const orcValendo = () => orc.ativo && (!orc.testeAte || orc.testeAte >= hojeISO());
  const orcPode = () => orcValendo() && !somenteLeitura();
  async function loadOrc() {
    orc = { ativo: false, testeAte: null, testeUsado: false, lista: [], cat: [], mod: [], clientes: [], fixos: null };
    orcAba = "orc"; orcCatEd = null; orcEscolhe = false; orcPausado = null;
    try {
      const sv = await sb.from("cliente_servicos").select("orcamentos,orcamentos_teste_ate,orcamentos_teste_em").eq("cliente_email", folder).maybeSingle();
      if (!sv.error && sv.data) { orc.ativo = !!sv.data.orcamentos; orc.testeAte = sv.data.orcamentos_teste_ate; orc.testeUsado = !!sv.data.orcamentos_teste_em; }
      if (orc.ativo) {
        const [l, f, m, c, fx] = await Promise.all([
          sb.from("orc_orcamentos").select("*").eq("cliente_email", folder).order("criado_em", { ascending: false }),
          sb.from("orc_catalogo").select("*").eq("cliente_email", folder).order("nome"),
          sb.from("orc_modelos").select("*").eq("cliente_email", folder).order("nome"),
          sb.from("inv_clientes").select("id,nome,email").eq("cliente_email", folder).eq("ativo", true).order("nome"),
          sb.from("cliente_servicos").select("orc_fixos_pct,orc_fixos_ref").eq("cliente_email", folder).maybeSingle()
        ]);
        if (!l.error) orc.lista = l.data || [];
        if (!f.error) orc.cat = f.data || [];
        if (!m.error) orc.mod = m.data || [];
        if (!c.error) orc.clientes = c.data || [];
        if (!fx.error && fx.data && fx.data.orc_fixos_pct != null) orc.fixos = { pct: +fx.data.orc_fixos_pct, ref: fx.data.orc_fixos_ref || "" };
      }
    } catch (e) { /* tabelas ainda não criadas */ }
    $("nav-orc").hidden = !orcTem();
  }
  // contas: o custo é do cliente; o preço ao cliente final = custo × (1 + margem). A margem do item vale no lugar da geral.
  const r2 = v => Math.round((+v || 0) * 100) / 100, r4 = v => Math.round((+v || 0) * 10000) / 10000;
  const orcVazio = v => v === "" || v == null || isNaN(+v);
  const ORC_GRUPOS = ["material", "mao_de_obra", "outro"], orcGrupo = t => t === "material" || t === "mao_de_obra" ? t : "outro";
  const orcMargemDe = (it, o) => !orcVazio(it.margem) ? +it.margem : !orcVazio((o.margens_grupo || {})[orcGrupo(it.tipo)]) ? +o.margens_grupo[orcGrupo(it.tipo)] : +o.margem_pct || 0;
  const orcSinal = v => (v < -0.004 ? "− " : "") + money2(v);
  function orcContas(o) {
    const grupos = {};
    const linhas = (o.itens || []).map(it => {
      const m = orcMargemDe(it, o);
      const preco = r2((+it.custo || 0) * (1 + m / 100)), qtd = +it.qtd || 0, valor = r2(qtd * preco), custoT = r2(qtd * (+it.custo || 0)), g = orcGrupo(it.tipo);
      grupos[g] = grupos[g] || { custo: 0, valor: 0 }; grupos[g].custo = r2(grupos[g].custo + custoT); grupos[g].valor = r2(grupos[g].valor + valor);
      return { ...it, m, preco, valor, custoT };
    });
    const subtotal = r2(linhas.reduce((t, x) => t + x.valor, 0)), custo = r2(linhas.reduce((t, x) => t + x.custoT, 0));
    const desconto = Math.min(r2(o.desconto), subtotal), base = r2(subtotal - desconto);
    const imposto = r2(base * (+o.imposto_pct || 0) / 100), total = r2(base + imposto);
    const lucro = r2(base - custo), margem = base > 0 ? lucro / base * 100 : 0, deposito = r2(total * (+o.deposito_pct || 0) / 100);
    const fx = orcFixos(), fixos = fx ? r2(base * fx.pct / 100) : null, lucroReal = fx ? r2(lucro - fixos) : null;
    return { linhas, grupos, subtotal, custo, desconto, base, imposto, total, lucro, margem, deposito, fx, fixos, lucroReal };
  }
  // Custos fixos da empresa em % da receita: o valor que a Aurea gravou; senão, o P&L dos últimos 12 meses (só se tiver COGS separado)
  function orcFixos() {
    if (orc.fixos && orc.fixos.pct != null) return orc.fixos;
    const ks = Object.keys(data).filter(k => data[k].num && +data[k].num.receita > 0).sort().slice(-12);
    let rc = 0, dp = 0, cg = 0, comC = 0;
    ks.forEach(k => { const n = data[k].num; rc += +n.receita; dp += +(n.despesas || 0); if (n.cogs != null) { cg += +n.cogs; comC++; } });
    if (ks.length < 3 || comC < 3 || cg <= 0 || rc <= 0) return null;
    return { pct: Math.round(Math.max(0, Math.min(90, (dp - cg) / rc * 100)) * 10) / 10, ref: T("orc_fx_auto").replace("{n}", ks.length), auto: true };
  }
  const orcMargemMin = f => Math.ceil(f.pct / (100 - f.pct) * 1000) / 10;   // markup que empata: F / (1 − F)
  // ---- catálogo ("Meus custos") ----
  const orcUn = v => String(v || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "");
  const orcCatReal = c => c.tipo === "material" ? r4(+c.custo * (1 + (+c.perda_pct || 0) / 100)) : c.tipo === "equipe" ? r4(+c.custo * (1 + (+c.extra_pct || 0) / 100)) : r4(c.custo);
  function orcHorasSug(cat, o) {   // horas pela produtividade: tamanho da obra ÷ o que a pessoa faz por dia × horas do dia
    if (!cat || cat.tipo !== "equipe" || !(+cat.prod_dia > 0) || !(+o.area > 0) || !cat.prod_unid || orcUn(cat.prod_unid) !== orcUn(o.area_unid)) return null;
    return Math.max(0.5, Math.round(+o.area / +cat.prod_dia * (+cat.horas_dia || 8) * 2) / 2);
  }
  function orcItemDoCat(cat, o) {
    const it = { cat_id: cat.id, descricao: cat.nome, detalhe: "", margem: "", por_area: false, custo: orcCatReal(cat) };
    if (cat.tipo === "equipe") { const h = orcHorasSug(cat, o); Object.assign(it, { tipo: "mao_de_obra", unidade: "hr", qtd: h || 1, por_area: h != null }); }
    else if (cat.tipo === "material") { const a = +o.area > 0 && orcUn(cat.unidade) === orcUn(o.area_unid); Object.assign(it, { tipo: "material", unidade: cat.unidade || "", qtd: a ? +o.area : 1, por_area: a }); }
    else Object.assign(it, { tipo: /subcontract/i.test(cat.categoria || "") ? "subcontratado" : "outro", unidade: cat.unidade || "", qtd: 1 });
    return it;
  }
  const orcItemLivre = () => ({ descricao: "", tipo: "material", qtd: 1, unidade: "", custo: "", margem: "", por_area: false });
  function orcAreaAplicar(o) {   // itens com 📐 acompanham o tamanho da obra
    (o.itens || []).forEach(it => {
      if (!it.por_area) return;
      const cat = it.cat_id && orc.cat.find(c => c.id === it.cat_id);
      if (it.tipo === "mao_de_obra") { const h = orcHorasSug(cat, o); if (h != null) it.qtd = h; }
      else if (+o.area > 0) it.qtd = +o.area;
    });
  }
  function orcItHint(it, i, o) {
    const cat = it.cat_id && orc.cat.find(c => c.id === it.cat_id); if (!cat) return "";
    const un = escH(cat.tipo === "equipe" ? "h" : (cat.unidade || "un"));
    let t = `${T("orc_h_cat")}: ${money2(cat.custo)}/${un}`;
    if (cat.tipo === "material" && +cat.perda_pct) t += ` + ${nFmt(+cat.perda_pct)}% ${T("orc_h_perda")}`;
    if (cat.tipo === "equipe" && +cat.extra_pct) t += ` + ${nFmt(+cat.extra_pct)}% ${T("orc_h_extra")}`;
    if (orcCatReal(cat) !== r4(cat.custo)) t += ` = ${money2(orcCatReal(cat))}/${un}`;
    if (Math.abs(r4(it.custo) - orcCatReal(cat)) > 0.00005) t += ` · <em>${T("orc_h_mudou")}</em>`;
    const h = orcHorasSug(cat, o);
    if (h != null && Math.abs(h - +it.qtd) > 0.01) t += ` · ${T("orc_h_sug").replace("{h}", nFmt(h))} <button type="button" class="orc-usar" data-orc-usar="${i}">${T("orc_usar")}</button>`;
    return t;
  }
  const orcExpirado = o => o.status === "enviado" && o.enviado_em && new Date(o.enviado_em + "T12:00:00").getTime() + o.validade_dias * 864e5 < new Date(hojeISO() + "T12:00:00").getTime();
  const orcSt = o => orcExpirado(o) ? "expirado" : o.status;
  const orcPct = v => (Math.round(v * 10) / 10).toLocaleString(numLoc(), { maximumFractionDigits: 1 }) + "%";
  function orcNovo() {
    return { id: null, numero: null, cliente_id: null, final_nome: "", final_email: "", final_endereco: "", obra: "", status: "rascunho",
      itens: orc.cat.length ? [] : [orcItemLivre()], area: null, area_unid: "", margens_grupo: {},
      margem_pct: 20, desconto: 0, imposto_pct: 0, deposito_pct: 0, validade_dias: 30, prazo_obra: "", observacoes: "", inv_pedido_id: null, fotos: [], foto_no_pdf: false };
  }
  function renderOrc() {
    const ro = somenteLeitura(); $("orc-adm").hidden = !ro;
    const box = $("orc-body");
    if (!orc.ativo) {
      const wa = "https://wa.me/13259565160?text=" + encodeURIComponent(T("orc_cv_wa")), podeTeste = !orc.testeUsado;
      box.innerHTML = `<div class="pcard inv-convite"><span class="nt-tag">${T("orc_cv_tag")}</span><h2>${T("orc_cv_t")}</h2><p>${T("orc_cv_d")}</p>
        <ul><li>${T("orc_cv_1")}</li><li>${T("orc_cv_2")}</li><li>${T("orc_cv_3")}</li><li>${T("orc_cv_4")}</li></ul>`
        + (orcConfirma ? `<div class="inv-teste-box"><b>${T("orc_teste_t")}</b><p>${T("orc_teste_d")}</p>${orcErro ? `<p class="inv-err" role="alert">${orcErro}</p>` : ""}
            <div class="imp-q-acts"><button type="button" class="btn btn-gold sm" id="orc-teste-ok"${ro ? " disabled" : ""}>${T("inv_teste_ok")}</button><button type="button" class="btn btn-line sm" id="orc-teste-nao">${T("inv_teste_nao")}</button></div></div>`
          : `<div class="imp-q-acts">${podeTeste ? `<button type="button" class="btn btn-gold sm" id="orc-teste"${ro ? " disabled" : ""}>${T("inv_teste_btn")}</button>` : ""}
            <a class="btn ${podeTeste ? "btn-line" : "btn-gold"} sm" href="${wa}" target="_blank" rel="noopener">${T("inv_cv_whats")}</a></div>`) + `</div>`;
      return;
    }
    let ban = "";
    if (orc.testeAte) ban = `<div class="inv-teste-ban">${T(orcValendo() ? "orc_teste_ate" : "orc_teste_fim").replace("{d}", dataLonga(orc.testeAte))}</div>`;
    const abas = orcEd ? "" : `<div class="inv-tabs orc-abas"><button type="button" data-orc-aba="orc" class="${orcAba === "orc" ? "on" : ""}">${T("orc_aba_orc")}</button>`
      + `<button type="button" data-orc-aba="custos" class="${orcAba === "custos" ? "on" : ""}">${T("orc_aba_custos")} <span>${orc.cat.length}</span></button></div>`;
    box.innerHTML = ban + (orcMsg ? `<p class="inv-ok" role="status">${orcMsg}</p>` : "") + abas
      + (orcEd ? (orcModo === "resumo" && orcEd.id ? orcResumoHtml() : orcEditorHtml()) : orcAba === "custos" ? orcCustosHtml() : orcEscolhe ? orcEscolheHtml() : orcListaHtml());
    if (!orcEd && orcAba === "orc" && !orcEscolhe) orcGrafico(); else if (orcEd) orcFotosCarregar();
  }
  function orcListaHtml() {
    const pode = orcPode(), mes = hojeISO().slice(0, 7);
    const env = orc.lista.filter(o => o.enviado_em), envMes = env.filter(o => o.enviado_em.slice(0, 7) === mes);
    const decididos = orc.lista.filter(o => ["aprovado", "recusado"].includes(o.status) || orcExpirado(o)), aprov = orc.lista.filter(o => o.status === "aprovado");
    const taxa = decididos.length ? aprov.length / decididos.length * 100 : null;
    const margens = env.map(o => orcContas(o)).filter(c => c.base > 0).map(c => c.margem);
    const margemMed = margens.length ? margens.reduce((a, b) => a + b, 0) / margens.length : null;
    const filtros = { todos: () => true, rascunho: o => o.status === "rascunho", enviado: o => orcSt(o) === "enviado", aprovado: o => o.status === "aprovado", recusado: o => ["recusado", "expirado"].includes(orcSt(o)) };
    const lista = orc.lista.filter(filtros[orcFiltro]);
    return `<div class="inv-wrap"><div class="inv-kpis">
        <div class="inv-kpi"><small>${T("orc_k_mes")}</small><b>${money2(envMes.reduce((t, o) => t + +o.total, 0))}</b><span>${envMes.length === 1 ? T("orc_n1") : T("orc_n").replace("{n}", envMes.length)} · ${mTitle(mes)}</span></div>
        <div class="inv-kpi"><small>${T("orc_k_taxa")}</small><b>${taxa == null ? "—" : orcPct(taxa)}</b><span>${T("orc_k_taxa_d").replace("{a}", aprov.length).replace("{n}", decididos.length)}</span></div>
        <div class="inv-kpi"><small>${T("orc_k_margem")}</small><b>${margemMed == null ? "—" : orcPct(margemMed)}</b><span>${T("orc_k_margem_d")}</span></div></div>
      <div class="inv-acoes" style="margin-top:4px"><button type="button" class="btn btn-gold sm" id="orc-novo"${pode ? "" : " disabled"}>${T("orc_novo")}</button><span class="inv-hint">${T("orc_novo_d")}</span></div>
      <div class="pcard inv-card tx-card"><h2>${T("orc_graf")}</h2><div class="tx-chart" id="orc-chart"></div>
        <p class="inv-hint"><i class="lg orc-env"></i> ${T("orc_g_env")} &nbsp; <i class="lg orc-apr"></i> ${T("orc_g_apr")}</p></div>
      <div class="pcard inv-card"><h2>${T("orc_lista")}</h2><div class="inv-tabs">${Object.keys(filtros).map(f => `<button type="button" data-orc-f="${f}" class="${f === orcFiltro ? "on" : ""}">${T("orc_f_" + f)}</button>`).join("")}</div>`
      + (lista.length ? `<table class="inv-tab orc-tab"><thead><tr><th>${T("inv_c_num")}</th><th>${T("orc_c_obra")}</th><th class="hm">${T("inv_c_data")}</th><th class="n">${T("inv_c_total")}</th><th class="n hm">${T("orc_c_margem")}</th><th>${T("inv_c_st")}</th><th></th></tr></thead><tbody>`
        + lista.map(o => { const c = orcContas(o), st = orcSt(o);
          return `<tr><td class="c-num">#${o.numero}</td><td class="c-cli"><span class="cli">${escH(o.obra)}</span><span class="sub">${escH(o.final_nome)}</span></td>
            <td class="hm">${dataLonga((o.enviado_em || o.criado_em).slice(0, 10))}</td><td class="n">${money2(o.total)}</td><td class="n hm">${c.base > 0 ? orcPct(c.margem) : "—"}</td>
            <td class="c-st"><span class="inv-st orc-${st}">${T("orc_st_" + st)}</span></td><td class="n"><button type="button" class="inv-pdf" data-orc-abrir="${o.id}">${T("orc_abrir")}</button></td></tr>`; }).join("") + `</tbody></table>`
        : `<p class="inv-vazio">${T(orc.lista.length ? "orc_vazio_f" : "orc_vazio")}</p>`) + `</div></div>`;
  }
  function orcGrafico() {
    const box = $("orc-chart"); if (!box) return;
    const ks = []; for (let k = hojeISO().slice(0, 7), i = 0; i < 6; i++, k = prevKey(k)) ks.unshift(k);
    const env = {}, apr = {};
    orc.lista.forEach(o => { if (o.enviado_em) { const k = o.enviado_em.slice(0, 7); env[k] = (env[k] || 0) + 1; if (o.status === "aprovado") apr[k] = (apr[k] || 0) + 1; } });
    const W = Math.max(280, Math.round(box.clientWidth || 520)), H = W < 420 ? 190 : 220, L = 6, R = 6, Tp = 22, B = 28;
    const top = Math.max(4, ...ks.map(k => env[k] || 0)) * 1.2, yy = v => Tp + (1 - v / top) * (H - Tp - B);
    const cw = (W - L - R) / ks.length, bw = Math.min(26, cw * 0.3);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escH(T("orc_graf"))}"><line class="base" x1="${L}" x2="${W - R}" y1="${yy(0)}" y2="${yy(0)}"/>`;
    const barra = (x, v, cls) => { const y0 = yy(0), hh = Math.max(2, y0 - yy(v)), r = Math.min(4, hh / 2, bw / 2);
      return `<path class="${cls}" d="M${x},${y0} V${y0 - hh + r} Q${x},${y0 - hh} ${x + r},${y0 - hh} H${x + bw - r} Q${x + bw},${y0 - hh} ${x + bw},${y0 - hh + r} V${y0} Z"/>`
        + (v ? `<text class="tv" x="${x + bw / 2}" y="${y0 - hh - 6}" text-anchor="middle">${v}</text>` : ""); };
    ks.forEach((k, i) => {
      const [y, m] = k.split("-").map(Number), cx = L + cw * i + cw / 2;
      s += `<g><title>${mTitle(k)}: ${env[k] || 0} ${T("orc_g_env").toLowerCase()}, ${apr[k] || 0} ${T("orc_g_apr").toLowerCase()}</title>` + barra(cx - bw - 2, env[k] || 0, "orc-b env") + barra(cx + 2, apr[k] || 0, "orc-b apr") + `</g>`;
      s += `<text class="ax" x="${cx}" y="${H - 8}" text-anchor="middle">${mName(y, m, "short").slice(0, 3)}</text>`;
    });
    box.innerHTML = s + "</svg>";
  }
  function orcEditorHtml() {
    const o = orcEd, c = orcContas(o), pode = orcPode(), dis = pode ? "" : " disabled", st = o.id ? orcSt(o) : "rascunho";
    const nomes = [...new Set(orc.clientes.map(x => x.nome))];
    const cliOps = orc.clientes.map(x => `<option value="${x.id}"${o.cliente_id === x.id ? " selected" : ""}>${escH(x.nome)}</option>`).join("");
    const outro = !o.cliente_id;
    const freqOps = orc.cat.map(f => `<option value="${escH(f.nome)}"></option>`).join("");
    const mgPh = it => { const g = (o.margens_grupo || {})[orcGrupo(it.tipo)]; return String(orcVazio(g) ? o.margem_pct : g); };
    const linhas = c.linhas.map((it, i) => `<div class="orc-it">
        <div class="orc-desc"><label>${T("inv_form_desc")}</label><input data-orc-it="${i}" data-k="descricao" list="orc-freq-l" value="${escH(it.descricao)}" maxlength="300"${dis}></div>
        <div><label>${T("orc_tipo")}</label><select data-orc-it="${i}" data-k="tipo"${dis}>${ORC_TIPOS.map(t => `<option value="${t}"${it.tipo === t ? " selected" : ""}>${T("orc_t_" + t)}</option>`).join("")}</select></div>
        <div><label>${T("inv_form_qtd")}</label><input data-orc-it="${i}" data-k="qtd" type="number" min="0" step="any" value="${escH(it.qtd)}"${dis}></div>
        <div><label>${T("orc_unid")}</label><input data-orc-it="${i}" data-k="unidade" maxlength="20" placeholder="${escH(T("orc_unid_ph"))}" value="${escH(it.unidade || "")}"${dis}></div>
        <div><label>${T("orc_custo")}</label><input data-orc-it="${i}" data-k="custo" type="number" min="0" step="0.01" value="${escH(it.custo)}"${dis}></div>
        <div><label>${T("orc_margem_it")}</label><input data-orc-it="${i}" data-k="margem" type="number" step="0.1" placeholder="${escH(mgPh(it))}" value="${escH(it.margem == null ? "" : it.margem)}"${dis}></div>
        <div class="orc-vl"><label>${T("orc_preco_cli")}</label><b data-orc-vl="${i}">${money2(it.valor)}</b></div>
        <div class="orc-btns">${pode ? `<button type="button" data-orc-area="${i}" class="${it.por_area ? "on" : ""}" title="${escH(T("orc_por_area"))}" aria-pressed="${it.por_area ? "true" : "false"}">📐</button>`
          + (it.cat_id ? "" : `<button type="button" data-orc-fav="${i}" title="${escH(T("orc_fav"))}">☆</button>`) + `<button type="button" data-orc-rm="${i}" aria-label="Remover">×</button>` : ""}</div>
        <div class="orc-det"><input class="orc-det-in" data-orc-it="${i}" data-k="detalhe" value="${escH(it.detalhe || "")}" maxlength="120" placeholder="${escH(T("orc_det_ph"))}"${dis}>
          <span class="orc-hint" data-orc-hint="${i}">${orcItHint(it, i, o)}</span></div></div>`).join("");
    const pick = ["material", "equipe", "outro"].map(tp => { const l = orc.cat.filter(x => x.tipo === tp); return l.length ? `<optgroup label="${escH(T("orc_cat_" + tp))}">`
      + l.map(x => `<option value="${x.id}">${escH(x.nome)} · ${money2(orcCatReal(x))}/${escH(tp === "equipe" ? "h" : (x.unidade || "un"))}</option>`).join("") + `</optgroup>` : ""; }).join("");
    const unids = [...new Set(orc.cat.map(x => x.tipo === "equipe" ? x.prod_unid : x.unidade).filter(Boolean).concat(["sq ft", "lf", "room"]))];
    const acoes = !pode ? "" : `<div class="inv-acoes orc-acoes"><button type="button" class="btn btn-gold sm" id="orc-salvar">${T("orc_salvar")}</button>
        ${o.id ? `<button type="button" class="btn btn-line sm" id="orc-cancelar">${T("orc_cancelar")}</button>` : ""}
        ${orcModNome == null ? `<button type="button" class="btn btn-line sm" id="orc-mod-salvar">${T("orc_mod_salvar")}</button><span class="inv-hint">${T("orc_salvar_d")}</span>`
          : `<span class="orc-mod-in"><input id="orc-mod-nome" maxlength="120" placeholder="${escH(T("orc_mod_nome_ph"))}" value="${escH(orcModNome)}"><button type="button" class="btn btn-gold sm" id="orc-mod-ok">${T("orc_mod_ok")}</button><button type="button" class="btn btn-line sm" id="orc-mod-nao">${T("inv_teste_nao")}</button></span>`}</div>`;
    return `<div class="inv-wrap orc-ed"><button type="button" class="orc-voltar" id="orc-voltar">← ${T("orc_voltar")}</button>
      <div class="orc-topo"><h2>${o.id ? T("orc_t_num").replace("{n}", o.numero) : T("orc_t_novo")}</h2><span class="inv-st orc-${st}">${T("orc_st_" + st)}</span></div>
      ${orcErro ? `<p class="inv-err" role="alert">${orcErro}</p>` : ""}
      <div class="pcard inv-card"><h2>${T("orc_s_cli")}</h2><div class="inv-form">
        <div class="inv-g2"><div><label for="orc-cli">${T("inv_q_quem")}</label><select id="orc-cli"${dis}><option value="">${T("orc_cli_outro")}</option>${cliOps}</select></div>
          <div><label for="orc-obra">${T("orc_obra")}</label><input id="orc-obra" maxlength="160" placeholder="${escH(T("orc_obra_ph"))}" value="${escH(o.obra)}"${dis}></div></div>
        <div class="inv-g2" id="orc-outro"${outro ? "" : " hidden"}><div><label for="orc-fn">${T("inv_form_nome")}</label><input id="orc-fn" maxlength="120" list="orc-nomes-l" value="${escH(o.final_nome)}"${dis}></div>
          <div><label for="orc-fe">${T("orc_fe")}</label><input id="orc-fe" type="email" maxlength="200" value="${escH(o.final_email || "")}"${dis}></div></div>
        <div><label for="orc-fa">${T("orc_fa")}</label><input id="orc-fa" maxlength="300" value="${escH(o.final_endereco || "")}"${dis}></div>
        <datalist id="orc-nomes-l">${[...new Set(orc.lista.map(x => x.final_nome))].filter(n => !nomes.includes(n)).map(n => `<option value="${escH(n)}"></option>`).join("")}</datalist>
      </div></div>
      <div class="pcard inv-card"><h2>${T("orc_s_fotos")}</h2><div class="orc-fotos">${(o.fotos || []).map((f, i) => `<div class="orc-foto"><img data-orc-foto="${escH(f)}" alt="">${pode ? `<button type="button" data-orc-foto-rm="${i}" aria-label="Remover">×</button>` : ""}</div>`).join("")}
        ${pode && (o.fotos || []).length < 3 ? `<label class="orc-foto add"><input type="file" id="orc-foto-in" accept="image/jpeg,image/png" hidden><span>${orcEnviandoFoto ? T("inv_form_enviando") : "📷 " + T("orc_foto_add")}</span></label>` : ""}</div>
        ${(o.fotos || []).length ? `<label class="orc-fpdf"><input type="checkbox" id="orc-fpdf"${o.foto_no_pdf ? " checked" : ""}${dis}> ${T("orc_foto_pdf")}</label>` : `<p class="inv-hint" style="margin:8px 0 0">${T("orc_fotos_d")}</p>`}</div>
      <div class="pcard inv-card"><h2>${T("orc_s_itens")}</h2><p class="inv-hint" style="margin:-4px 0 12px">${T("orc_itens_d2")}</p>
        <div class="orc-area"><div><label for="orc-area">${T("orc_area")}</label><div class="orc-area-in"><input id="orc-area" type="number" min="0" step="any" value="${escH(o.area == null ? "" : o.area)}" placeholder="450"${dis}>
          <input id="orc-area-u" list="orc-unids-l" maxlength="20" value="${escH(o.area_unid || "")}" placeholder="sq ft"${dis}></div></div><p class="inv-hint">${T("orc_area_d")}</p></div>
        <datalist id="orc-unids-l">${unids.map(u => `<option value="${escH(u)}"></option>`).join("")}</datalist>
        <datalist id="orc-freq-l">${freqOps}</datalist><div class="orc-itens" id="orc-itens">${linhas || `<p class="inv-vazio">${T("orc_sem_itens")}</p>`}</div>
        ${pode ? `<div class="orc-pick">${orc.cat.length ? `<select id="orc-pick" aria-label="${escH(T("orc_pick"))}"><option value="">${T("orc_pick")}</option>${pick}</select>` : ""}
          <button type="button" class="btn btn-line sm" id="orc-add">${T("orc_add_livre")}</button></div>
          ${orc.cat.length ? "" : `<p class="inv-hint orc-cat-vazio">${T("orc_cat_vazio_ed")} <button type="button" class="orc-link" id="orc-ir-custos">${T("orc_ir_custos")}</button></p>`}` : ""}</div>
      <div class="orc-g2">
        <div class="pcard inv-card"><h2>${T("orc_s_margem")}</h2><div class="inv-form">
          <div class="orc-g3"><div><label for="orc-m">${T("orc_margem")}</label><input id="orc-m" type="number" step="0.1" value="${escH(o.margem_pct)}"${dis}></div>
            <div><label for="orc-desc">${T("orc_desconto")}</label><input id="orc-desc" type="number" min="0" step="0.01" value="${escH(o.desconto || "")}" placeholder="0"${dis}></div>
            <div><label for="orc-tax">${T("orc_imposto")}</label><input id="orc-tax" type="number" min="0" max="30" step="0.001" value="${escH(o.imposto_pct || "")}" placeholder="0"${dis}></div></div>
          <div class="orc-grp"><span class="orc-grp-t">${T("orc_mg_grupo")}</span><div class="orc-g3">${ORC_GRUPOS.map(g => `<div><label for="orc-mg-${g}">${T("orc_mg_" + g)}</label><input id="orc-mg-${g}" type="number" step="0.1" placeholder="${escH(String(o.margem_pct))}" value="${escH(orcVazio((o.margens_grupo || {})[g]) ? "" : o.margens_grupo[g])}"${dis}></div>`).join("")}</div></div>
          <div id="orc-fx">${orcFxHtml(c)}</div>
          <dl class="orc-tot" id="orc-tot">${orcTotHtml(c)}</dl></div></div>
        <div class="pcard inv-card"><h2>${T("orc_s_cond")}</h2><div class="inv-form">
          <div class="orc-g3"><div><label for="orc-val">${T("orc_validade")}</label><input id="orc-val" type="number" min="1" max="365" value="${escH(o.validade_dias)}"${dis}></div>
            <div><label for="orc-dep">${T("orc_deposito")}</label><input id="orc-dep" type="number" min="0" max="100" step="1" value="${escH(o.deposito_pct || "")}" placeholder="0"${dis}></div>
            <div><label for="orc-prazo">${T("orc_prazo")}</label><input id="orc-prazo" maxlength="160" placeholder="${escH(T("orc_prazo_ph"))}" value="${escH(o.prazo_obra || "")}"${dis}></div></div>
          <div><label for="orc-obs">${T("orc_obs")}</label><textarea id="orc-obs" maxlength="2000" placeholder="${escH(T("orc_obs_ph"))}"${dis}>${escH(o.observacoes || "")}</textarea></div></div></div>
      </div>${acoes}</div>`;
  }
  // Resumo: o cartão para mostrar ao cliente na hora (foto, obra, itens, total) + compartilhar / PDF / status
  function orcResumoHtml() {
    const o = orcEd, c = orcContas(o), pode = orcPode(), st = orcSt(o);
    const emitido = o.enviado_em || hojeISO(), valido = new Date(new Date(emitido + "T12:00:00").getTime() + o.validade_dias * 864e5).toISOString().slice(0, 10);
    let virar = "";
    if (o.id && o.status === "aprovado") {
      if (o.inv_pedido_id) virar = `<div class="inv-teste-ban">${T("orc_inv_feito")}</div>`;
      else if (!inv.ativo) virar = `<div class="inv-teste-ban">${T("orc_inv_sem")}</div>`;
      else if (pode) virar = orcInvEscolha
        ? `<div class="inv-teste-box"><b>${T("orc_inv_t")}</b><p>${T("orc_inv_d")}</p><div class="imp-q-acts">
            <button type="button" class="btn btn-gold sm" data-orc-inv="total">${T("orc_inv_total").replace("{v}", money2(c.total))}</button>
            ${c.deposito > 0 ? `<button type="button" class="btn btn-line sm" data-orc-inv="deposito">${T("orc_inv_dep").replace("{v}", money2(c.deposito))}</button>` : ""}
            <button type="button" class="btn btn-line sm" id="orc-inv-nao">${T("inv_teste_nao")}</button></div></div>`
        : `<div class="inv-acoes"><button type="button" class="btn btn-gold sm" id="orc-inv">${T("orc_virar")}</button><span class="inv-hint">${T("orc_virar_d")}</span></div>`;
    }
    const foto = (o.fotos || [])[0];
    return `<div class="inv-wrap orc-ed"><button type="button" class="orc-voltar" id="orc-voltar">← ${T("orc_voltar")}</button>
      ${orcErro ? `<p class="inv-err" role="alert">${orcErro}</p>` : ""}
      <div class="orc-res">
        <div class="orc-res-cab">${foto ? `<img data-orc-foto="${escH(foto)}" alt="">` : `<div class="orc-res-sem">📋</div>`}
          <div><h2>${escH(o.obra)}</h2><p>${escH(o.final_nome)}${o.final_endereco ? " · " + escH(o.final_endereco) : ""}</p>
            <div class="orc-chips"><span class="inv-st orc-${st}">${T("orc_st_" + st)}</span>${(o.fotos || []).length > 1 ? `<span class="orc-chip">📷 ${o.fotos.length}</span>` : ""}${o.prazo_obra ? `<span class="orc-chip">${escH(o.prazo_obra)}</span>` : ""}</div></div></div>
        <div class="orc-res-card"><div class="orc-res-top"><small>${T("orc_t_num").replace("{n}", o.numero).toUpperCase()}</small><small>${c.linhas.length === 1 ? T("orc_1item") : T("orc_nitens").replace("{n}", c.linhas.length)}</small></div>
          ${c.linhas.map(x => `<div class="orc-res-it"><div><b>${escH(x.descricao)}</b><span>${escH(x.detalhe || [((+x.qtd) !== 1 || x.unidade) ? nFmt(+x.qtd) + (x.unidade ? " " + x.unidade : "") : ""].filter(Boolean).join(""))}</span></div><em>${money2(x.valor)}</em></div>`).join("")}
          ${c.desconto ? `<div class="orc-res-it sub"><div><b>${T("orc_desconto")}</b></div><em>− ${money2(c.desconto)}</em></div>` : ""}
          ${c.imposto ? `<div class="orc-res-it sub"><div><b>${T("orc_imposto_v")} (${+o.imposto_pct}%)</b></div><em>${money2(c.imposto)}</em></div>` : ""}
          <div class="orc-res-tot"><div><b>${T("orc_total")}</b><span>${T("orc_valido_ate").replace("{d}", dataLonga(valido))}${c.deposito ? " · " + T("orc_dep_curto").replace("{v}", money2(c.deposito)) : ""}</span></div><strong>${money2(c.total)}</strong></div>
          <div class="orc-res-priv">${T("orc_lucro")}: <b class="${c.lucro < 0 ? "neg" : ""}">${money2(c.lucro)} · ${orcPct(c.margem)}</b> <small>(${T("orc_so_voce")})</small></div></div>
        <div class="orc-res-btns"><button type="button" class="btn btn-gold" id="orc-share">⇪ ${T("orc_share")}</button><button type="button" class="btn btn-line" id="orc-pdf">${T("orc_pdf")}</button>${pode ? `<button type="button" class="btn btn-line" id="orc-editar">${T("orc_editar")}</button>` : ""}</div>
      </div>${virar}
      ${!pode ? "" : `<div class="inv-acoes orc-acoes">
        ${o.status === "rascunho" ? `<button type="button" class="btn btn-line sm" data-orc-st="enviado">${T("orc_marcar_env")}</button>` : ""}
        ${o.status === "enviado" ? `<button type="button" class="btn btn-line sm" data-orc-st="aprovado">${T("orc_marcar_apr")}</button><button type="button" class="btn btn-line sm" data-orc-st="recusado">${T("orc_marcar_rec")}</button>` : ""}
        ${["aprovado", "recusado"].includes(o.status) ? `<button type="button" class="btn btn-line sm" data-orc-st="enviado">${T("orc_reabrir")}</button>` : ""}
        <button type="button" class="btn btn-line sm" id="orc-dup">${T("orc_dup")}</button>
        ${o.status === "rascunho" ? `<button type="button" class="btn btn-line sm orc-del" id="orc-del">${T("orc_del")}</button>` : ""}</div>`}</div>`;
  }
  // fotos: URL assinada (10 min) para cada caminho
  async function orcFotosCarregar() {
    for (const img of document.querySelectorAll("img[data-orc-foto]")) {
      const p = img.dataset.orcFoto;
      if (!orcFotoUrl[p]) { const { data: u } = await sb.storage.from(BUCKET).createSignedUrl(p, 3600); if (u && u.signedUrl) orcFotoUrl[p] = u.signedUrl; }
      if (orcFotoUrl[p]) img.src = orcFotoUrl[p];
    }
  }
  // foto do celular: reduz para no máximo 1600 px (JPEG) antes de subir
  function orcReduzir(f) {
    return new Promise(res => {
      const url = URL.createObjectURL(f), im = new Image();
      im.onload = () => { const k = Math.min(1, 1600 / Math.max(im.width, im.height)), cv = document.createElement("canvas");
        cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url); cv.toBlob(b => res(b || f), "image/jpeg", 0.82); };
      im.onerror = () => { URL.revokeObjectURL(url); res(f); };
      im.src = url;
    });
  }
  // texto para compartilhar (WhatsApp, e-mail, mensagem): em inglês, para o cliente final
  function orcTextoShare() {
    const o = orcEd, c = orcContas(o), us = v => "$" + (+v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const emitido = o.enviado_em || hojeISO(), valido = new Date(new Date(emitido + "T12:00:00").getTime() + o.validade_dias * 864e5);
    return [`Estimate #${o.numero} – ${o.obra}`, perfil.nome ? `From: ${perfil.nome}` : "", `For: ${o.final_nome}`, "",
      ...c.linhas.map(x => `• ${x.descricao}${x.detalhe ? " (" + x.detalhe + ")" : ""}: ${us(x.valor)}`),
      c.desconto ? `Discount: −${us(c.desconto)}` : "", c.imposto ? `Sales tax: ${us(c.imposto)}` : "", `TOTAL: ${us(c.total)}`,
      c.deposito ? `Deposit to start: ${us(c.deposito)}` : "", `Valid until ${valido.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.`].filter((x, i, a) => x !== "" || (i > 0 && a[i - 1] !== "")).join("\n");
  }
  function orcTotHtml(c) {
    return `<div><dt>${T("orc_subtotal")}</dt><dd>${money2(c.subtotal)}</dd></div>`
      + (c.desconto ? `<div><dt>${T("orc_desconto")}</dt><dd>− ${money2(c.desconto)}</dd></div>` : "")
      + (c.imposto ? `<div><dt>${T("orc_imposto_v")}</dt><dd>${money2(c.imposto)}</dd></div>` : "")
      + `<div class="tot"><dt>${T("orc_total_cli")}</dt><dd>${money2(c.total)}</dd></div>`
      + (c.deposito ? `<div><dt>${T("orc_dep_v")}</dt><dd>${money2(c.deposito)}</dd></div>` : "")
      + ORC_GRUPOS.filter(g => c.grupos && c.grupos[g] && Object.keys(c.grupos).length > 1).map(g => `<div class="priv sub"><dt>${T("orc_mg_" + g)}</dt><dd>${money2(c.grupos[g].custo)} → ${money2(c.grupos[g].valor)}</dd></div>`).join("")
      + `<div class="priv"><dt>${T("orc_custo_t")}</dt><dd>${money2(c.custo)}</dd></div>`
      + `<div class="priv"><dt>${T("orc_lucro")}</dt><dd class="${c.lucro < 0 ? "neg" : ""}">${orcSinal(c.lucro)} · ${orcPct(c.margem)}</dd></div>`
      + (c.fx && c.base > 0 ? `<div class="priv"><dt>${T("orc_fx_v").replace("{p}", orcPct(c.fx.pct))}</dt><dd>− ${money2(c.fixos)}</dd></div>`
        + `<div class="priv"><dt>${T("orc_lucro_real")}</dt><dd class="${c.lucroReal < 0 ? "neg" : ""}">${orcSinal(c.lucroReal)} · ${orcPct(c.lucroReal / c.base * 100)}</dd></div>` : "")
      + `<p class="orc-priv-n">${T("orc_priv")}</p>`
      + (c.fx && c.base > 0 && c.lucroReal < 0 ? `<p class="orc-alerta" role="alert">${T("orc_fx_alerta").replace("{m}", orcPct(orcMargemMin(c.fx)))}</p>` : "");
  }
  function orcFxHtml(c) {
    return c.fx ? `<p class="orc-fx">${T("orc_fx_min").replace("{m}", orcPct(orcMargemMin(c.fx))).replace("{p}", orcPct(c.fx.pct))}${c.fx.ref ? ` <small>(${escH(c.fx.ref)})</small>` : ""}</p>`
      : `<p class="orc-fx sem">${T("orc_fx_sem")}</p>`;
  }
  // lê o editor para o objeto (sem redesenhar)
  function orcLer() {
    const o = orcEd; if (!o || !$("orc-obra")) return o;   // no resumo não há campos: fica como está
    const cli = $("orc-cli").value;
    o.cliente_id = cli || null;
    const c = orc.clientes.find(x => x.id === cli);
    if (c) { o.final_nome = c.nome; o.final_email = c.email || ""; } else { o.final_nome = $("orc-fn").value.trim(); o.final_email = $("orc-fe").value.trim(); }
    o.final_endereco = $("orc-fa").value.trim(); o.obra = $("orc-obra").value.trim();
    o.margem_pct = $("orc-m").value === "" ? 0 : +$("orc-m").value; o.desconto = +$("orc-desc").value || 0; o.imposto_pct = +$("orc-tax").value || 0;
    o.validade_dias = Math.max(1, Math.min(365, +$("orc-val").value || 30)); o.deposito_pct = Math.max(0, Math.min(100, +$("orc-dep").value || 0));
    o.prazo_obra = $("orc-prazo").value.trim(); o.observacoes = $("orc-obs").value.trim();
    if ($("orc-fpdf")) o.foto_no_pdf = $("orc-fpdf").checked;
    o.area = $("orc-area").value === "" ? null : Math.max(0, +$("orc-area").value || 0); o.area_unid = $("orc-area-u").value.trim();
    o.margens_grupo = {}; ORC_GRUPOS.forEach(g => { const v = $("orc-mg-" + g).value; if (v !== "" && !isNaN(+v)) o.margens_grupo[g] = +v; });
    return o;
  }
  function orcRecalc() {
    const o = orcLer(), c = orcContas(o);
    c.linhas.forEach((x, i) => {
      const el = document.querySelector(`[data-orc-vl="${i}"]`); if (el) el.textContent = money2(x.valor);
      const h = document.querySelector(`[data-orc-hint="${i}"]`); if (h) h.innerHTML = orcItHint(x, i, o);
      const q = document.querySelector(`[data-orc-it="${i}"][data-k="qtd"]`); if (q && document.activeElement !== q && String(q.value) !== String(x.qtd)) q.value = x.qtd;
      const g = o.margens_grupo[orcGrupo(x.tipo)], m = document.querySelector(`[data-orc-it="${i}"][data-k="margem"]`); if (m) m.placeholder = String(orcVazio(g) ? o.margem_pct : g);
    });
    ORC_GRUPOS.forEach(g => { const el = $("orc-mg-" + g); if (el) el.placeholder = String(o.margem_pct); });
    $("orc-tot").innerHTML = orcTotHtml(c); $("orc-fx").innerHTML = orcFxHtml(c);
  }
  function orcRedesenha() { orcLer(); const y = window.scrollY; renderOrc(); window.scrollTo(0, y); }
  async function orcSalvar(extra) {
    const o = orcLer(); orcErro = "";
    if (!o.final_nome || o.final_nome.length < 1) { orcErro = T("orc_e_cli"); return false; }
    if (o.final_email && !/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(o.final_email)) { orcErro = T("inv_e_email"); return false; }
    if (!o.obra) { orcErro = T("orc_e_obra"); return false; }
    const itens = o.itens.map(x => ({ descricao: String(x.descricao || "").trim().slice(0, 300), tipo: ORC_TIPOS.includes(x.tipo) ? x.tipo : "outro", qtd: +x.qtd || 0,
      unidade: String(x.unidade || "").trim().slice(0, 20), detalhe: String(x.detalhe || "").trim().slice(0, 120) || undefined, custo: r4(x.custo), margem: orcVazio(x.margem) ? null : +x.margem,
      cat_id: x.cat_id || undefined, por_area: x.por_area ? true : undefined })).filter(x => x.descricao || x.custo);
    if (!itens.length || itens.some(x => !x.descricao || !(x.qtd > 0))) { orcErro = T("orc_e_itens"); return false; }
    const c = orcContas({ ...o, itens });
    const row = { cliente_email: folder, cliente_id: o.cliente_id, final_nome: o.final_nome, final_email: o.final_email || null, final_endereco: o.final_endereco || null,
      obra: o.obra, itens, margem_pct: o.margem_pct, desconto: c.desconto, imposto_pct: o.imposto_pct, deposito_pct: o.deposito_pct, validade_dias: o.validade_dias,
      prazo_obra: o.prazo_obra || null, observacoes: o.observacoes || null, custo: c.custo, total: c.total, fotos: o.fotos || [], foto_no_pdf: !!o.foto_no_pdf && (o.fotos || []).length > 0,
      area: o.area > 0 ? r2(o.area) : null, area_unid: o.area_unid || null, margens_grupo: o.margens_grupo || {}, ...(extra || {}) };
    let r;
    try { r = o.id ? await sb.from("orc_orcamentos").update(row).eq("id", o.id).select().single() : await sb.from("orc_orcamentos").insert(row).select().single(); } catch (x) { r = { error: x }; }
    if (r.error || !r.data) { orcErro = T("orc_e_salvar"); return false; }
    orcEd = { ...r.data, itens: r.data.itens.map(x => ({ ...x, margem: x.margem == null ? "" : x.margem })) };
    const i = orc.lista.findIndex(x => x.id === r.data.id); if (i >= 0) orc.lista[i] = r.data; else orc.lista.unshift(r.data);
    return true;
  }
  // PDF para o cliente final: sempre em inglês, com o nome e a logo da empresa (Minha conta). Abre a impressão: "Salvar como PDF".
  function orcPdf() {
    const o = orcLer(), c = orcContas(o), us = v => "$" + (+v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dEn = s => s ? new Date(s + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
    const emitido = o.enviado_em || hojeISO(), valido = new Date(new Date(emitido + "T12:00:00").getTime() + o.validade_dias * 864e5).toISOString().slice(0, 10);
    const empresa = escH(perfil.nome || ""), logo = logoData ? `<img src="${logoData}" alt="">` : "";
    const h = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Estimate ${o.numero ? "#" + o.numero : ""} · ${escH(o.obra)}</title><style>
      *{box-sizing:border-box}body{font:14px/1.45 Helvetica,Arial,sans-serif;color:#1b231f;margin:0;padding:40px}
      .top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;border-bottom:2px solid #1b231f;padding-bottom:18px}
      .top img{max-height:70px;max-width:220px;display:block;margin-bottom:8px}.co{font-size:18px;font-weight:700}.mut{color:#6b6358;font-size:12.5px}
      h1{font-size:26px;letter-spacing:.08em;margin:0;text-align:right}.meta{text-align:right;font-size:13px;margin-top:6px}
      .two{display:flex;gap:40px;margin:22px 0}.two div{flex:1}.lab{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#6b6358;margin-bottom:4px}
      table{width:100%;border-collapse:collapse;margin-top:6px}th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#6b6358;text-align:left;border-bottom:1px solid #ccc;padding:8px 6px}
      td{padding:9px 6px;border-bottom:1px solid #eee;vertical-align:top}.n{text-align:right;white-space:nowrap}
      .tot{margin-left:auto;width:300px;margin-top:14px}.tot div{display:flex;justify-content:space-between;padding:5px 0}.tot .g{border-top:2px solid #1b231f;font-weight:700;font-size:17px;padding-top:9px;margin-top:4px}
      .box{margin-top:22px;padding:14px 16px;background:#f7f3ec;border-radius:8px;font-size:13.5px}.box p{margin:4px 0}
      .foto{display:block;max-width:100%;max-height:260px;border-radius:8px;margin:0 0 18px;object-fit:cover}.sig{display:flex;gap:40px;margin-top:46px}.sig div{flex:1;border-top:1px solid #1b231f;padding-top:6px;font-size:12px;color:#6b6358}
      @media print{body{padding:0}@page{margin:16mm}}</style></head><body>
      <div class="top"><div>${logo}<div class="co">${empresa}</div><div class="mut">${escH(emailAtual || folder)}</div></div>
        <div><h1>ESTIMATE</h1><div class="meta">${o.numero ? `No. ${o.numero}<br>` : ""}Date: ${dEn(emitido)}<br>Valid until: ${dEn(valido)}</div></div></div>
      <div class="two"><div><div class="lab">Prepared for</div><b>${escH(o.final_nome)}</b>${o.final_email ? `<br>${escH(o.final_email)}` : ""}${o.final_endereco ? `<br>${escH(o.final_endereco)}` : ""}</div>
        <div><div class="lab">Project</div><b>${escH(o.obra)}</b>${o.prazo_obra ? `<br><span class="mut">Timeline: ${escH(o.prazo_obra)}</span>` : ""}</div></div>
      ${o.foto_no_pdf && (o.fotos || [])[0] && orcFotoUrl[o.fotos[0]] ? `<img class="foto" src="${orcFotoUrl[o.fotos[0]]}" alt="">` : ""}
      <table><thead><tr><th>Description</th><th class="n">Qty</th><th>Unit</th><th class="n">Unit price</th><th class="n">Amount</th></tr></thead><tbody>
        ${c.linhas.filter(x => x.descricao).map(x => `<tr><td>${escH(x.descricao)}${x.detalhe ? `<div class="mut">${escH(x.detalhe)}</div>` : ""}</td><td class="n">${(+x.qtd).toLocaleString("en-US")}</td><td>${escH(x.unidade || "")}</td><td class="n">${us(x.preco)}</td><td class="n">${us(x.valor)}</td></tr>`).join("")}
      </tbody></table>
      <div class="tot"><div><span>Subtotal</span><span>${us(c.subtotal)}</span></div>${c.desconto ? `<div><span>Discount</span><span>− ${us(c.desconto)}</span></div>` : ""}
        ${c.imposto ? `<div><span>Sales tax (${(+o.imposto_pct).toLocaleString("en-US")}%)</span><span>${us(c.imposto)}</span></div>` : ""}<div class="g"><span>Total</span><span>${us(c.total)}</span></div>
        ${c.deposito ? `<div><span>Deposit due to start (${(+o.deposito_pct).toLocaleString("en-US")}%)</span><span>${us(c.deposito)}</span></div>` : ""}</div>
      ${o.observacoes ? `<div class="box"><div class="lab">Notes</div><p>${escH(o.observacoes).replace(/\n/g, "<br>")}</p></div>` : ""}
      <div class="box"><p>This estimate is valid until ${dEn(valido)}.${c.deposito ? ` A deposit of ${us(c.deposito)} is required to schedule the work.` : ""} Prices may change if the scope of work changes.</p></div>
      <div class="sig"><div>Accepted by (name and signature)</div><div>Date</div></div>
      <script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>`;
    const w = window.open("", "_blank");
    if (!w) { orcErro = T("orc_e_popup"); renderOrc(); return; }
    w.document.open(); w.document.write(h); w.document.close();
  }

  // ===================== Meus custos: catálogo de materiais, equipe e outros custos =====================
  // Exemplos por setor (preços de referência para o cliente começar; ficam marcados "exemplo" até ele conferir e salvar)
  const ORC_EX = {
    piso: { area: 500, unid: "sq ft", modelo: "LVP flooring (per sq ft)", obra: "LVP flooring installation", itens: [
      { tipo: "material", nome: "LVP flooring", categoria: "Flooring", unidade: "sq ft", custo: 2.5, perda_pct: 10, compra_preco: 50, compra_qtd: 20 },
      { tipo: "material", nome: "Underlayment", categoria: "Flooring", unidade: "sq ft", custo: 0.45, perda_pct: 5 },
      { tipo: "material", nome: "Baseboard / quarter round", categoria: "Trim", unidade: "lf", custo: 1.2, perda_pct: 10, no_modelo: true },
      { tipo: "material", nome: "Transition strips", categoria: "Trim", unidade: "each", custo: 18, no_modelo: true },
      { tipo: "equipe", nome: "Flooring installer", vinculo: "1099", custo: 35, horas_dia: 8, prod_dia: 250, prod_unid: "sq ft" },
      { tipo: "equipe", nome: "Helper", vinculo: "w2", custo: 18, extra_pct: 15, horas_dia: 8, prod_dia: 400, prod_unid: "sq ft" },
      { tipo: "outro", nome: "Old floor removal and disposal", categoria: "Disposal", unidade: "job", custo: 350 },
      { tipo: "outro", nome: "Mileage", categoria: "Travel", unidade: "mile", custo: 0.7, no_modelo: true } ] },
    carpintaria: { area: 120, unid: "lf", modelo: "Trim / baseboard (per lf)", obra: "Baseboard and trim installation", itens: [
      { tipo: "material", nome: "MDF baseboard", categoria: "Trim", unidade: "lf", custo: 1.6, perda_pct: 10, compra_preco: 25.6, compra_qtd: 16 },
      { tipo: "material", nome: "Caulk, nails and glue", categoria: "Supplies", unidade: "job", custo: 40 },
      { tipo: "material", nome: "Pre-hung interior door", categoria: "Doors", unidade: "each", custo: 180, no_modelo: true },
      { tipo: "equipe", nome: "Finish carpenter", vinculo: "1099", custo: 40, horas_dia: 8, prod_dia: 150, prod_unid: "lf" },
      { tipo: "equipe", nome: "Helper", vinculo: "w2", custo: 18, extra_pct: 15, horas_dia: 8 },
      { tipo: "outro", nome: "Tool rental", categoria: "Equipment", unidade: "day", custo: 75, no_modelo: true },
      { tipo: "outro", nome: "Mileage", categoria: "Travel", unidade: "mile", custo: 0.7, no_modelo: true } ] },
    limpeza: { area: 2000, unid: "sq ft", modelo: "House cleaning (per sq ft)", obra: "Deep cleaning", itens: [
      { tipo: "material", nome: "Cleaning supplies", categoria: "Supplies", unidade: "job", custo: 35 },
      { tipo: "material", nome: "Trash bags and liners", categoria: "Supplies", unidade: "job", custo: 8, no_modelo: true },
      { tipo: "equipe", nome: "Cleaner", vinculo: "w2", custo: 16, extra_pct: 15, horas_dia: 8, prod_dia: 1200, prod_unid: "sq ft" },
      { tipo: "equipe", nome: "Cleaner (contractor)", vinculo: "1099", custo: 20, horas_dia: 8, prod_dia: 1200, prod_unid: "sq ft", no_modelo: true },
      { tipo: "outro", nome: "Carpet extractor rental", categoria: "Equipment", unidade: "day", custo: 60, no_modelo: true },
      { tipo: "outro", nome: "Mileage", categoria: "Travel", unidade: "mile", custo: 0.7, no_modelo: true } ] }
  };

  // Termos prontos para o autocompletar de "Meus custos" (em inglês, como saem no PDF). Nunca trazem preço: o custo é sempre o do cliente.
  // [nome, categoria, unidade, perda %]  ·  equipe: [nome, vínculo]
  const ORC_TERMOS = {
    material: [
      ["Wall paint", "Paint", "gal", 10], ["Ceiling paint", "Paint", "gal", 10], ["Trim paint (semi-gloss)", "Paint", "gal", 10], ["Exterior paint", "Paint", "gal", 10],
      ["Primer", "Paint", "gal", 5], ["Stain", "Paint", "gal", 10], ["Caulk", "Supplies", "tube", 5], ["Painter's tape", "Supplies", "roll", 0], ["Plastic sheeting", "Supplies", "roll", 0],
      ["Roller covers", "Supplies", "each", 0], ["Patching compound", "Supplies", "each", 0], ["Sandpaper", "Supplies", "pack", 0], ["Painting supplies", "Supplies", "job", 0],
      ["LVP flooring", "Flooring", "sq ft", 10], ["Laminate flooring", "Flooring", "sq ft", 10], ["Hardwood flooring", "Flooring", "sq ft", 10], ["Engineered hardwood", "Flooring", "sq ft", 10],
      ["Carpet", "Flooring", "sq ft", 10], ["Carpet pad", "Flooring", "sq ft", 5], ["Tile", "Tile", "sq ft", 10], ["Thinset mortar", "Tile", "bag", 5], ["Grout", "Tile", "bag", 5],
      ["Underlayment", "Flooring", "sq ft", 5], ["Self-leveler", "Flooring", "bag", 5], ["Flooring adhesive", "Flooring", "gal", 5], ["Transition strips", "Trim", "each", 0],
      ["Baseboard", "Trim", "lf", 10], ["Quarter round", "Trim", "lf", 10], ["Crown molding", "Trim", "lf", 15], ["Door casing", "Trim", "lf", 10], ["Window casing", "Trim", "lf", 10],
      ["Pre-hung interior door", "Doors", "each", 0], ["Door hardware", "Doors", "each", 0], ["Cabinet hardware", "Cabinets", "each", 0], ["Lumber 2x4", "Lumber", "each", 10],
      ["Plywood sheet", "Lumber", "sheet", 10], ["Nails and screws", "Supplies", "job", 0], ["Wood glue", "Supplies", "each", 0],
      ["Drywall sheet 4x8", "Drywall", "sheet", 10], ["Drywall sheet 4x12", "Drywall", "sheet", 10], ["Joint compound", "Drywall", "bucket", 5], ["Drywall tape", "Drywall", "roll", 0],
      ["Corner bead", "Drywall", "each", 10], ["Drywall screws", "Drywall", "box", 0],
      ["Cleaning supplies", "Supplies", "job", 0], ["Trash bags", "Supplies", "box", 0], ["Disinfectant", "Supplies", "gal", 0], ["Microfiber cloths", "Supplies", "pack", 0], ["Floor cleaner", "Supplies", "gal", 0]
    ],
    equipe: [["Painter", "1099"], ["Lead painter", "1099"], ["Helper", "w2"], ["Laborer", "w2"], ["Flooring installer", "1099"], ["Tile setter", "1099"], ["Finish carpenter", "1099"],
      ["Carpenter", "1099"], ["Drywall hanger", "1099"], ["Drywall finisher", "1099"], ["Cleaner", "w2"], ["Project manager", "w2"], ["Owner", "dono"]],
    outro: [["Mileage", "Travel", "mile"], ["Parking", "Travel", "day"], ["Tolls", "Travel", "each"], ["Dumpster rental", "Disposal", "each"], ["Debris disposal", "Disposal", "load"],
      ["Permit", "Permits", "each"], ["Equipment rental", "Equipment", "day"], ["Scaffolding rental", "Equipment", "day"], ["Delivery fee", "Delivery", "each"],
      ["Subcontractor", "Subcontractor", "job"], ["Electrician (subcontractor)", "Subcontractor", "job"], ["Plumber (subcontractor)", "Subcontractor", "job"]]
  };
  const orcTermo = (tp, nome) => (ORC_TERMOS[tp] || []).find(x => x[0].toLowerCase() === String(nome || "").trim().toLowerCase());
  function orcTermoAplicar() {   // escolheu um termo pronto: completa categoria, unidade, perda e tipo (só o que estiver vazio)
    const c = orcCatLer(), x = orcTermo(c.tipo, c.nome); if (!x) return false;
    if (c.tipo === "equipe") { if (c.vinculo === x[1]) return false; c.vinculo = x[1]; if (x[1] === "w2" && !(+c.extra_pct)) c.extra_pct = 15; }
    else { let mudou = false;
      if (!c.categoria) { c.categoria = x[1]; mudou = true; }
      if (!c.unidade) { c.unidade = x[2]; mudou = true; }
      if (c.tipo === "material" && !(+c.perda_pct) && x[3]) { c.perda_pct = x[3]; mudou = true; }
      if (!mudou) return false; }
    renderOrc();
    const prox = $(c.tipo === "material" ? "orc-cf-cp" : "orc-cf-custo"); if (prox) prox.focus();
    return true;
  }
  const orcVinc = v => v ? T("orc_vinc_" + v) : "—";
  function orcCustosHtml() {
    const pode = orcPode(), dis = pode ? "" : " disabled", f = orcFixos();
    const exBtns = Object.keys(ORC_EX).map(k => `<button type="button" class="btn btn-line sm" data-orc-ex="${k}"${dis}>${T("orc_ex_" + k)}</button>`).join("");
    const badge = c => c.exemplo ? ` <span class="orc-ex-tag">${T("orc_ex_tag")}</span>` : "";
    const edBtn = c => pode ? `<button type="button" class="inv-pdf" data-orc-cat-ed="${c.id}">${T("orc_cat_editar")}</button>` : "";
    const secao = tp => {
      const l = orc.cat.filter(c => c.tipo === tp), novo = orcCatEd && orcCatEd.tipo === tp && !orcCatEd.id;
      const linha = c => {
        if (orcCatEd && orcCatEd.id === c.id) return `<tr class="orc-cf-tr"><td colspan="9">${orcCatFormHtml()}</td></tr>`;
        const sub = [c.categoria, tp === "equipe" ? orcVinc(c.vinculo) : "", c.fornecedor].filter(Boolean).map(escH).join(" · ");
        const nome = `<td class="c-cli"><span class="cli">${escH(c.nome)}${badge(c)}</span>${sub ? `<span class="sub">${sub}</span>` : ""}</td>`;
        if (tp === "material") return `<tr>${nome}<td>${escH(c.unidade || "")}</td><td class="n">${money2(c.custo)}</td><td class="n hm">${+c.perda_pct ? nFmt(+c.perda_pct) + "%" : "—"}</td><td class="n"><b>${money2(orcCatReal(c))}</b></td><td class="hm">${dataLonga(c.atualizado_em)}</td><td class="n">${edBtn(c)}</td></tr>`;
        if (tp === "equipe") return `<tr>${nome}<td class="n">${money2(c.custo)}/h</td><td class="n hm">${+c.extra_pct ? nFmt(+c.extra_pct) + "%" : "—"}</td><td class="n"><b>${money2(orcCatReal(c))}/h</b></td><td class="hm">${+c.prod_dia ? T("orc_prod_v").replace("{q}", nFmt(+c.prod_dia)).replace("{u}", escH(c.prod_unid || "")) : "—"}</td><td class="n">${edBtn(c)}</td></tr>`;
        return `<tr>${nome}<td>${escH(c.unidade || "")}</td><td class="n"><b>${money2(c.custo)}</b></td><td class="hm">${dataLonga(c.atualizado_em)}</td><td class="n">${edBtn(c)}</td></tr>`;
      };
      const cab = tp === "material" ? [T("orc_cf_nome_c"), T("orc_unid"), T("orc_cf_custo_c"), T("orc_cf_perda_c"), T("orc_cf_real_c"), T("orc_cf_atual_c"), ""]
        : tp === "equipe" ? [T("orc_cf_quem_c"), T("orc_cf_pago_c"), T("orc_cf_extra_c"), T("orc_cf_realh_c"), T("orc_cf_prod_c"), ""]
        : [T("orc_cf_nome_c"), T("orc_unid"), T("orc_cf_custo_c"), T("orc_cf_atual_c"), ""];
      const hm = tp === "material" ? [3, 5] : tp === "equipe" ? [2, 4] : [3];
      return `<div class="pcard inv-card orc-cat"><div class="orc-cat-h"><h2>${T("orc_cat_" + tp)}</h2>${pode && !novo ? `<button type="button" class="btn btn-line sm" data-orc-cat-novo="${tp}">${T("orc_cat_add_" + tp)}</button>` : ""}</div>
        <p class="inv-hint" style="margin:-4px 0 10px">${T("orc_cat_d_" + tp)}</p>${novo ? orcCatFormHtml() : ""}
        ${l.length ? `<table class="inv-tab orc-cat-tab"><thead><tr>${cab.map((h, i) => `<th class="${i && i < cab.length - 1 && /custo|pago|real|perda|encargos|cost|paid|waste|burden/i.test(h) ? "n" : ""}${hm.includes(i) ? " hm" : ""}">${h}</th>`).join("")}</tr></thead><tbody>${l.map(linha).join("")}</tbody></table>`
          : novo ? "" : `<p class="inv-vazio">${T("orc_cat_vazio_" + tp)}</p>`}</div>`;
    };
    const mods = orc.mod.length ? `<div class="pcard inv-card"><h2>${T("orc_mods")}</h2><p class="inv-hint" style="margin:-4px 0 10px">${T("orc_mods_d")}</p><ul class="orc-mod-l">`
      + orc.mod.map(m => `<li><span><b>${escH(m.nome)}</b><small>${(m.dados.itens || []).length === 1 ? T("orc_1item") : T("orc_nitens").replace("{n}", (m.dados.itens || []).length)}${m.dados.area_unid ? " · " + T("orc_por_u").replace("{u}", escH(m.dados.area_unid)) : ""}</small></span>`
        + (pode ? `<button type="button" class="inv-pdf orc-del" data-orc-mod-del="${m.id}">${orcModDel === m.id ? T("orc_del_conf") : T("orc_mod_del")}</button>` : "") + `</li>`).join("") + `</ul></div>` : "";
    return `<div class="inv-wrap orc-custos">${orcPausado ? `<div class="inv-teste-ban orc-pausa">${T("orc_pausado")} <button type="button" class="btn btn-gold sm" id="orc-retomar">${T("orc_retomar")}</button></div>` : ""}
      <p class="inv-hint orc-cat-intro">${T("orc_cat_intro")}</p>
      ${orc.cat.length ? "" : `<div class="pcard inv-card orc-ex"><h2>${T("orc_ex_t")}</h2><p>${T("orc_ex_d")}</p><div class="imp-q-acts">${exBtns}</div></div>`}
      ${orcCatErro && !orcCatEd ? `<p class="inv-err" role="alert">${orcCatErro}</p>` : ""}
      <div class="pcard inv-card orc-fx-card"><h2>${T("orc_fx_t")}</h2>${f ? `<p>${T("orc_fx_min").replace("{m}", `<b>${orcPct(orcMargemMin(f))}</b>`).replace("{p}", orcPct(f.pct))}${f.ref ? ` <small>(${escH(f.ref)})</small>` : ""}</p><p class="inv-hint">${T("orc_fx_expl")}</p>` : `<p>${T("orc_fx_sem")}</p>`}</div>
      ${secao("material")}${secao("equipe")}${secao("outro")}${mods}
      ${orc.cat.length ? `<p class="inv-hint orc-ex-mais">${T("orc_ex_mais")} ${Object.keys(ORC_EX).map(k => `<button type="button" class="orc-link" data-orc-ex="${k}"${dis}>${T("orc_ex_" + k)}</button>`).join(" · ")}</p>` : ""}</div>`;
  }
  function orcCatFormHtml() {
    const c = orcCatEd, tp = c.tipo, v = k => escH(c[k] == null ? "" : c[k]);
    const campo = (id, lab, inp, cls) => `<div${cls ? ` class="${cls}"` : ""}><label for="orc-cf-${id}">${lab}</label>${inp}</div>`;
    const num = (id, k, extra) => `<input id="orc-cf-${id}" type="number" min="0" step="any" value="${v(k)}"${extra || ""}>`;
    let h = `<div class="orc-cf inv-form">${orcCatErro ? `<p class="inv-err" role="alert">${orcCatErro}</p>` : ""}`;
    h += `<div class="inv-g2">${campo("nome", tp === "equipe" ? T("orc_cf_quem") : T("orc_cf_nome"), `<input id="orc-cf-nome" maxlength="160" list="orc-termos-l" autocomplete="off" value="${v("nome")}" placeholder="${escH(T("orc_cf_nome_ph_" + tp))}">`)}`;
    const jaTem = new Set(orc.cat.filter(x => x.tipo === tp && x.id !== c.id).map(x => x.nome.toLowerCase()));
    h += `<datalist id="orc-termos-l">${(ORC_TERMOS[tp] || []).filter(x => !jaTem.has(x[0].toLowerCase())).map(x => `<option value="${escH(x[0])}" label="${escH(tp === "equipe" ? orcVinc(x[1]) : [x[1], x[2], x[3] ? x[3] + "%" : ""].filter(Boolean).join(" · "))}"></option>`).join("")}</datalist>`;
    const cats = [...new Set(orc.cat.filter(x => x.tipo === tp).map(x => x.categoria).concat((ORC_TERMOS[tp] || []).map(x => tp === "equipe" ? null : x[1])).filter(Boolean))].sort();
    h += `<datalist id="orc-cats-l">${cats.map(x => `<option value="${escH(x)}"></option>`).join("")}</datalist>`;
    if (tp === "equipe") h += campo("vinc", T("orc_cf_vinc"), `<select id="orc-cf-vinc">${["w2", "1099", "dono"].map(x => `<option value="${x}"${c.vinculo === x ? " selected" : ""}>${T("orc_vinc_" + x)}</option>`).join("")}</select>`) + `</div>`;
    else h += campo("cat", T("orc_cf_categoria"), `<input id="orc-cf-cat" maxlength="60" list="orc-cats-l" autocomplete="off" value="${v("categoria")}" placeholder="${escH(T("orc_cf_cat_ph_" + tp))}">`) + `</div>`;
    if (tp === "material") {
      h += `<div class="orc-g3">${campo("un", T("orc_cf_unid"), `<input id="orc-cf-un" maxlength="20" list="orc-unids-cf" value="${v("unidade")}" placeholder="sq ft">`)}`
        + campo("cp", T("orc_cf_compra_p"), num("cp", "compra_preco", ` step="0.01" placeholder="50.00"`))
        + campo("cq", T("orc_cf_compra_q"), num("cq", "compra_qtd", ` placeholder="20"`)) + `</div>`
        + `<div class="orc-g3">${campo("custo", T("orc_cf_custo_u"), num("custo", "custo", ` step="0.0001"`))}`
        + campo("perda", T("orc_cf_perda"), num("perda", "perda_pct", ` max="100" step="0.5" placeholder="0"`))
        + campo("forn", T("orc_cf_forn"), `<input id="orc-cf-forn" maxlength="80" value="${v("fornecedor")}" placeholder="Home Depot">`) + `</div>`;
    } else if (tp === "equipe") {
      h += `<div class="orc-g3">${campo("custo", T(c.vinculo === "dono" ? "orc_cf_hora_dono" : "orc_cf_hora"), num("custo", "custo", ` step="0.01"`))}`
        + campo("dia", T("orc_cf_dia"), `<input id="orc-cf-dia" type="number" min="0" step="0.01" placeholder="${escH(T("orc_opcional"))}">`)
        + campo("hd", T("orc_cf_horas_dia"), num("hd", "horas_dia", ` max="24" step="0.5" placeholder="8"`)) + `</div>`
        + (c.vinculo === "w2" ? `<div class="orc-g3">${campo("extra", T("orc_cf_extra"), num("extra", "extra_pct", ` max="200" step="0.5"`))}<p class="inv-hint orc-cf-span2">${T("orc_cf_extra_d")}</p></div>` : "")
        + (c.vinculo === "dono" ? `<p class="inv-hint">${T("orc_cf_dono_d")}</p>` : "")
        + `<div class="orc-g3">${campo("prod", T("orc_cf_prod"), num("prod", "prod_dia", ` placeholder="${escH(T("orc_opcional"))}"`))}${campo("pu", T("orc_cf_prod_u"), `<input id="orc-cf-pu" maxlength="20" list="orc-unids-cf" value="${v("prod_unid")}" placeholder="sq ft">`)}<p class="inv-hint">${T("orc_cf_prod_d")}</p></div>`;
    } else {
      h += `<div class="orc-g3">${campo("un", T("orc_cf_unid"), `<input id="orc-cf-un" maxlength="20" list="orc-unids-cf" value="${v("unidade")}" placeholder="job, day, mile">`)}${campo("custo", T("orc_cf_custo_u"), num("custo", "custo", ` step="0.01"`))}</div>`;
    }
    const unids = [...new Set(orc.cat.map(x => x.unidade).concat(orc.cat.map(x => x.prod_unid)).filter(Boolean).concat(["sq ft", "lf", "each", "job", "day", "mile", "gal", "sheet", "bag", "box", "roll"]))];
    h += `<datalist id="orc-unids-cf">${unids.map(u => `<option value="${escH(u)}"></option>`).join("")}</datalist>`
      + `<p class="orc-cf-real" id="orc-cf-real">${orcCatRealTxt(c)}</p>`
      + `<div class="inv-acoes"><button type="button" class="btn btn-gold sm" id="orc-cf-salvar">${T("orc_salvar")}</button><button type="button" class="btn btn-line sm" id="orc-cf-cancelar">${T("orc_cancelar")}</button>`
      + (c.id ? `<button type="button" class="btn btn-line sm orc-del" id="orc-cf-del">${c._conf ? T("orc_del_conf") : T("orc_cf_del")}</button>` : "") + `</div></div>`;
    return h;
  }
  function orcCatRealTxt(c) {
    if (!(+c.custo > 0)) return "";
    if (c.tipo === "material") return T("orc_cf_real_m").replace("{v}", money2(orcCatReal(c))).replace("{u}", escH(c.unidade || "un"));
    if (c.tipo === "equipe") { let t = T("orc_cf_real_e").replace("{v}", money2(orcCatReal(c)));
      if (+c.prod_dia > 0) t += " · " + T("orc_cf_real_d").replace("{v}", money2(orcCatReal(c) * (+c.horas_dia || 8))).replace("{q}", nFmt(+c.prod_dia)).replace("{u}", escH(c.prod_unid || "")).replace("{c}", money2(orcCatReal(c) * (+c.horas_dia || 8) / +c.prod_dia));
      return t; }
    return "";
  }
  function orcCatLer() {
    const c = orcCatEd, val = id => $("orc-cf-" + id) ? $("orc-cf-" + id).value.trim() : null, nm = id => { const x = val(id); return x === "" || x == null || isNaN(+x) ? null : +x; };
    c.nome = val("nome") || "";
    if (c.tipo === "equipe") { c.vinculo = val("vinc") || c.vinculo; c.horas_dia = nm("hd"); c.prod_dia = nm("prod"); c.prod_unid = val("pu") || null; c.extra_pct = c.vinculo === "w2" ? (nm("extra") || 0) : 0; c.unidade = "hr";
      const dia = nm("dia"); c.custo = dia != null && dia > 0 ? r4(dia / (c.horas_dia || 8)) : nm("custo"); }
    else { c.categoria = val("cat") || null; c.unidade = val("un") || null; c.custo = nm("custo"); }
    if (c.tipo === "material") { c.compra_preco = nm("cp"); c.compra_qtd = nm("cq"); c.perda_pct = nm("perda") || 0; c.fornecedor = val("forn") || null;
      if (c.compra_preco != null && c.compra_qtd > 0) c.custo = r4(c.compra_preco / c.compra_qtd); }
    return c;
  }
  function orcCatLive() {
    const c = orcCatLer();
    if (c.tipo === "material" && c.compra_preco != null && c.compra_qtd > 0 && document.activeElement !== $("orc-cf-custo")) $("orc-cf-custo").value = c.custo;
    if (c.tipo === "equipe" && $("orc-cf-dia").value !== "" && document.activeElement !== $("orc-cf-custo")) $("orc-cf-custo").value = c.custo == null ? "" : c.custo;
    $("orc-cf-real").innerHTML = orcCatRealTxt(c);
  }
  async function orcCatSalvar() {
    const c = orcCatLer(); orcCatErro = "";
    if (!c.nome) { orcCatErro = T("orc_cf_e_nome"); return false; }
    if (!(c.custo > 0)) { orcCatErro = T("orc_cf_e_custo"); return false; }
    const row = { cliente_email: folder, tipo: c.tipo, nome: c.nome.slice(0, 160), categoria: c.categoria || null, unidade: c.unidade || null, custo: r4(c.custo),
      perda_pct: Math.min(100, Math.max(0, +c.perda_pct || 0)), compra_preco: c.compra_preco, compra_qtd: c.compra_qtd > 0 ? c.compra_qtd : null, fornecedor: c.fornecedor || null,
      vinculo: c.tipo === "equipe" ? c.vinculo || "1099" : null, extra_pct: Math.min(200, Math.max(0, +c.extra_pct || 0)), horas_dia: c.horas_dia > 0 ? Math.min(24, c.horas_dia) : null,
      prod_dia: c.prod_dia > 0 ? c.prod_dia : null, prod_unid: c.prod_dia > 0 ? (c.prod_unid || null) : null, exemplo: false, atualizado_em: hojeISO() };
    let r; try { r = c.id ? await sb.from("orc_catalogo").update(row).eq("id", c.id).select().single() : await sb.from("orc_catalogo").insert(row).select().single(); } catch (x) { r = { error: x }; }
    if (r.error || !r.data) { orcCatErro = T("orc_e_salvar"); return false; }
    const i = orc.cat.findIndex(x => x.id === r.data.id); if (i >= 0) orc.cat[i] = r.data; else orc.cat.push(r.data);
    orc.cat.sort((a, b) => a.nome.localeCompare(b.nome));
    return true;
  }
  async function orcExemplo(k) {   // coloca os exemplos do setor no catálogo (sem repetir nomes) + um modelo de obra
    const ex = ORC_EX[k], tem = new Set(orc.cat.map(c => c.tipo + "|" + c.nome.toLowerCase()));
    const rows = ex.itens.filter(x => !tem.has(x.tipo + "|" + x.nome.toLowerCase())).map(x => { const { no_modelo, ...r } = x;
      return { cliente_email: folder, categoria: null, unidade: x.tipo === "equipe" ? "hr" : null, perda_pct: 0, extra_pct: 0, ...r, exemplo: true, atualizado_em: hojeISO() }; });
    if (rows.length) { const r = await sb.from("orc_catalogo").insert(rows).select(); if (r.error) { orcCatErro = T("orc_e_salvar"); return; } orc.cat.push(...(r.data || [])); }
    orc.cat.sort((a, b) => a.nome.localeCompare(b.nome));
    if (!orc.mod.some(m => m.nome === ex.modelo)) {
      const o = { area: ex.area, area_unid: ex.unid };
      const itens = ex.itens.filter(x => !x.no_modelo).map(x => orc.cat.find(c => c.tipo === x.tipo && c.nome.toLowerCase() === x.nome.toLowerCase())).filter(Boolean).map(c => orcItemDoCat(c, o));
      const dados = { obra: ex.obra, area: ex.area, area_unid: ex.unid, itens, margem_pct: 25, margens_grupo: {}, deposito_pct: 30, validade_dias: 30, imposto_pct: 0, prazo_obra: "", observacoes: "" };
      const r = await sb.from("orc_modelos").insert({ cliente_email: folder, nome: ex.modelo, dados }).select().single();
      if (!r.error && r.data) orc.mod.push(r.data);
    }
    orcMsg = T("orc_ex_ok");
  }
  function orcEscolheHtml() {
    return `<div class="inv-wrap"><div class="pcard inv-card"><h2>${T("orc_mod_escolha")}</h2><div class="orc-mods">
      <button type="button" class="orc-mod-b" data-orc-mod-usar=""><span>📄</span><b>${T("orc_mod_zero")}</b><small>${T("orc_mod_zero_d")}</small></button>`
      + orc.mod.map(m => `<button type="button" class="orc-mod-b" data-orc-mod-usar="${m.id}"><span>📐</span><b>${escH(m.nome)}</b><small>${(m.dados.itens || []).length === 1 ? T("orc_1item") : T("orc_nitens").replace("{n}", (m.dados.itens || []).length)}${m.dados.area_unid ? " · " + T("orc_por_u").replace("{u}", escH(m.dados.area_unid)) : ""}</small></button>`).join("")
      + `</div><button type="button" class="orc-voltar" id="orc-mod-voltar">← ${T("orc_voltar")}</button></div></div>`;
  }
  async function orcModeloSalvar(nome) {
    const o = orcLer(); orcErro = "";
    if (!nome) { orcErro = T("orc_mod_e_nome"); return false; }
    const dados = { obra: o.obra, area: o.area, area_unid: o.area_unid, margem_pct: o.margem_pct, margens_grupo: o.margens_grupo || {}, desconto: 0, imposto_pct: o.imposto_pct,
      deposito_pct: o.deposito_pct, validade_dias: o.validade_dias, prazo_obra: o.prazo_obra, observacoes: o.observacoes,
      itens: o.itens.filter(x => x.descricao).map(x => ({ cat_id: x.cat_id, descricao: x.descricao, detalhe: x.detalhe || "", tipo: x.tipo, qtd: +x.qtd || 1, unidade: x.unidade || "", custo: r4(x.custo), margem: orcVazio(x.margem) ? "" : +x.margem, por_area: !!x.por_area })) };
    if (!dados.itens.length) { orcErro = T("orc_e_itens"); return false; }
    const ex = orc.mod.find(m => m.nome.toLowerCase() === nome.toLowerCase());
    let r; try { r = ex ? await sb.from("orc_modelos").update({ dados }).eq("id", ex.id).select().single() : await sb.from("orc_modelos").insert({ cliente_email: folder, nome: nome.slice(0, 120), dados }).select().single(); } catch (x) { r = { error: x }; }
    if (r.error || !r.data) { orcErro = T("orc_e_salvar"); return false; }
    if (ex) Object.assign(ex, r.data); else orc.mod.push(r.data);
    return true;
  }
  function orcDoModelo(m) {   // novo orçamento a partir do modelo; o custo vem do catálogo de hoje
    const d = m.dados || {}, n = orcNovo();
    const o = { ...n, obra: d.obra || "", area: d.area == null ? null : d.area, area_unid: d.area_unid || "", margem_pct: d.margem_pct == null ? n.margem_pct : d.margem_pct,
      margens_grupo: { ...(d.margens_grupo || {}) }, imposto_pct: d.imposto_pct || 0, deposito_pct: d.deposito_pct || 0, validade_dias: d.validade_dias || 30, prazo_obra: d.prazo_obra || "", observacoes: d.observacoes || "" };
    o.itens = (d.itens || []).map(x => { const cat = x.cat_id && orc.cat.find(c => c.id === x.cat_id); return { ...x, custo: cat ? orcCatReal(cat) : x.custo }; });
    orcAreaAplicar(o);
    return o;
  }
  function orcAvisar(assunto, msg) {
    const chave = (typeof WEB3FORMS_KEY !== "undefined") ? WEB3FORMS_KEY : ""; if (!chave) return;
    const nome = perfil.nome || folder;
    fetch("https://api.web3forms.com/submit", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ access_key: chave, from_name: "Aurea portal", subject: `${nome} ✧ ${assunto}`, message: `${nome} (${folder})\n\n${msg}` }) }).catch(() => {});
  }
  $("p-orc").addEventListener("input", e => {
    const t = e.target;
    if (t.id && t.id.startsWith("orc-cf-") && orcCatEd) { if (t.id === "orc-cf-nome" && (!e.inputType || e.inputType === "insertReplacementText") && orcTermoAplicar()) return; orcCatLive(); return; }
    if (t.dataset.orcIt != null) {
      const it = orcEd.itens[+t.dataset.orcIt]; it[t.dataset.k] = t.value;
      if (t.dataset.k === "qtd" && it.por_area) { it.por_area = false; const b = document.querySelector(`[data-orc-area="${t.dataset.orcIt}"]`); if (b) { b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); } }
    }
    if (orcEd && (t.id === "orc-area" || t.id === "orc-area-u")) { orcLer(); orcAreaAplicar(orcEd); }
    if (orcEd && (t.dataset.orcIt != null || ["orc-m", "orc-desc", "orc-tax", "orc-dep", "orc-area", "orc-area-u"].includes(t.id) || (t.id || "").startsWith("orc-mg-"))) orcRecalc();
  });
  $("p-orc").addEventListener("change", async e => {
    const t = e.target;
    if (t.id === "orc-cf-nome" && orcCatEd) { orcTermoAplicar(); return; }
    if (t.id === "orc-cf-vinc" && orcCatEd) { orcCatLer(); if (orcCatEd.vinculo === "w2" && !(+orcCatEd.extra_pct)) orcCatEd.extra_pct = 15; renderOrc(); return; }
    if (!orcEd) return;
    if (t.id === "orc-foto-in") {
      const f = t.files[0]; if (!f || !orcPode()) return;
      if (!/^image\/(jpeg|png)$/.test(f.type) && !/\.(jpe?g|png)$/i.test(f.name)) { orcErro = T("orc_e_foto"); orcRedesenha(); return; }
      orcLer(); orcEnviandoFoto = true; orcRedesenha();
      const blob = await orcReduzir(f), nome = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
      const path = `${folder}/recibos/orcamentos/${nome}.jpg`;
      const up = await sb.storage.from(BUCKET).upload(path, blob, { upsert: false, contentType: "image/jpeg", cacheControl: "3600" });
      orcEnviandoFoto = false;
      if (up.error) orcErro = T("orc_e_foto_up"); else { orcEd.fotos = [...(orcEd.fotos || []), path]; if (orcEd.fotos.length === 1) orcEd.foto_no_pdf = true; orcErro = ""; }
      orcRedesenha(); return;
    }
    if (t.id === "orc-cli") { $("orc-outro").hidden = !!t.value; return; }
    if (t.id === "orc-pick") {   // escolheu do catálogo: entra com o custo real e a quantidade sugerida
      const cat = orc.cat.find(c => c.id === t.value); if (!cat) return;
      orcLer(); orcEd.itens.push(orcItemDoCat(cat, orcEd)); orcRedesenha();
      const l = document.querySelectorAll('[data-k="qtd"]'); if (l.length) l[l.length - 1].focus(); return;
    }
    if (t.dataset.orcIt != null && t.dataset.k === "descricao") {   // digitou o nome de um item do catálogo: completa tudo
      const cat = orc.cat.find(x => x.nome.toLowerCase() === t.value.trim().toLowerCase()), i = +t.dataset.orcIt, it = orcEd.itens[i];
      if (cat && !it.cat_id && (it.custo === "" || it.custo == null || +it.custo === 0)) { orcLer(); orcEd.itens[i] = { ...orcItemDoCat(cat, orcEd), detalhe: it.detalhe || "" }; orcRedesenha(); }
    }
  });
  $("p-orc").addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.orcF) { orcFiltro = b.dataset.orcF; renderOrc(); return; }
    if (b.dataset.orcAba) { orcAba = b.dataset.orcAba; orcEscolhe = false; orcCatEd = null; orcCatErro = ""; orcMsg = ""; renderOrc(); return; }
    if (b.dataset.orcAbrir) { const o = orc.lista.find(x => x.id === b.dataset.orcAbrir); orcEd = { ...o, fotos: o.fotos || [], itens: (o.itens || []).map(x => ({ ...x, margem: x.margem == null ? "" : x.margem })) }; orcModo = "resumo"; orcMsg = orcErro = ""; orcInvEscolha = false; renderOrc(); window.scrollTo({ top: 0 }); return; }
    if (b.id === "orc-voltar") { orcEd = null; orcModNome = null; orcMsg = orcErro = ""; renderOrc(); window.scrollTo({ top: 0 }); return; }
    if (b.id === "orc-teste-nao") { orcConfirma = false; orcErro = ""; renderOrc(); return; }
    if (b.id === "orc-pdf") { orcPdf(); return; }
    if (b.id === "orc-share") {
      const txt = orcTextoShare();
      if (navigator.share) { try { await navigator.share({ title: `Estimate #${orcEd.numero}`, text: txt }); } catch (x) { /* cancelado */ } return; }
      try { await navigator.clipboard.writeText(txt); orcMsg = T("orc_share_copiado"); } catch (x) { orcMsg = T("orc_share_pdf"); }
      renderOrc(); return;
    }
    if (somenteLeitura()) return;
    if (b.id === "orc-teste") { orcConfirma = true; orcErro = ""; renderOrc(); return; }
    if (b.id === "orc-teste-ok") {
      b.disabled = true; b.textContent = T("inv_form_enviando");
      let r; try { r = await sb.rpc("orc_ativar_teste"); } catch (x) { r = { error: x }; }
      if (r.error || !r.data) { orcErro = T(/ja_usado/.test(String((r.error && r.error.message) || "")) ? "inv_teste_usado" : "inv_e"); renderOrc(); return; }
      orcConfirma = false; orcAvisar("Ativou o teste de orçamentos (30 dias)", `Ativou no portal o teste grátis de 30 dias da aba Orçamentos (ferramenta que o cliente usa sozinho).\nTeste até: ${r.data}`);
      await loadOrc(); orc.testeAte = orc.testeAte || r.data; orcMsg = T("orc_teste_feito").replace("{d}", dataLonga(r.data)); renderOrc(); return;
    }
    if (!orcValendo()) return;
    if (b.id === "orc-novo" && orc.mod.length && !orcEscolhe) { orcEscolhe = true; orcMsg = orcErro = ""; renderOrc(); window.scrollTo({ top: 0 }); return; }
    if (b.id === "orc-novo" || b.dataset.orcModUsar != null) {
      const m = b.dataset.orcModUsar && orc.mod.find(x => x.id === b.dataset.orcModUsar);
      orcModo = "editar"; orcEd = m ? orcDoModelo(m) : orcNovo(); orcEscolhe = false; orcAba = "orc"; orcModNome = null; orcMsg = orcErro = ""; renderOrc(); window.scrollTo({ top: 0 });
      setTimeout(() => $(m ? "orc-area" : "orc-cli") && $(m ? "orc-area" : "orc-cli").focus(), 200); return;
    }
    if (b.id === "orc-mod-voltar") { orcEscolhe = false; renderOrc(); return; }
    if (b.id === "orc-retomar") { orcEd = orcPausado; orcPausado = null; orcAba = "orc"; orcCatEd = null; orcEd.itens.forEach(it => { if (it.cat_id && !orc.cat.some(c => c.id === it.cat_id)) delete it.cat_id; }); renderOrc(); window.scrollTo({ top: 0 }); return; }
    if (b.dataset.orcEx) { b.disabled = true; orcCatErro = ""; await orcExemplo(b.dataset.orcEx); renderOrc(); return; }
    if (b.dataset.orcCatNovo) { orcCatEd = { tipo: b.dataset.orcCatNovo, nome: "", vinculo: b.dataset.orcCatNovo === "equipe" ? "1099" : null, perda_pct: 0, extra_pct: 0, horas_dia: 8 }; orcCatErro = ""; renderOrc(); setTimeout(() => $("orc-cf-nome") && $("orc-cf-nome").focus(), 50); return; }
    if (b.dataset.orcCatEd) { const c = orc.cat.find(x => x.id === b.dataset.orcCatEd); orcCatEd = { ...c }; orcCatErro = ""; renderOrc(); return; }
    if (b.id === "orc-cf-cancelar") { orcCatEd = null; orcCatErro = ""; renderOrc(); return; }
    if (b.id === "orc-cf-salvar") { b.disabled = true; const ok = await orcCatSalvar(); if (ok) { orcMsg = T("orc_cf_ok"); orcCatEd = null; } renderOrc(); return; }
    if (b.id === "orc-cf-del") {
      if (!orcCatEd._conf) { orcCatLer(); orcCatEd._conf = true; renderOrc(); return; }
      const r = await sb.from("orc_catalogo").delete().eq("id", orcCatEd.id);
      if (!r.error) { orc.cat = orc.cat.filter(x => x.id !== orcCatEd.id); orcCatEd = null; orcMsg = T("orc_cf_del_ok"); } else orcCatErro = T("orc_e_salvar");
      renderOrc(); return;
    }
    if (b.dataset.orcModDel) {
      if (orcModDel !== b.dataset.orcModDel) { orcModDel = b.dataset.orcModDel; renderOrc(); return; }
      const r = await sb.from("orc_modelos").delete().eq("id", orcModDel);
      if (!r.error) { orc.mod = orc.mod.filter(x => x.id !== orcModDel); orcMsg = T("orc_mod_del_ok"); }
      orcModDel = null; renderOrc(); return;
    }
    if (!orcEd) return;
    if (b.id === "orc-ir-custos") { orcLer(); orcPausado = orcEd; orcEd = null; orcAba = "custos"; renderOrc(); window.scrollTo({ top: 0 }); return; }
    if (b.dataset.orcUsar != null) { orcLer(); const it = orcEd.itens[+b.dataset.orcUsar], h = orcHorasSug(orc.cat.find(c => c.id === it.cat_id), orcEd); if (h != null) { it.qtd = h; it.por_area = true; } orcRedesenha(); return; }
    if (b.dataset.orcArea != null) {
      orcLer(); const it = orcEd.itens[+b.dataset.orcArea]; it.por_area = !it.por_area;
      if (it.por_area && !(+orcEd.area > 0)) orcErro = T("orc_area_falta"); else { orcErro = ""; orcAreaAplicar(orcEd); }
      orcRedesenha(); return;
    }
    if (b.id === "orc-mod-salvar") { orcLer(); orcModNome = orcEd.obra || ""; orcRedesenha(); setTimeout(() => $("orc-mod-nome") && $("orc-mod-nome").focus(), 50); return; }
    if (b.id === "orc-mod-nao") { orcLer(); orcModNome = null; orcRedesenha(); return; }
    if (b.id === "orc-mod-ok") { const nome = $("orc-mod-nome").value.trim(); b.disabled = true; const ok = await orcModeloSalvar(nome); if (ok) { orcModNome = null; orcMsg = T("orc_mod_ok_msg").replace("{n}", nome); } else orcModNome = nome; orcRedesenha(); return; }
    if (b.id === "orc-editar") { orcModo = "editar"; orcMsg = orcErro = ""; renderOrc(); window.scrollTo({ top: 0 }); return; }
    if (b.id === "orc-cancelar") { const o = orc.lista.find(x => x.id === orcEd.id); orcEd = { ...o, fotos: o.fotos || [], itens: (o.itens || []).map(x => ({ ...x, margem: x.margem == null ? "" : x.margem })) }; orcModo = "resumo"; orcErro = ""; renderOrc(); window.scrollTo({ top: 0 }); return; }
    if (b.dataset.orcFotoRm != null) { orcLer(); orcEd.fotos.splice(+b.dataset.orcFotoRm, 1); if (!orcEd.fotos.length) orcEd.foto_no_pdf = false; orcRedesenha(); return; }
    if (b.id === "orc-add") { orcLer(); orcEd.itens.push(orcItemLivre()); orcRedesenha(); const l = document.querySelectorAll('[data-k="descricao"]'); l[l.length - 1].focus(); return; }
    if (b.dataset.orcRm != null) { orcLer(); orcEd.itens.splice(+b.dataset.orcRm, 1); orcRedesenha(); return; }
    if (b.dataset.orcFav != null) {   // item livre → entra no catálogo ("Meus custos")
      orcLer(); const it = orcEd.itens[+b.dataset.orcFav], d = String(it.descricao || "").trim(); if (!d || !(+it.custo > 0)) { orcErro = T("orc_fav_e"); orcRedesenha(); return; }
      const tp = it.tipo === "material" ? "material" : it.tipo === "mao_de_obra" ? "equipe" : "outro";
      const row = { cliente_email: folder, tipo: tp, nome: d.slice(0, 160), unidade: tp === "equipe" ? "hr" : (String(it.unidade || "").slice(0, 20) || null), custo: r4(it.custo),
        categoria: it.tipo === "subcontratado" ? "Subcontractor" : null, vinculo: tp === "equipe" ? "1099" : null, atualizado_em: hojeISO() };
      const ex = orc.cat.find(x => x.tipo === tp && x.nome.toLowerCase() === d.toLowerCase());
      const r = ex ? await sb.from("orc_catalogo").update({ custo: row.custo, atualizado_em: row.atualizado_em }).eq("id", ex.id).select().single() : await sb.from("orc_catalogo").insert(row).select().single();
      if (!r.error && r.data) { if (ex) Object.assign(ex, r.data); else orc.cat.push(r.data); it.cat_id = r.data.id; orcErro = ""; orcMsg = T("orc_fav_ok"); } else orcErro = T("orc_e_salvar");
      orcRedesenha(); return;
    }
    if (b.id === "orc-salvar") { b.disabled = true; const ok = await orcSalvar(); orcMsg = ok ? T("orc_salvo").replace("{n}", orcEd.numero) : ""; if (ok) orcModo = "resumo"; renderOrc(); window.scrollTo({ top: 0 }); return; }
    if (b.dataset.orcSt) {
      const st = b.dataset.orcSt, extra = { status: st };
      if (st === "enviado") { extra.enviado_em = orcEd.enviado_em && orcEd.status !== "rascunho" ? orcEd.enviado_em : hojeISO(); extra.decidido_em = null; }
      if (["aprovado", "recusado"].includes(st)) extra.decidido_em = hojeISO();
      b.disabled = true; const ok = await orcSalvar(extra); orcMsg = ok ? T("orc_st_ok_" + st) : ""; renderOrc(); return;
    }
    if (b.id === "orc-dup") {
      orcLer(); const n = orcNovo();
      orcEd = { ...n, cliente_id: orcEd.cliente_id, final_nome: orcEd.final_nome, final_email: orcEd.final_email, final_endereco: orcEd.final_endereco, obra: orcEd.obra + " (copy)",
        itens: orcEd.itens.map(x => ({ ...x })), margem_pct: orcEd.margem_pct, desconto: orcEd.desconto, imposto_pct: orcEd.imposto_pct, deposito_pct: orcEd.deposito_pct,
        area: orcEd.area, area_unid: orcEd.area_unid, margens_grupo: { ...(orcEd.margens_grupo || {}) },
        validade_dias: orcEd.validade_dias, prazo_obra: orcEd.prazo_obra, observacoes: orcEd.observacoes };
      orcEd.fotos = []; orcModo = "editar"; orcMsg = T("orc_dup_ok"); renderOrc(); window.scrollTo({ top: 0 }); return;
    }
    if (b.id === "orc-del") {
      if (!b.dataset.conf) { b.dataset.conf = "1"; b.textContent = T("orc_del_conf"); return; }
      const r = await sb.from("orc_orcamentos").delete().eq("id", orcEd.id);
      if (!r.error) { orc.lista = orc.lista.filter(x => x.id !== orcEd.id); orcEd = null; orcMsg = T("orc_del_ok"); }
      renderOrc(); return;
    }
    if (b.id === "orc-inv") { orcInvEscolha = true; renderOrc(); return; }
    if (b.id === "orc-inv-nao") { orcInvEscolha = false; renderOrc(); return; }
    if (b.dataset.orcInv) {   // orçamento aprovado → pedido na aba Invoices (a Aurea emite pelo QuickBooks)
      const o = orcLer(), c = orcContas(o), dep = b.dataset.orcInv === "deposito";
      if (!o.cliente_id && !/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(o.final_email || "")) { orcErro = T("orc_e_inv_email"); renderOrc(); return; }
      const itens = dep ? [{ descricao: `Deposit (${+o.deposito_pct}%) – Estimate #${o.numero} – ${o.obra}`.slice(0, 300), qtd: 1, valor: c.deposito }]
        : c.linhas.filter(x => x.descricao).map(x => ({ descricao: x.descricao.slice(0, 300), qtd: +x.qtd, valor: x.preco }));
      const obs = `Do orçamento #${o.numero} (${o.obra}).` + (!dep && c.desconto ? ` Desconto de ${money2(c.desconto)}.` : "") + (!dep && c.imposto ? ` Sales tax de ${+o.imposto_pct}% (${money2(c.imposto)}).` : "") + ` Total do orçamento: ${money2(c.total)}.`;
      b.disabled = true;
      let r; try { r = await sb.rpc("inv_pedir", { p_cliente_id: o.cliente_id || null, p_cliente_novo: o.cliente_id ? null : { nome: o.final_nome, email: o.final_email, endereco: o.final_endereco || "" },
        p_itens: itens, p_data_servico: null, p_vencimento: "padrao", p_mensagem: `Estimate #${o.numero} – ${o.obra}`, p_obs: obs }); } catch (x) { r = { error: x }; }
      if (r.error || !r.data || !r.data.length) { orcErro = T("inv_e"); renderOrc(); return; }
      await orcSalvar({ inv_pedido_id: r.data[0].id });
      const tot = dep ? c.deposito : itens.reduce((t, x) => t + r2(x.qtd * x.valor), 0);
      const ped = { id: r.data[0].id, criado_em: new Date().toISOString(), cliente_id: o.cliente_id, cliente_novo: o.cliente_id ? null : { nome: o.final_nome, email: o.final_email }, status: "novo", prazo: r.data[0].prazo, total: tot, itens };
      inv.pedidos.unshift(ped); invAvisarAurea(ped, o.final_nome);
      orcInvEscolha = false; orcMsg = T("orc_inv_ok").replace("{d}", dataLonga(r.data[0].prazo)); renderOrc(); window.scrollTo({ top: 0 }); return;
    }
  });

  async function loadInd() {
    parceiro = null; indicacoes = [];
    try {
      if (somenteLeitura()) {   // admin vendo a conta do cliente: lê direto (RLS de admin)
        let p = await sb.from("parceiros").select("slug,nome,empresa,regra").eq("email", folder).eq("ativo", true);
        if (p.error) p = await sb.from("parceiros").select("slug,nome,empresa").eq("email", folder).eq("ativo", true);   // antes do SQL de Natal
        if (!p.error && p.data && p.data.length) {
          parceiro = p.data[0];
          const q = () => sb.from("indicacoes").select(IND_COLS2).in("parceiro_slug", p.data.map(x => x.slug)).order("criado_em", { ascending: false });
          let r = await q();
          if (r.error) r = await sb.from("indicacoes").select(IND_COLS).in("parceiro_slug", p.data.map(x => x.slug)).order("criado_em", { ascending: false });
          if (!r.error) indicacoes = r.data || [];
        }
      } else {
        const p = await sb.rpc("meu_parceiro");
        if (!p.error && p.data && p.data.length) {
          parceiro = p.data[0];
          const r = await sb.rpc("minhas_indicacoes");
          if (!r.error) indicacoes = r.data || [];
        }
      }
    } catch (e) { /* programa ainda não instalado */ }
    $("nav-ind").hidden = !parceiro && !ntTem();
  }
  // Link curto aureafi.com/indicacao/<slug>/ (cada parceiro tem a pasta indicacao/<slug>/index.html no site)
  // Regra do parceiro: "credito" (5% / 15% na fatura, só a PTX) ou "natal" (meses de preço fundador, depois de aderir ao presente)
  const indRegra = () => (parceiro && parceiro.regra) || "credito";
  const indNatal = () => indRegra() === "natal" && !!(natal && natal.aderiu_em);
  // O presente vale para UMA indicação: depois que o primeiro indicado de Natal vira cliente, o link e a regra voltam ao normal (contrato)
  const ntUsado = () => indNatal() && !!ntPrimeiro();
  const ntLink = slug => `https://aureafi.com/indicacao.html?ref=${encodeURIComponent(slug)}&c=natal`;
  const indUrl = () => !parceiro ? "" : indNatal() && !ntUsado() ? ntLink(parceiro.slug) : `https://aureafi.com/indicacao/${encodeURIComponent(parceiro.slug)}/`;
  // Campanha de Natal: o primeiro indicado pelo link de Natal que virou cliente (ou que já teve meses ativos)
  const ntPrimeiro = () => indicacoes.filter(i => i.campanha === "natal" && (i.status === "ativa" || +i.meses_ativos > 0))
    .sort((a, b) => String(a.data_fechamento || a.criado_em || "").localeCompare(String(b.data_fechamento || b.criado_em || "")))[0] || null;
  const ntExt = i => Math.min((+i.meses_ativos || 0) * 2, 24);
  function renderInd() {
    ntSync();
    $("ind-c1").hidden = $("ind-c2").hidden = !parceiro;
    if (!parceiro) { $("ind-natal").hidden = true; $("ind-adm").hidden = !somenteLeitura(); return; }
    $("ind-adm").hidden = !somenteLeitura();
    const regra = indRegra(), emNatal = indNatal(), ntUs = ntUsado();
    $("ind-help").textContent = regra === "credito" ? T("ind_help") : emNatal && !ntUs ? T("ind_help_natal")
      : ntUs ? T("ind_help_pos") : T("ind_help_sem") + (natal && ntNoAr() ? T("ind_help_gift") : "");
    const u = indUrl();
    $("ind-url").value = u;
    $("ind-wa").href = "https://wa.me/?text=" + encodeURIComponent(T(emNatal && !ntUs ? "nt_wa_msg" : "ind_wa_msg").replace("{u}", u));
    // Cartão do presente de Natal: meses ativos do indicado e meses extras de preço fundador
    const prim = emNatal ? ntPrimeiro() : null, nc = $("ind-natal");
    nc.hidden = !emNatal;
    if (emNatal) {
      let h = `<h2>${T("nt_ind_t")}</h2>`;
      if (!prim) h += `<p class="ind-help">${T("nt_ind_wait")}</p>`;
      else {
        const m = +prim.meses_ativos || 0, ext = ntExt(prim);
        h += `<p class="ind-help">${T("nt_ind_cli").replace("{n}", escH(prim.nome))}</p><div class="nt-ext"><span><b>${m}</b>${T("nt_ind_ativo")}</span><span><b>${ext}</b>${T("nt_ind_ext")}</span>`
          + (natal.fundador_ate ? `<span><b>${ntMes(natal.fundador_ate)}</b>${T("nt_ind_ini_d")}</span>` : "") + `</div>`
          + (ext >= 24 ? `<p class="nt-max">${T("nt_ind_max")}</p>` : prim.status !== "ativa" ? `<p class="ind-help" style="margin:12px 0 0">${T("nt_ind_cancel")}</p>` : "");
      }
      nc.innerHTML = h;
    }
    $("ind-ok").hidden = true;
    // Crédito: ganho no mês em que o indicado fecha; usado na fatura do mês seguinte (zera todo mês).
    // Se o painel tiver a data em que o crédito foi aplicado, vale essa data.
    const mesHoje = hojeISO().slice(0, 7);
    const proxMes = m => { let [y, mm] = m.split("-").map(Number); mm++; if (mm > 12) { mm = 1; y++; } return `${y}-${String(mm).padStart(2, "0")}`; };
    const nomeMes = m => { const [y, mm] = m.split("-").map(Number); return new Date(y, mm - 1, 1).toLocaleDateString(locale(), { month: "long", year: "numeric" }); };
    const mesCurto = m => { const [y, mm] = m.split("-").map(Number); return new Date(y, mm - 1, 1).toLocaleDateString(locale(), { month: "short", year: "numeric" }).replace(".", "").replace(" de ", "/"); };
    const credito = i => {
      if (i.status !== "ativa" || i.credito_valor == null) return null;
      const ganho = (i.data_fechamento || i.credito_aplicado_em || i.criado_em || "").slice(0, 7);
      const uso = i.credito_aplicado_em ? i.credito_aplicado_em.slice(0, 7) : proxMes(ganho);
      return { valor: +i.credito_valor, ganho, uso, usado: !!i.credito_aplicado_em || uso <= mesHoje };
    };
    const n = indicacoes.length, at = indicacoes.filter(i => i.status === "ativa"), cs = indicacoes.map(credito).filter(Boolean);
    const prox = cs.filter(c => !c.usado).reduce((a, c) => a + c.valor, 0), usado = cs.filter(c => c.usado).reduce((a, c) => a + c.valor, 0);
    $("ind-sum").innerHTML = n ? `<span><b>${n}</b>${T(n === 1 ? "ind_n1" : "ind_n")}</span><span><b>${at.length}</b>${T(at.length === 1 ? "ind_at1" : "ind_at")}</span>`
      + (regra === "credito" || cs.length ? `<span class="next"><b>${money2(prox)}</b>${T("ind_cr")}</span>` + (usado ? `<span class="used"><b>${money2(usado)}</b>${T("ind_used")}</span>` : "") : "") : "";
    // Crédito por mês: o mês atual em destaque, os anteriores em cinza (já usados)
    const meses = {};
    cs.forEach(c => { const m = meses[c.ganho] || (meses[c.ganho] = { valor: 0, uso: c.uso, usado: true }); m.valor += c.valor; m.usado = m.usado && c.usado; });
    const ks = Object.keys(meses).sort().reverse();
    $("ind-hist").hidden = !ks.length;
    $("ind-meses").innerHTML = ks.map(k => { const m = meses[k];
      return `<div class="ind-mes${m.usado ? " used" : ""}"><b>${nomeMes(k)} · ${money2(m.valor)}</b><span>${T(m.usado ? "ind_m_used" : "ind_m_next").replace("{m}", nomeMes(m.uso))}</span></div>`; }).join("");
    $("ind-empty").hidden = !!n;
    const serv = { bookkeeping: "ind_bk", auditoria: "ind_au", tax: "ind_tx" };
    $("ind-list").innerHTML = indicacoes.map(i => {
      const d = (i.criado_em || "").slice(0, 10), st = ["pendente", "ativa", "perdida"].includes(i.status) ? i.status : "pendente";
      const sv = i.status === "ativa" && serv[i.servico_fechado] ? " · " + T(serv[i.servico_fechado]) : "";
      const c = credito(i);
      const cr = c ? `${money2(c.valor)}<small>${c.usado ? T("ind_ap").replace("{m}", mesCurto(c.uso)) : T("ind_ap_no")}</small>`
        : prim && i.id === prim.id && ntExt(i) ? `<span class="nt-m">${T("nt_meses").replace("{n}", ntExt(i))}</span><small>${T("nt_meses_d")}</small>` : "";
      return `<div class="ind-row"><div><b>${escH(i.nome)}</b><small>${d ? T("ind_on").replace("{d}", dataCurta(d)) : ""}${sv}</small></div>
        <span class="ind-st ${st}">${T("ind_" + st)}</span><div class="ind-cr${c && c.usado ? " used" : ""}">${cr}</div></div>`;
    }).join("");
  }
  $("ind-copy").addEventListener("click", async () => {
    const u = indUrl(); if (!u) return;
    try { await navigator.clipboard.writeText(u); } catch (e) { $("ind-url").select(); try { document.execCommand("copy"); } catch (x) {} }
    $("ind-ok").hidden = false;
  });

  function pendBadge() {
    const abertas = pdAbertas(null), n = abertas.length, nb = $("nav-pend-n");
    nb.hidden = !n; nb.textContent = n;
    const al = $("pend-alert");
    al.hidden = !n || somenteLeitura();
    if (n) {
      const prazo = abertas.map(x => x.prazo).sort()[0];
      $("pend-alert-t").textContent = n === 1 ? T("pa_t1") : T("pa_tn").replace("{n}", n);
      $("pend-alert-d").textContent = " " + T("pa_d").replace("{d}", dataLonga(prazo));
    }
  }

  function renderPend() {
    const meses = pdMeses(), ro = somenteLeitura();
    $("pend-adm").hidden = !ro;
    $("pd-empty").hidden = !!meses.length;
    $("pd-head").hidden = !meses.length;
    $("pd-months").hidden = meses.length < 2;
    if (!meses.length) { $("pd-list").innerHTML = ""; return; }
    $("pd-months").innerHTML = meses.map(m => { const a = pdAbertas(m).length; return `<button type="button" data-pdmes="${m}" class="${m === pdMes ? "on" : ""}">${mTitle(m)}${a ? `<i>${a}</i>` : ""}</button>`; }).join("");

    const itens = duv.filter(x => x.mes === pdMes);
    const total = itens.length, feitas = itens.filter(pdResolvida).length, faltam = total - feitas;
    // mês encerrado só quando o prazo de todas passou (pergunta lançada pela Aurea não encerra o prazo)
    const abertas = itens.filter(x => !pdFechada(x) && !pdRespondida(x)), vencido = itens.every(pdVencida);
    // prazo do topo: o mais próximo entre as que faltam; sem nenhuma faltando, o último do mês
    const prazo = (abertas.length ? abertas.map(x => x.prazo).sort()[0] : itens.map(x => x.prazo).sort().slice(-1)[0]);
    pdVariosPrazos = new Set(itens.filter(x => !pdFechada(x)).map(x => x.prazo)).size > 1;
    $("pd-count").textContent = (faltam === 0 || vencido ? T("pd_answered").replace("{a}", feitas) : T("pd_left").replace("{a}", faltam)).replace("{n}", total);
    $("pd-prazo").textContent = "· " + T(vencido ? "pd_prazo_fim" : "pd_prazo").replace("{d}", dataLonga(prazo));
    $("pd-bar").style.width = (total ? Math.round(feitas / total * 100) : 0) + "%";
    $("pd-done").hidden = !(faltam === 0 || vencido);
    // outros meses com pergunta sem resposta: não dizer "não tem mais nada"
    const outros = (faltam === 0 || vencido) ? meses.filter(m => m !== pdMes && pdAbertas(m).length) : [];
    $("pd-done").textContent = vencido ? T("pd_closed") : T(outros.length ? "pd_done_mes" : "pd_done");
    $("pd-more").hidden = !outros.length;
    $("pd-more").innerHTML = outros.length ? `<p>${T("pd_more_t")}</p><div>${outros.map(m => `<button type="button" data-pdmes="${m}">${mTitle(m)}<i>${pdAbertas(m).length}</i></button>`).join("")}</div>` : "";
    $("pd-help").hidden = vencido || faltam === 0 || ro;

    // sem resposta primeiro (por data); respondidas no fim, em cinza
    const ord = itens.slice().sort((a, b) => (pdResolvida(a) - pdResolvida(b)) || a.data_transacao.localeCompare(b.data_transacao));
    $("pd-list").innerHTML = ord.map(x => pdCard(x, ro)).join("");
  }

  // contador de pendências preso no topo ao rolar (fica compacto, sem a ajuda e o prazo)
  function pdFixo() {
    const h = $("pd-head"); if (!h || h.hidden || $("p-pend").hidden) return;
    const t1 = document.querySelector(".app-top h1"), t2 = document.querySelector(".app-top");
    const cab = getComputedStyle(t1).position === "sticky" ? t1 : getComputedStyle(t2).position === "sticky" ? t2 : null;
    let topo = cab ? Math.max(0, Math.round(cab.getBoundingClientRect().bottom)) : 0;
    const fio = cab && cab.querySelector(".xmas");   // pisca-pisca de Natal pendurado no título: o contador fica logo abaixo dele
    if (fio) topo = Math.max(topo, Math.round(fio.getBoundingClientRect().bottom) + 4);
    h.style.setProperty("--pdtop", topo + "px");
    h.classList.toggle("fixo", h.getBoundingClientRect().top <= topo + 1 && window.scrollY > 40);
  }
  window.addEventListener("scroll", pdFixo, { passive: true }); window.addEventListener("resize", pdFixo);
  let pdVariosPrazos = false;
  function pdCard(x, ro) {
    const fechada = pdFechada(x), resp = pdResolvida(x), editando = !!pdAberta[x.id] && !fechada && !ro;
    const opcoes = (Array.isArray(x.opcoes) ? x.opcoes : []).filter(o => o !== x.palpite);
    const respTxt = x.resposta === "confirmado" ? T("pd_yes_ans").replace("{p}", x.palpite || "") : x.resposta === "outro" ? x.resposta_texto : x.resposta;
    let corpo = "";
    // Explicação opcional junto com um botão (o texto do "Outro" já é a própria resposta)
    const nota = x.resposta && x.resposta !== "outro" ? (x.resposta_texto || "") : "";
    if (x.resposta && pdAberta[x.id] === "nota" && !fechada && !ro) {
      corpo = `<div class="pd-ans"><span>${T("pd_your")}: <b>${escH(respTxt)}</b></span></div>
        <div class="pd-other"><textarea maxlength="500" id="pdt-${x.id}" placeholder="${T("pd_note_ph")}">${escH(nota)}</textarea>
        <div class="row"><button type="button" class="sv" data-pdnotesave="${x.id}">${T("pd_save")}</button><button type="button" class="cc" data-pdcancel="${x.id}">${T("pd_cancel")}</button></div></div>`;
    } else if (x.resposta && !editando && pdAberta[x.id] !== "outro") {
      corpo = `<div class="pd-ans"><span>${T("pd_your")}: <b>${escH(respTxt)}</b></span>${!fechada && !ro ? `<button type="button" class="ed" data-pdedit="${x.id}">${T("pd_edit")}</button>` : ""}</div>`
        + (nota ? `<div class="pd-note"><small>${T("pd_note_lbl")}</small>${escH(nota)}</div>` : "")
        + (x.resposta !== "outro" && !fechada && !ro ? `<button type="button" class="pd-noteb" data-pdnote="${x.id}">${T(nota ? "pd_note_edit" : "pd_note_add")}</button>` : "");
    } else if (fechada || ro) {
      corpo = `<span class="pd-est">${T(pdLancada(x) ? "pd_lanc" : fechada ? "pd_est" : "pd_noans")}</span>`;
    } else if (pdAberta[x.id] === "outro") {
      corpo = `<div class="pd-other"><textarea maxlength="500" id="pdt-${x.id}" placeholder="${T("pd_other_ph")}">${escH(x.resposta === "outro" ? x.resposta_texto : "")}</textarea>
        <div class="row"><button type="button" class="sv" data-pdsave="${x.id}">${T("pd_save")}</button><button type="button" class="cc" data-pdcancel="${x.id}">${T("pd_cancel")}</button></div></div>`;
    } else {
      corpo = `<div class="pd-btns">
        ${x.palpite ? `<button type="button" class="yes" data-pdans="${x.id}" data-v="confirmado">${T("pd_yes")}</button>` : ""}
        ${opcoes.map(o => `<button type="button" data-pdans="${x.id}" data-v="${escH(o)}">${escH(fmtTxt(o))}</button>`).join("")}
        <button type="button" data-pdother="${x.id}">${T("pd_other")}</button>
        ${x.resposta ? `<button type="button" data-pdcancel="${x.id}">${T("pd_cancel")}</button>` : ""}</div>`;
    }
    let rec = "";
    if (x.recibo_path) rec = `<div class="pd-rec"><span class="ok">${T("pd_rec_ok")}</span> <a href="#" data-pdview="${x.id}">${T("pd_rec_view")}</a>${!fechada && !ro ? ` <button type="button" data-pdrec="${x.id}">${T("pd_rec_change")}</button>` : ""}</div>`;
    else if (!fechada && !ro && !(resp && !x.pede_recibo)) rec = `<div class="pd-rec${x.pede_recibo ? " req" : ""}"><button type="button" data-pdrec="${x.id}">${T(x.pede_recibo ? "pd_rec_req" : "pd_rec")}</button></div>`;
    const falta = x.resposta && x.pede_recibo && !x.recibo_path && !fechada ? `<p class="pd-warn">${T("pd_rec_missing")}</p>` : "";
    return `<div class="pd-card${resp ? " done" : ""}" id="pd-${x.id}">
      <div class="pd-top"><span>${dataCurta(x.data_transacao)} · ${escH(x.conta)}${pdVariosPrazos && !fechada && !resp ? `<br><b class="pd-due">${T("pd_due").replace("{d}", dataCurta(x.prazo))}</b>` : ""}</span>
        <span class="pd-val">${x.valor < 0 ? "-" : "+"}${money2(x.valor)}<small>${T(x.valor < 0 ? "pd_out" : "pd_in")}</small></span></div>
      <div class="pd-desc">${escH(fmtTxt(x.descricao))}</div>
      <p class="pd-q">${escH(fmtTxt(x.pergunta))}</p>
      ${x.palpite && !(x.resposta && (!editando || pdAberta[x.id] === "nota")) ? `<div class="pd-guess">${T("pd_guess")}: <b>${escH(fmtTxt(x.palpite))}</b></div>` : ""}
      ${corpo}${rec}${falta}<p class="pd-msg" id="pdm-${x.id}" role="status"></p>
    </div>`;
  }

  // Aviso por e-mail para a Aurea quando o cliente responde a última dúvida aberta do mês.
  // Discreto: só o cliente, o mês e a quantidade (as respostas ficam no portal). Não bloqueia nada se falhar.
  function pdAvisarAurea(mes) {
    const chave = (typeof WEB3FORMS_KEY !== "undefined") ? WEB3FORMS_KEY : "";
    if (!chave || somenteLeitura()) return;
    const itens = duv.filter(d => d.mes === mes), nome = perfil.nome || folder;
    const comRecibo = itens.filter(d => d.recibo_path).length;
    fetch("https://api.web3forms.com/submit", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        access_key: chave, from_name: "Aurea portal",
        subject: `${nome} ✧ Pendências respondidas (${mes.slice(5)}/${mes.slice(0, 4)})`,
        message: `${nome} respondeu todas as pendências abertas de ${mes} no portal.\n\n`
          + `Cliente: ${nome}\nLogin: ${folder}\nDúvidas do mês: ${itens.length} (com recibo: ${comRecibo})\n\n`
          + `Para ver as respostas: https://aureafi.com/portal.html (Ver como cliente) ou, no Mac, python3 ler_respostas.py <cliente> ${mes}`
      })
    }).catch(() => {});
  }

  async function pdSalvar(id, campos) {
    const x = duv.find(d => d.id === id); if (!x) return;
    const abertasAntes = pdAbertas(x.mes).length;
    const msg = $("pdm-" + id); if (msg) msg.textContent = T("pd_saving");
    document.querySelectorAll(`#pd-${CSS.escape(id)} button`).forEach(b => b.disabled = true);
    const { data: row, error } = await sb.from(DUV_TABLE).update(campos).eq("id", id)
      .select("id,mes,conta,data_transacao,descricao,valor,pergunta,palpite,opcoes,pede_recibo,prazo,resposta,resposta_texto,recibo_path,respondido_em,status").single();
    if (error) {
      renderPend();
      const m = $("pdm-" + id); if (m) m.textContent = /prazo|fechada/.test(error.message || "") ? T("pd_e_prazo") : T("pd_e_save");
      return false;
    }
    Object.assign(x, row); delete pdAberta[id];
    renderPend(); pendBadge();
    if (abertasAntes > 0 && pdAbertas(x.mes).length === 0) pdAvisarAurea(x.mes);
    return true;
  }

  let pdRecId = null;
  $("p-pend").addEventListener("click", async e => {
    const b = e.target.closest("button, a"); if (!b) return;
    const d = b.dataset;
    if (d.pdmes) { pdMes = d.pdmes; pdAberta = {}; renderPend(); return; }
    if (d.pdview) {
      e.preventDefault();
      const x = duv.find(z => z.id === d.pdview); if (!x || !x.recibo_path) return;
      const w = window.open("about:blank", "_blank");   // abre antes do await para o celular não bloquear
      const { data: s } = await sb.storage.from(BUCKET).createSignedUrl(x.recibo_path, 600);
      if (w) { if (s && s.signedUrl) w.location.href = s.signedUrl; else w.close(); }
      return;
    }
    if (somenteLeitura()) return;
    if (d.pdans) {   // troca a resposta e mantém a explicação que já existia (se a anterior era "Outro", o texto vira explicação)
      pdSalvar(d.pdans, { resposta: d.v }); return;
    }
    if (d.pdnote) { pdAberta[d.pdnote] = "nota"; renderPend(); const t = $("pdt-" + d.pdnote); if (t) t.focus(); return; }
    if (d.pdnotesave) {
      const t = ($("pdt-" + d.pdnotesave).value || "").trim();
      pdSalvar(d.pdnotesave, { resposta_texto: t ? t.slice(0, 500) : null }); return;
    }
    if (d.pdother) { pdAberta[d.pdother] = "outro"; renderPend(); const t = $("pdt-" + d.pdother); if (t) t.focus(); return; }
    if (d.pdedit) { pdAberta[d.pdedit] = true; renderPend(); return; }
    if (d.pdcancel) { delete pdAberta[d.pdcancel]; renderPend(); return; }
    if (d.pdsave) {
      const t = ($("pdt-" + d.pdsave).value || "").trim();
      if (!t) { $("pdt-" + d.pdsave).focus(); return; }
      pdSalvar(d.pdsave, { resposta: "outro", resposta_texto: t.slice(0, 500) }); return;
    }
    if (d.pdrec) { pdRecId = d.pdrec; $("pd-file").value = ""; $("pd-file").click(); }
  });
  $("pd-file").addEventListener("change", async e => {
    const f = e.target.files[0], id = pdRecId; e.target.value = ""; pdRecId = null;
    if (!f || !id) return;
    const x = duv.find(z => z.id === id), msg = $("pdm-" + id);
    let ext = (f.name.split(".").pop() || "").toLowerCase();
    if (ext === "jpeg") ext = "jpg";
    if (!["jpg", "png", "heic", "heif", "pdf"].includes(ext)) { if (msg) msg.textContent = T("pd_e_type"); return; }
    if (f.size > REC_MAX) { if (msg) msg.textContent = T("pd_e_big"); return; }
    if (msg) msg.textContent = T("pd_rec_sending");
    const path = `${folder}/recibos/${x.mes}/${id}.${ext}`;
    const tipo = f.type || (ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "jpg" ? "image/jpeg" : "image/heic");
    const up = await sb.storage.from(BUCKET).upload(path, f, { upsert: true, contentType: tipo, cacheControl: "60" });
    if (up.error) { if (msg) msg.textContent = T("pd_e_up"); return; }
    pdSalvar(id, { recibo_path: path });
  });

  // ---------- Relatórios ----------
  function renderReports() {
    const ys = years().filter(y => Object.keys(data).some(k => k.startsWith(y) && data[k].files.length));
    $("rep-empty").hidden = !!(ys.length || others.length);
    if (!repYear || !ys.includes(repYear)) repYear = ys[0];
    $("years").innerHTML = ""; $("years").hidden = ys.length < 2;
    ys.forEach(y => { const b = document.createElement("button"); b.type = "button"; b.className = "year" + (y === repYear ? " on" : ""); b.textContent = y; b.onclick = () => swap(() => { repYear = y; repMonth = null; renderReports(); }); $("years").append(b); });
    const mg = $("months"); mg.innerHTML = ""; mg.hidden = !ys.length;
    if (ys.length) for (let m = 1; m <= 12; m++) {
      const k = `${repYear}-${String(m).padStart(2, "0")}`, d = data[k], n = d ? d.files.length : 0;
      const b = document.createElement("button"); b.type = "button"; b.className = "month" + (k === repMonth ? " on" : "");
      b.innerHTML = `<span class="mn"></span><span class="mf"></span>`;
      b.querySelector(".mn").textContent = mName(+repYear, m);
      b.querySelector(".mf").textContent = !n ? T("no_data") : n === 1 ? T("n_docs1") : T("n_docs").replace("{n}", n);
      if (!n) b.disabled = true; else b.onclick = () => { repMonth = k; renderReports(); reveal($("month-files")); $("month-files").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" }); };
      mg.append(b);
    }
    if (!repMonth || !data[repMonth] || !data[repMonth].files.length) {
      const last = Object.keys(data).filter(k => k.startsWith(repYear || "") && data[k].files.length).sort().pop();
      repMonth = last || null;
      mg.querySelectorAll(".month").forEach((b, i) => b.classList.toggle("on", `${repYear}-${String(i + 1).padStart(2, "0")}` === repMonth));
    }
    $("month-files").hidden = !repMonth;
    if (repMonth) { $("mf-title").textContent = mTitle(repMonth); fillFiles($("mf-list"), data[repMonth].files, false); }
    $("others").hidden = !others.length; fillFiles($("others-list"), others, false);
  }

  // ---------- Lista de arquivos + visualizador ----------
  function fillFiles(list, files, withMonth) {
    list.innerHTML = "";
    const pref = cfg.relatorios === "traduzido" ? "pt" : cfg.relatorios === "original" ? "en" : null;
    const ordem = f => pref && fileLang(f.name) !== pref ? 1 : 0;
    files.slice().sort((a, b) => (ordem(a) - ordem(b)) || a.name.localeCompare(b.name)).forEach(f => {
      const li = document.createElement("li");
      li.innerHTML = '<div class="f-main"><span class="f-ico"></span><div><div class="f-name"></div><div class="f-meta"></div></div></div><div class="f-act"><span class="f-lang" role="img"></span><button class="btn btn-line sm" type="button"></button></div>';
      const lg = fileLang(f.name), fl = li.querySelector(".f-lang");
      fl.innerHTML = FLAGS[lg]; fl.setAttribute("aria-label", langLabel(lg)); fl.title = langLabel(lg);
      li.querySelector(".f-ico").textContent = isHtml(f.name) ? "WEB" : ext(f.name);
      li.querySelector(".f-name").textContent = cleanName(f.name);
      li.querySelector(".f-meta").textContent = [withMonth && f.month ? mTitle(f.month) : fmtDate(f.date), fmtSize(f.size)].filter(Boolean).join(" · ");
      const btn = li.querySelector("button"); btn.textContent = T("m_open");
      btn.addEventListener("click", () => openFile(f));
      list.append(li);
    });
  }
  // Relatório interativo: baixa o arquivo e mostra dentro do visualizador, isolado do portal
  async function openHtml(f) {
    const { data: blob, error } = await sb.storage.from(BUCKET).download(f.path);
    if (error || !blob) { $("files-msg").textContent = T("m_err"); return; }
    const html = await blob.text();
    if (viewerUrl) URL.revokeObjectURL(viewerUrl);
    viewerUrl = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    $("viewer-name").textContent = cleanName(f.name);
    $("viewer-new").hidden = true;
    const dl = $("viewer-dl"); dl.href = viewerUrl; dl.setAttribute("download", f.name);
    $("viewer-body").innerHTML = `<iframe sandbox="allow-scripts allow-popups" src="${viewerUrl}" title=""></iframe>`;
    // envia ao relatório o nome e a logo definidos em Minha conta (o relatório só aceita texto e imagem)
    const fr = $("viewer-body").querySelector("iframe");
    fr.addEventListener("load", () => { if (perfil.nome || logoData) fr.contentWindow.postMessage({ tipo: "aurea-perfil", nome: perfil.nome || null, logo: logoData || null }, "*"); });
    $("viewer").hidden = false; document.body.classList.add("modal-open");
    requestAnimationFrame(() => $("viewer").classList.add("open"));
  }
  async function openFile(f) {
    if (isHtml(f.name)) return openHtml(f);
    $("viewer-new").hidden = false; $("viewer-dl").removeAttribute("download");
    const e = ext(f.name), previewable = ["PDF", "PNG", "JPG", "JPEG", "GIF", "WEBP"].includes(e);
    if (!previewable || isSmall()) {
      const w = window.open("", "_blank");
      const { data: s, error } = await sb.storage.from(BUCKET).createSignedUrl(f.path, 600);
      if (error || !s) { if (w) w.close(); $("files-msg").textContent = T("m_err"); return; }
      if (w) w.location = s.signedUrl; else location.href = s.signedUrl;
      return;
    }
    const [v, dl] = await Promise.all([
      sb.storage.from(BUCKET).createSignedUrl(f.path, 600),
      sb.storage.from(BUCKET).createSignedUrl(f.path, 600, { download: f.name })
    ]);
    if (v.error || !v.data) { $("files-msg").textContent = T("m_err"); return; }
    $("viewer-name").textContent = cleanName(f.name);
    $("viewer-new").href = v.data.signedUrl;
    $("viewer-dl").href = dl.data ? dl.data.signedUrl : v.data.signedUrl;
    $("viewer-body").innerHTML = e === "PDF" ? `<iframe src="${v.data.signedUrl}#view=FitH" title=""></iframe>` : `<img src="${v.data.signedUrl}" alt="">`;
    $("viewer").hidden = false; document.body.classList.add("modal-open");
    requestAnimationFrame(() => $("viewer").classList.add("open"));
  }
  function closeViewer() {
    $("viewer").classList.remove("open"); document.body.classList.remove("modal-open");
    setTimeout(() => { $("viewer").hidden = true; $("viewer-body").innerHTML = ""; if (viewerUrl) { URL.revokeObjectURL(viewerUrl); viewerUrl = null; } }, reduceMotion ? 0 : 250);
  }
  document.querySelectorAll("[data-close-viewer]").forEach(b => b.addEventListener("click", closeViewer));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("viewer").hidden) closeViewer(); });

  // ---------- Sessão ----------
  // ---------- Sessão: sai sozinho depois de 2 h sem mexer ou 7 dias desde a última senha digitada ----------
  // (o Supabase Free renova a sessão para sempre; a regra fica no portal)
  const SESS_INATIVO = 2 * 60 * 60 * 1000, SESS_MAX = 7 * 24 * 60 * 60 * 1000;
  const lsGet = k => { try { return +localStorage.getItem(k) || 0; } catch (e) { return 0; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { /* sem armazenamento */ } };
  const lsDel = k => { try { localStorage.removeItem(k); } catch (e) { /* sem armazenamento */ } };
  let sessaoAtiva = false;
  function sessaoMarcarLogin() { const t = Date.now(); lsSet("aurea_login_em", t); lsSet("aurea_ult_ativ", t); }
  function sessaoVencida() {
    const agora = Date.now(), login = lsGet("aurea_login_em"), ativ = lsGet("aurea_ult_ativ");
    if (!login) { sessaoMarcarLogin(); return false; }   // sessão de antes desta regra: conta a partir de agora
    return agora - login > SESS_MAX || (ativ && agora - ativ > SESS_INATIVO);
  }
  async function sessaoEncerrar() {
    sessaoAtiva = false; lsDel("aurea_login_em"); lsDel("aurea_ult_ativ");
    document.body.classList.remove("admin-view"); $("admin-bar").hidden = true;
    try { await sb.auth.signOut(); } catch (e) { /* já saiu */ }
    page = "dash"; selYear = repYear = repMonth = null; selPeriod = "ytd";
    render(null); const m = $("login-msg"); if (m) { m.className = "msg"; m.textContent = T("m_sessao"); }
  }
  let ultGravacao = 0;
  ["click", "keydown", "scroll", "touchstart", "mousemove"].forEach(ev => window.addEventListener(ev, () => {
    if (!sessaoAtiva) return;
    const t = Date.now(); if (t - ultGravacao > 30000) { ultGravacao = t; lsSet("aurea_ult_ativ", t); }
  }, { passive: true }));
  const sessaoChecar = () => { if (sessaoAtiva && sessaoVencida()) sessaoEncerrar(); };
  setInterval(sessaoChecar, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sessaoChecar(); });

  async function render(session) {
    if (session && sessaoVencida()) return sessaoEncerrar();
    sessaoAtiva = !!session;
    if (session) lsSet("aurea_ult_ativ", Date.now());
    if (!session) {
      document.body.classList.remove("app-mode"); $("v-dash").hidden = true; $("pre-login").hidden = false; showPre("v-login"); return;
    }
    document.body.classList.add("app-mode");
    $("pre-login").hidden = true; $("v-dash").hidden = false;
    $("files-msg").textContent = "";
    // Modo administrador: a Aurea escolhe a conta do cliente para conferir (só leitura)
    let admin = false;
    try { const { data: a } = await sb.from(ADMIN_TABLE).select("email").eq("email", session.user.email.toLowerCase()).maybeSingle(); admin = !!a; } catch (e) { admin = false; }
    document.body.classList.toggle("admin-view", admin);
    $("admin-bar").hidden = !admin; $("co-card").hidden = $("pw-card").hidden = admin; $("adm-note").hidden = !admin;
    if (admin) return iniciarAdmin();
    // Primeiro acesso (ou senha provisória): o cliente cria a própria senha antes de entrar
    if (!(session.user.user_metadata || {}).senha_definida) {
      document.body.classList.remove("app-mode"); $("v-dash").hidden = true; $("pre-login").hidden = false;
      $("ns-email").value = session.user.email; showPre("v-novasenha"); setTimeout(() => $("ns-new").focus(), 50); return;
    }
    await abrirConta(session.user.email);
    // último acesso real (o login do Supabase só muda quando a senha é digitada); o admin não passa por aqui
    try { sb.rpc("registrar_acesso").then(() => {}, () => {}); } catch (e) { /* função ainda não criada */ }
  }
  async function abrirConta(email) {
    $("acc-email").textContent = email;
    loadPerfil(email);
    try { await loadAll(email); } catch (e) { $("files-msg").textContent = T("m_err"); }
    go(page);
  }
  async function iniciarAdmin() {
    const r = await sb.storage.from(BUCKET).list("", { limit: 1000, sortBy: { column: "name", order: "asc" } });
    const contas = (r.data || []).filter(f => !f.id && f.name.includes("@")).map(f => f.name);
    const sel = $("admin-sel");
    if (!contas.length) { sel.innerHTML = ""; $("files-msg").textContent = T("adm_none"); return; }
    sel.innerHTML = contas.map(c => `<option value="${c}">${c}</option>`).join("");
    let ult = null; try { ult = localStorage.getItem("aurea_admin_conta"); } catch (e) {}
    sel.value = contas.includes(ult) ? ult : contas[0];
    await verComoCliente(sel.value);
  }
  async function verComoCliente(email) {
    try { localStorage.setItem("aurea_admin_conta", email); } catch (e) {}
    $("adm-note").textContent = T("adm_note").replace("{e}", email);
    $("files-msg").textContent = "";
    await abrirConta(email);
  }
  sb.auth.getSession().then(({ data: d }) => {
    if (d.session && lkVeio) sessaoMarcarLogin();   // entrou agora pelo link: conta como login novo
    if (lkVeio || lkErro) { try { history.replaceState(null, "", location.pathname + location.search.replace(/[?&](code|error|error_code|error_description)=[^&]*/g, "")); } catch (e) {} }
    render(d.session);
    if (!d.session && lkErro) { lkModo(true); const m = $("lk-msg"); m.className = "msg"; m.textContent = T("lk_venceu"); }
  });

  // ---------- Entrar sem senha: link + código por e-mail ----------
  function lkModo(on) {
    $("login-form").hidden = on; $("lk-abrir").hidden = on; document.querySelector("#v-login > .sub").hidden = on; document.querySelector(".lk-or").hidden = on; $("lk-form").hidden = !on;
    if (on) { if (!$("lk-email").value) $("lk-email").value = $("l-email").value.trim(); setTimeout(() => $("lk-email").focus(), 50); }
    else { $("lk-msg").textContent = ""; }
  }
  $("lk-abrir").addEventListener("click", () => lkModo(true));
  $("lk-voltar").addEventListener("click", () => lkModo(false));
  $("lk-form").addEventListener("submit", async e => {
    e.preventDefault();
    const email = $("lk-email").value.trim().toLowerCase(), msg = $("lk-msg"), btn = $("lk-enviar");
    msg.className = "msg";
    if (!email) { msg.textContent = T("lk_fill"); return; }
    btn.disabled = true; msg.textContent = T("lk_wait"); msg.classList.add("ok");
    // volta para o mesmo lugar (ex.: o link das pendências do WhatsApp)
    let volta = location.origin + location.pathname;
    try { const p = sessionStorage.getItem("aurea_pend"); if (p) volta += "?pend=" + p; } catch (er) {}
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: volta } });
    btn.disabled = false;
    const st = error && (error.status || 0), txt = error ? String(error.message || "").toLowerCase() : "";
    if (error && (st === 429 || /second|rate/.test(txt))) { msg.className = "msg"; msg.textContent = T("lk_espera"); return; }
    // e-mail sem conta: responde igual, para não revelar quem é cliente
    if (error && !/signups not allowed|not found|otp_disabled/.test(txt)) { msg.className = "msg"; msg.textContent = T("lk_err"); return; }
    msg.className = "msg ok"; msg.textContent = T("lk_sent");
    btn.textContent = T("lk_resend"); $("lk-cod-box").hidden = false;
  });
  async function lkEntrarCodigo() {
    const email = $("lk-email").value.trim().toLowerCase(), token = $("lk-cod").value.replace(/\D/g, ""), msg = $("lk-msg"), btn = $("lk-entrar");
    msg.className = "msg";
    if (token.length < 6) { msg.textContent = T("lk_cod_fill"); return; }
    btn.disabled = true; msg.textContent = T("m_wait"); msg.classList.add("ok");
    const { data: d, error } = await sb.auth.verifyOtp({ email, token, type: "email" });
    btn.disabled = false;
    if (error || !d.session) { msg.className = "msg"; msg.textContent = T("lk_cod_bad"); return; }
    msg.textContent = ""; $("lk-cod").value = ""; sessaoMarcarLogin(); lkModo(false);
    swap(() => render(d.session));
  }
  $("lk-entrar").addEventListener("click", lkEntrarCodigo);
  $("lk-cod").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); lkEntrarCodigo(); } });

  $("login-form").addEventListener("submit", async e => {
    e.preventDefault();
    const email = $("l-email").value.trim(), password = $("l-pass").value, msg = $("login-msg");
    msg.className = "msg";
    if (!email || !password) { msg.textContent = T("m_fill"); return; }
    const btn = e.target.querySelector("button"); btn.disabled = true; msg.textContent = T("m_wait"); msg.classList.add("ok");
    const { data: d, error } = await sb.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    if (error) { msg.className = "msg"; msg.textContent = T("m_bad"); return; }
    msg.textContent = ""; $("l-pass").value = ""; sessaoMarcarLogin();
    swap(() => render(d.session));
  });
  $("admin-sel").addEventListener("change", e => swap(() => { selYear = repYear = repMonth = null; selPeriod = "ytd"; return verComoCliente(e.target.value); }));
  $("logout").addEventListener("click", async () => { lsDel("aurea_login_em"); lsDel("aurea_ult_ativ"); document.body.classList.remove("admin-view"); $("admin-bar").hidden = true; perfil = { nome: null, logo: null }; pendLogo = null; tirarLogo = false; setLogoUrl(null); await sb.auth.signOut(); page = "dash"; selYear = repYear = repMonth = null; selPeriod = "ytd"; render(null); });

  // ---------- Sua empresa: nome e logo no canto superior direito ----------
  let perfil = { nome: null, logo: null }, logoUrl = null, logoData = null, pendLogo = null, tirarLogo = false, emailAtual = "";
  const paraData = blob => new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(null); fr.readAsDataURL(blob); });
  const logoPath = () => emailAtual + "/perfil/logo.png";
  function setLogoUrl(u) { if (logoUrl) URL.revokeObjectURL(logoUrl); logoUrl = u; if (!u) logoData = null; }
  function paintWho() {
    $("who-name").textContent = perfil.nome || emailAtual;
    $("who").title = emailAtual;
    $("who-logo").hidden = !logoUrl; if (logoUrl) $("who-logo").src = logoUrl;
    $("who").classList.toggle("has-logo", !!logoUrl);
  }
  function paintForm(previewUrl, soImagem) {
    if (!soImagem) $("co-name").value = perfil.nome || "";
    const u = previewUrl !== undefined ? previewUrl : logoUrl;
    $("co-prev").innerHTML = u ? `<img src="${u}" alt="">` : `<span>${T("co_none")}</span>`;
    $("co-rm").hidden = !u;
  }
  async function loadPerfil(email) {
    emailAtual = email.toLowerCase(); perfil = { nome: null, logo: null }; setLogoUrl(null); paintWho();
    try {
      const { data: row } = await sb.from(PROFILE_TABLE).select("nome_empresa, logo_path").eq("cliente_email", emailAtual).maybeSingle();
      if (row) {
        perfil = { nome: row.nome_empresa, logo: row.logo_path };
        if (row.logo_path) { const dl = await sb.storage.from(BUCKET).download(row.logo_path); if (!dl.error) { setLogoUrl(URL.createObjectURL(dl.data)); logoData = await paraData(dl.data); } }
      }
    } catch (e) { /* sem perfil: mostra o e-mail */ }
    paintWho(); paintForm();
  }
  // Reduz a imagem (até 600 x 200 px) e converte para PNG antes de enviar
  function reduzir(file) {
    return new Promise((ok, fail) => {
      const img = new Image(), u = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, 600 / img.width, 200 / img.height), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        c.toBlob(b => b ? ok(b) : fail(new Error("png")), "image/png");
      };
      img.onerror = () => { URL.revokeObjectURL(u); fail(new Error("img")); };
      img.src = u;
    });
  }
  $("co-file").addEventListener("change", async e => {
    const f = e.target.files[0], msg = $("co-msg"); msg.className = "msg"; msg.textContent = ""; e.target.value = "";
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { msg.textContent = T("m_cotype"); return; }
    if (f.size > 5 * 1024 * 1024) { msg.textContent = T("m_cobig"); return; }
    try { pendLogo = await reduzir(f); tirarLogo = false; paintForm(URL.createObjectURL(pendLogo), true); }
    catch (err) { msg.textContent = T("m_cotype"); }
  });
  $("co-rm").addEventListener("click", () => { pendLogo = null; tirarLogo = true; paintForm(null, true); });
  $("co-form").addEventListener("submit", async e => {
    e.preventDefault();
    const msg = $("co-msg"), btn = e.target.querySelector("button[type=submit]"); msg.className = "msg"; msg.textContent = "";
    const nome = $("co-name").value.trim().slice(0, 80) || null;
    btn.disabled = true;
    try {
      let logo = perfil.logo;
      if (pendLogo) {
        const up = await sb.storage.from(BUCKET).upload(logoPath(), pendLogo, { upsert: true, contentType: "image/png", cacheControl: "60" });
        if (up.error) throw up.error; logo = logoPath();
      } else if (tirarLogo && perfil.logo) {
        await sb.storage.from(BUCKET).remove([perfil.logo]); logo = null;
      }
      const { error } = await sb.from(PROFILE_TABLE).upsert({ cliente_email: emailAtual, nome_empresa: nome, logo_path: logo, atualizado_em: new Date().toISOString() }, { onConflict: "cliente_email" });
      if (error) throw error;
      if (pendLogo) { setLogoUrl(URL.createObjectURL(pendLogo)); logoData = await paraData(pendLogo); } else if (tirarLogo) setLogoUrl(null);
      perfil = { nome, logo }; pendLogo = null; tirarLogo = false;
      paintWho(); paintForm(); msg.classList.add("ok"); msg.textContent = T("m_cook");
    } catch (err) { msg.textContent = T("m_coerr"); }
    btn.disabled = false;
  });

  // Regras da senha nova: 10+ caracteres, igual nas duas caixas, e não no formato da provisória (Aurea-Nome-ano)
  const senhaErro = (a, b) => a.length < 10 ? "m_short" : a !== b ? "m_diff" : /^aurea-[a-z0-9]+-\d{4}$/i.test(a.trim()) ? "m_temp" : null;
  $("ns-form").addEventListener("submit", async e => {
    e.preventDefault();
    const a = $("ns-new").value, b = $("ns-conf").value, msg = $("ns-msg"), btn = e.target.querySelector("button[type=submit]"); msg.className = "msg";
    const er = senhaErro(a, b); if (er) { msg.textContent = T(er); return; }
    btn.disabled = true;
    const { data: r, error } = await sb.auth.updateUser({ password: a, data: { senha_definida: true } });
    btn.disabled = false;
    if (error) { msg.textContent = /same|different/i.test(error.message || "") ? T("m_temp") : T("m_pwerr"); return; }
    try { await sb.auth.signOut({ scope: "others" }); } catch (e2) { /* segue */ }   // desconecta os outros aparelhos
    sessaoMarcarLogin();
    e.target.reset();
    const { data: d } = await sb.auth.getSession();
    render(d.session || (r && r.user ? { user: r.user } : null));
  });
  $("ns-out").addEventListener("click", () => sb.auth.signOut().then(() => render(null)));

  $("pw-form").addEventListener("submit", async e => {
    e.preventDefault();
    const a = $("p-new").value, b = $("p-conf").value, msg = $("pw-msg"); msg.className = "msg";
    const er = senhaErro(a, b); if (er) { msg.textContent = T(er); return; }
    const { error } = await sb.auth.updateUser({ password: a, data: { senha_definida: true } });
    if (error) { msg.textContent = T("m_pwerr"); return; }
    try { await sb.auth.signOut({ scope: "others" }); } catch (e2) { /* segue */ }   // desconecta os outros aparelhos
    sessaoMarcarLogin();
    msg.classList.add("ok"); msg.textContent = T("m_pwok"); e.target.reset();
  });

  // ---------- Idioma (botões do menu lateral e do cabeçalho) ----------
  const markLang = () => document.querySelectorAll("[data-setlang]").forEach(b => b.classList.toggle("on", b.dataset.setlang === currentLang));
  const relang = () => { markLang(); if (!$("v-dash").hidden) go(page); if (!$("nt-ov").hidden && natal) renderNt(); };
  document.querySelectorAll("[data-setlang]").forEach(b => b.addEventListener("click", () => { setLang(b.dataset.setlang); relang(); }));
  document.querySelectorAll(".lang button").forEach(b => b.addEventListener("click", relang));
  markLang();

  let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => {
    if ($("v-dash").hidden) return;
    if (page === "dash" && numYears().length) renderChart(Object.keys(data).filter(k => k.startsWith(selYear) && data[k].num).sort());
    if (page === "account") renderTx();
  }, 150); });
  // Os gráficos medem a largura ao desenhar. Se forem desenhados com a área ainda escondida (largura 0, por
  // exemplo ao entrar ou ao trocar de cliente), ficavam esticados e gigantes até clicar numa aba.
  // Redesenha sempre que a largura real da caixa mudar.
  if (window.ResizeObserver) {
    const larg = new WeakMap();
    const ro = new ResizeObserver(ents => ents.forEach(en => {
      const w = Math.round(en.contentRect.width), antes = larg.get(en.target);
      larg.set(en.target, w);
      if (!w || antes === undefined || Math.abs(w - antes) < 2 || $("v-dash").hidden) return;
      clearTimeout(rz); rz = setTimeout(() => {
        if (en.target.id === "chart" && page === "dash" && numYears().length) renderChart(Object.keys(data).filter(k => k.startsWith(selYear) && data[k].num).sort());
        if (en.target.id === "tx-chart" && page === "account") renderTx();
      }, 60);
    }));
    ["chart", "tx-chart"].forEach(id => { const el = $(id); if (el) ro.observe(el); });
  }
}


/* ---------- Natal na Área do cliente ----------
   Mesmo clima do site (bloco "Clima de Natal" do main.js/styles.css, que não mudamos).
   Luzes: logo abaixo do título da página (Painel, Pendências...) e do nome do cliente, e ficam fixas ao rolar.
   Meia: no computador, pendurada na engrenagem de Configurações; no celular, no botão PT/EN (some ao rolar).
   De 01/12 a 30/12 no horário de Chicago, ou com ?natal=1 no endereço para ver antes. */
(function () {
  let m, d;
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "numeric", day: "numeric" }).formatToParts(new Date());
    m = +p.find(x => x.type === "month").value; d = +p.find(x => x.type === "day").value;
  } catch (e) { const h = new Date(); m = h.getMonth() + 1; d = h.getDate(); }
  if (!/[?&]natal=1\b/.test(location.search) && !(m === 12 && d <= 30)) return;
  document.body.classList.add("natal");

  const MEIA = '<svg viewBox="0 0 60 92" aria-hidden="true">'
    + '<path d="M14 1c-5 0-5 9 0 16" fill="none" stroke="#B8924F" stroke-width="2.2" stroke-linecap="round"/>'
    + '<rect x="20" y="3" width="17" height="16" rx="1.5" fill="#1F5A43"/><rect x="27" y="3" width="3.4" height="16" fill="#D9A441"/>'
    + '<path d="M28.7 3c-3-5-8-4-6 0zM28.7 3c3-5 8-4 6 0z" fill="#D9A441"/>'
    + '<rect x="35" y="8" width="13" height="11" rx="1.5" fill="#D9A441"/><rect x="40" y="8" width="3" height="11" fill="#A3232B"/>'
    + '<rect x="35" y="12" width="13" height="2.6" fill="#A3232B"/>'
    + '<path d="M12 30h34v26c0 7 3 11 8 14 6 4 4 15-6 14-8-1-13-5-19-10-7-4-10-8-10-15z" fill="#A3232B"/>'
    + '<path d="M46 30v26c0 7 3 11 8 14" fill="none" stroke="#7d1a21" stroke-width="1.2"/>'
    + '<path d="M45 80c4 3 9 2 10-1" fill="none" stroke="#F6ECE0" stroke-width="5" stroke-linecap="round"/>'
    + '<path d="M22 42l3 3M30 50l3 3M20 60l3 3" stroke="#D9A441" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>'
    + '<rect x="8" y="16" width="42" height="15" rx="4" fill="#F6ECE0" stroke="#B8924F" stroke-width="1.4"/></svg>';
  const meia = document.createElement("span");
  meia.className = "meia natal-meia"; meia.setAttribute("aria-hidden", "true");
  meia.style.setProperty("--r", "-5deg"); meia.innerHTML = MEIA;

  const CORES = ["#D9A441", "#EBC46E"], PASSO = 46;
  const fio = document.createElement("div");
  fio.className = "xmas"; fio.setAttribute("aria-hidden", "true");
  const mq = window.matchMedia("(max-width:900px)");

  function montar() {
    const cel = mq.matches;
    // Luzes: no computador, embaixo da faixa do título (que já fica presa no topo);
    // no celular, embaixo do título, que é o que fica preso no topo (a .app-top usa display:contents)
    const host = document.querySelector(cel ? ".app-top h1" : ".app-top");
    if (host) {
      document.querySelectorAll(".tem-natal").forEach(e => e.classList.remove("tem-natal"));
      host.classList.add("tem-natal"); host.appendChild(fio);
      const n = Math.ceil(Math.max(host.offsetWidth, window.innerWidth) / PASSO) + 1;
      let html = "";
      // bolas de Natal: uma a cada 3 lâmpadas, nos pontos altos do fio (mesmo desenho do site, classes .xmas .bola do styles.css)
      const BOLAS = [["#E8C46A", "#9C7424"], ["#B8283A", "#6E1220"], ["#F3DC9A", "#B8924F"]];
      for (let i = 0; i < n; i++) {
        html += `<i style="left:${i * PASSO + PASSO / 2}px;--c:${CORES[i % 2]};animation-delay:${((i * 7) % 11) * 0.23}s"></i>`;
        if (i % 3 === 1) {
          const k = (i - 1) / 3, bola = BOLAS[k % BOLAS.length], fioPx = [10, 20, 14, 24][k % 4];
          html += `<b class="bola" style="left:${i * PASSO}px;--fio:${fioPx}px;--c1:${bola[0]};--c2:${bola[1]};animation-delay:${(k % 5) * 0.7}s"></b>`;
        }
      }
      fio.innerHTML = html;
    }
    // Meia: pendurada no meio da parte de baixo do ícone de Configurações, ou do botão PT/EN no celular
    const alvo = cel ? document.querySelector(".side-lang") : document.querySelector('.nav-btn[data-page="config"] svg');
    const caixa = cel ? document.querySelector(".side-bottom") : document.querySelector('.nav-btn[data-page="config"]');
    if (alvo && caixa) {
      caixa.classList.add("tem-meia"); caixa.appendChild(meia);
      const a = alvo.getBoundingClientRect(), c = caixa.getBoundingClientRect();
      meia.style.left = (a.left - c.left + a.width / 2) + "px";
      meia.style.top = (a.top - c.top + a.height - (cel ? 4 : 3)) + "px";
    }
  }
  montar();
  setTimeout(montar, 400);   // depois que o painel aparece e os textos ficam no lugar
  // No celular o fio fica dentro do título; trocar de aba ou de idioma reescreve o título e apagaria o fio
  const titulo = document.getElementById("app-title");
  if (titulo && window.MutationObserver) new MutationObserver(() => {
    if (mq.matches && fio.parentNode !== titulo) titulo.appendChild(fio);
  }).observe(titulo, { childList: true });
  let t; window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(montar, 150); });
  (mq.addEventListener ? mq.addEventListener("change", montar) : mq.addListener(montar));
  document.addEventListener("click", e => { if (e.target.closest(".nav-btn, .nav-more, [data-setlang]")) setTimeout(montar, 60); });
})();
