/* Aurea Financial — código compartilhado por todas as páginas */

// ===== Configurações =====
const WA_NUMBER = "13259565160";
const WEB3FORMS_KEY = "ea8ccef1-9c21-4c7d-9a87-8e5c876378e6";  // formulário da versão em inglês
const IG_HANDLE = "aureafinancial";
const BEHOLD_FEED_ID = "xbX9RvwoeUcDpH8p7Znt";  // cole aqui o Feed ID do Behold para mostrar os posts do Instagram
const GOOGLE_TAG_ID = "";            // Google Ads (ex.: AW-123456789)
const GOOGLE_CONVERSION_LABEL = "";  // rótulo da conversão do Google Ads (ex.: AbC-D_efG-h12_34-567)
const GA_ID = "G-M0TRJBKRSV";                    // Google Analytics 4 (ex.: G-XXXXXXXXXX)
const META_PIXEL_ID = "";            // Meta Pixel (ex.: 1234567890123456)
const CALENDLY_URL = "";             // link da sua agenda (ex.: https://calendly.com/aureafi/30min)

// ===== Medição: Google (Ads + Analytics) e Meta Pixel =====
// Só carrega depois que a pessoa aceita os cookies (aviso no rodapé da tela; escolha em localStorage "aurea_cookies").
// Quem recusa, ou tem o sinal Global Privacy Control ligado no navegador, não é medido.
const isThanks = document.body.dataset.page === "thanks";
const COOKIES_KEY = "aurea_cookies";
function escolhaCookies() {
  try { const v = localStorage.getItem(COOKIES_KEY); if (v === "sim" || v === "nao") return v; } catch (e) {}
  return navigator.globalPrivacyControl ? "nao" : null;
}
window.dataLayer = window.dataLayer || [];
window.gtag = window.gtag || function(){ dataLayer.push(arguments); };   // eventos ficam na fila até a pessoa aceitar
let medicaoCarregada = false;
function carregarMedicao() {
if (medicaoCarregada) return; medicaoCarregada = true;
if (GOOGLE_TAG_ID || GA_ID) {
  const g = document.createElement("script");
  g.async = true; g.src = "https://www.googletagmanager.com/gtag/js?id=" + (GOOGLE_TAG_ID || GA_ID);
  document.head.append(g);
  gtag("js", new Date());
  // Tráfego interno: abra o site uma vez com ?interno=1 em cada aparelho seu (?interno=0 desfaz)
  let interno = false;
  try {
    const qi = new URLSearchParams(location.search).get("interno");
    if (qi === "1") localStorage.setItem("aurea_interno", "1");
    if (qi === "0") localStorage.removeItem("aurea_interno");
    interno = localStorage.getItem("aurea_interno") === "1";
  } catch(e) {}
  // Idioma em que a pessoa está vendo o site (mesma regra do bloco "Idioma" mais abaixo)
  let gaLang = "pt";
  try {
    const sl = localStorage.getItem("aurea_lang");
    if (sl) gaLang = sl; else if (!(navigator.language || "").toLowerCase().startsWith("pt")) gaLang = "en";
  } catch(e) {}
  const ul = new URLSearchParams(location.search).get("lang");
  if (ul === "en" || ul === "pt") gaLang = ul;
  gtag("set", "user_properties", { site_lang: gaLang });
  gtag("set", { content_group: document.body.dataset.page === "portal" ? "portal" : "site" });
  if (GOOGLE_TAG_ID) gtag("config", GOOGLE_TAG_ID);
  if (GA_ID) gtag("config", GA_ID, interno ? { traffic_type: "internal" } : {});
  if (isThanks) {
    if (GOOGLE_TAG_ID && GOOGLE_CONVERSION_LABEL) gtag("event", "conversion", { send_to: GOOGLE_TAG_ID + "/" + GOOGLE_CONVERSION_LABEL });
    const via = new URLSearchParams(location.search).get("via") || "desconhecido";
    if (GA_ID) gtag("event", "generate_lead", { method: via, site_lang: gaLang });
  }
  // Cliques em qualquer link de WhatsApp (botão flutuante, página de contato, portal)
  document.addEventListener("click", e => {
    const a = e.target.closest('a[href*="wa.me/"]');
    if (!a) return;
    const onde = a.closest("footer, .wa") ? "botao_flutuante" : (document.body.dataset.page || "home");
    gtag("event", "whatsapp_click", { link_location: onde, transport_type: "beacon" });
  });
}
if (META_PIXEL_ID) {
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};
  if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];t=b.createElement(e);t.async=!0;
  t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");
  fbq("init", META_PIXEL_ID); fbq("track", "PageView");
  if (isThanks) fbq("track", "Lead");
}
}
if (escolhaCookies() === "sim") carregarMedicao();

// ===== Textos comuns (cabeçalho, rodapé, formulário) =====
const COMMON = {
  pt: {
    nav_about:"Sobre a Aurea", nav_bk:"Bookkeeping", nav_tax:"Imposto de renda", nav_all:"Todos os serviços", nav_services:"Serviços", nav_team:"Time", nav_contact:"Fale conosco", nav_tools:"Ferramentas", nav_portal:"Área do cliente",
    foot_team:"Time", foot_terms:"Termos e privacidade", foot_insta:"Instagram",
    copy:"© 2026 Aurea Financial LLC. Todos os direitos reservados.",
    legal_line:"Aurea Financial LLC é uma empresa registrada no Texas, EUA. Não é um escritório de CPA.",
    legal_ra:"Endereço para notificações legais: 5511 Parkcrest Drive, Suite 103, Austin, TX 78731.",
    l_terms:"Termos de uso", l_privacy:"Privacidade", l_refund:"Cancelamento e reembolso", l_cookies:"Preferências de cookies",
    ck_text:"Usamos cookies do Google Analytics para entender como o site é usado. Eles só são ativados se você aceitar.",
    ck_more:"Saiba mais", ck_yes:"Aceitar", ck_no:"Recusar",
    wa_text:"Olá! Vim pelo site da Aurea e gostaria de saber mais sobre o bookkeeping.",
    form_title:"Agende uma ligação gratuita", form_sub:"Conte um pouco sobre a sua empresa. Respondemos em até 1 dia útil.",
    f_first:"Nome *", f_last:"Sobrenome", f_email:"E-mail *", f_phone:"Telefone *", f_msg:"Escreva sua mensagem *", f_send:"Enviar pelo WhatsApp",
    f_note:"Ao enviar, você concorda com os nossos", f_note_link:"Termos e Política de Privacidade", close:"Fechar", f_cal:"Prefiro escolher o horário na agenda", f_or:"ou envie uma mensagem"
  },
  en: {
    nav_about:"About Aurea", nav_bk:"Bookkeeping", nav_tax:"Tax Preparation", nav_all:"All services", nav_services:"Services", nav_team:"Team", nav_contact:"Get In Touch", nav_tools:"Free Tools", nav_portal:"Client Portal",
    foot_team:"Team", foot_terms:"Terms & Privacy", foot_insta:"Instagram",
    copy:"© 2026 Aurea Financial LLC. All rights reserved.",
    legal_line:"Aurea Financial LLC is a Texas limited liability company. Aurea is not a CPA firm.",
    legal_ra:"Address for legal notices: 5511 Parkcrest Drive, Suite 103, Austin, TX 78731.",
    l_terms:"Terms of Use", l_privacy:"Privacy", l_refund:"Cancellation and refunds", l_cookies:"Cookie preferences",
    ck_text:"We use Google Analytics cookies to understand how the site is used. They are only turned on if you accept.",
    ck_more:"Learn more", ck_yes:"Accept", ck_no:"Decline",
    wa_text:"Hi! I found Aurea through the website and would like to learn more about bookkeeping.",
    form_title:"Schedule a free call", form_sub:"Tell us a little about your business. We reply within 1 business day.",
    f_first:"First name *", f_last:"Last name", f_email:"Email *", f_phone:"Phone *", f_msg:"Write a message *", f_send:"Submit",
    f_note:"By submitting, you agree to our", f_note_link:"Terms and Privacy Policy", close:"Close", f_cal:"Pick a time on our calendar", f_or:"or send us a message"
  }
};

const WA_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.5-.3z"/></svg>';
const FLAG_BR = '<svg class="flag" viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#009C3B"/><polygon points="12,1.6 22.4,8 12,14.4 1.6,8" fill="#FFDF00"/><circle cx="12" cy="8" r="3.6" fill="#002776"/></svg>';
const FLAG_US = '<svg class="flag" viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#fff"/><g fill="#B22234"><rect y="0" width="24" height="1.23"/><rect y="2.46" width="24" height="1.23"/><rect y="4.92" width="24" height="1.23"/><rect y="7.38" width="24" height="1.23"/><rect y="9.85" width="24" height="1.23"/><rect y="12.31" width="24" height="1.23"/><rect y="14.77" width="24" height="1.23"/></g><rect width="10" height="8.62" fill="#3C3B6E"/></svg>';
const LOGO_FALLBACK = "this.outerHTML='<span class=&quot;wordmark&quot;>AUREA<small>FINANCIAL SERVICES</small></span>'";

// ===== Cabeçalho e rodapé (iguais em todas as páginas) =====
const page = document.body.dataset.page || "home";
document.getElementById("site-header").outerHTML = `
<header>
  <div class="wrap nav">
    <a class="brand" href="./" aria-label="Aurea Financial"><img src="logo.png" alt="Aurea Financial Services" onerror="${LOGO_FALLBACK}"></a>
    <ul class="menu" id="menu">
      <li><a href="./#sobre" data-i18n="nav_about">Sobre a Aurea</a></li>
      <li class="has-sub" id="nav-svc">
        <button type="button" class="sub-toggle ${["services", "bookkeeping", "impostos"].includes(page) ? "current" : ""}" aria-expanded="false" aria-controls="sub-svc"><span data-i18n="nav_services">Serviços</span><svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></button>
        <ul class="submenu" id="sub-svc">
          <li><a href="bookkeeping.html" data-i18n="nav_bk" class="${page === "bookkeeping" ? "current" : ""}">Bookkeeping</a></li>
          <li><a href="impostos.html" data-i18n="nav_tax" class="${page === "impostos" ? "current" : ""}">Imposto de renda</a></li>
          <li><a href="services.html" data-i18n="nav_all" class="${page === "services" ? "current" : ""}">Todos os serviços</a></li>
        </ul>
      </li>
      <li><a href="tools/" data-i18n="nav_tools" class="${page === "ferramentas" ? "current" : ""}">Ferramentas</a></li>
      <li><a href="contact.html" data-i18n="nav_contact" class="${page === "contact" ? "current" : ""}">Fale conosco</a></li>
      <li><a href="portal.html" class="portal-link ${page === "portal" ? "current" : ""}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg><span data-i18n="nav_portal">Área do cliente</span></a></li>
    </ul>
    <div class="right">
      <div class="lang" role="group" aria-label="Idioma / Language">
        <button type="button" data-lang="pt" aria-label="Português">${FLAG_BR}PT</button>
        <button type="button" data-lang="en" aria-label="English">${FLAG_US}EN</button>
      </div>
      <button class="burger" id="burger" aria-label="Menu"><span></span><span></span><span></span></button>
    </div>
  </div>
</header>`;

document.getElementById("site-footer").outerHTML = `
<footer>
  <div class="wrap">
    <div class="foot">
      <div class="contacts">
        <a href="mailto:info@aureafi.com">info@aureafi.com</a>
        <a href="tel:+13259565160">(325) 956-5160</a>
      </div>
      <div class="center"><img src="logo.png" alt="Aurea Financial Services" onerror="${LOGO_FALLBACK}"></div>
      <div class="links">
        <a href="bookkeeping.html" data-i18n="nav_bk">Bookkeeping</a>
        <a href="impostos.html" data-i18n="nav_tax">Imposto de renda</a>
        <a href="services.html" data-i18n="nav_services">Serviços</a>
        <a href="team.html" data-i18n="foot_team">Time</a>
        <a href="tools/" data-i18n="nav_tools">Ferramentas</a>
        <a href="https://www.instagram.com/${IG_HANDLE}/" target="_blank" rel="noopener">@${IG_HANDLE}</a>
        <a href="portal.html" data-i18n="nav_portal">Área do cliente</a>
        <a href="terms.html" data-i18n="foot_terms">Termos e privacidade</a>
      </div>
    </div>
    <p class="copy" data-i18n="copy">© 2026 Aurea Financial LLC. Todos os direitos reservados.</p>
    <p class="legal-line"><span data-i18n="legal_line">Aurea Financial LLC é uma empresa registrada no Texas, EUA. Não é um escritório de CPA.</span><br><span data-i18n="legal_ra">Endereço para notificações legais: 5511 Parkcrest Drive, Suite 103, Austin, TX 78731.</span></p>
    <p class="legal-links">
      <a href="terms.html#termos" data-i18n="l_terms">Termos de uso</a>
      <a href="terms.html#privacidade" data-i18n="l_privacy">Privacidade</a>
      <a href="terms.html#reembolso" data-i18n="l_refund">Cancelamento e reembolso</a>
      <button type="button" class="ck-open" data-i18n="l_cookies">Preferências de cookies</button>
    </p>
  </div>
</footer>
<div class="ck" id="ck" role="region" aria-label="Cookies" hidden>
  <p><span data-i18n="ck_text">Usamos cookies do Google Analytics para entender como o site é usado. Eles só são ativados se você aceitar.</span>
    <a href="terms.html#cookies" data-i18n="ck_more">Saiba mais</a></p>
  <div class="ck-btns">
    <button type="button" class="btn btn-line" data-ck="nao" data-i18n="ck_no">Recusar</button>
    <button type="button" class="btn btn-dark" data-ck="sim" data-i18n="ck_yes">Aceitar</button>
  </div>
</div>
<a class="wa wa-link" href="https://wa.me/${WA_NUMBER}" target="_blank" rel="noopener" aria-label="WhatsApp">${WA_ICON}</a>`;

// ===== Formulário (o mesmo no popup, na página de contato e na home) =====
let formCount = 0;
function formHTML(){
  const n = ++formCount, id = k => k + "-" + n;
  return `<form class="contact-form" novalidate>
    <h3 data-i18n="form_title">Agende uma ligação gratuita</h3>
    <p class="form-sub" data-i18n="form_sub">Conte um pouco sobre a sua empresa. Respondemos em até 1 dia útil.</p>
    ${CALENDLY_URL ? `<a class="btn btn-line cal-btn" href="${CALENDLY_URL}" target="_blank" rel="noopener" data-i18n="f_cal">Prefiro escolher o horário na agenda</a><p class="or" data-i18n="f_or">ou envie uma mensagem</p>` : ""}
    <div class="row">
      <div><label for="${id("fn")}" data-i18n="f_first">Nome *</label><input id="${id("fn")}" name="first" autocomplete="given-name" required></div>
      <div><label for="${id("ln")}" data-i18n="f_last">Sobrenome</label><input id="${id("ln")}" name="last" autocomplete="family-name"></div>
    </div>
    <label for="${id("em")}" data-i18n="f_email">E-mail *</label><input id="${id("em")}" type="email" name="email" autocomplete="email" required>
    <label for="${id("ph")}" data-i18n="f_phone">Telefone *</label><input id="${id("ph")}" type="tel" name="phone" autocomplete="tel" required>
    <label for="${id("msg")}" data-i18n="f_msg">Escreva sua mensagem *</label><textarea id="${id("msg")}" name="message" required></textarea>
    <button class="btn btn-gold" type="submit" data-i18n="f_send">Enviar pelo WhatsApp</button>
    <p class="form-status" role="status"></p>
    <p class="form-note"><span data-i18n="f_note">Ao enviar, você concorda com os nossos</span> <a href="terms.html" data-i18n="f_note_link">Termos e Política de Privacidade</a>.</p>
  </form>`;
}
document.querySelectorAll(".form-slot").forEach(s => s.innerHTML = formHTML());

// Popup: abre em qualquer link para contact.html (fora da própria página de contato)
let modal = null;
if (page !== "contact") {
  document.body.insertAdjacentHTML("beforeend", `
  <div class="modal" id="contact-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" hidden>
    <div class="modal-backdrop" data-close></div>
    <div class="modal-box">
      <button class="modal-close" type="button" data-close aria-label="Fechar">&times;</button>
      ${formHTML()}
    </div>
  </div>`);
  modal = document.getElementById("contact-modal");
  modal.querySelector("h3").id = "modal-title";
  const openModal = () => {
    modal.hidden = false; document.body.classList.add("modal-open");
    setTimeout(() => modal.querySelector("input").focus(), 50);
  };
  const closeModal = () => { modal.hidden = true; document.body.classList.remove("modal-open"); };
  document.addEventListener("click", e => {
    const a = e.target.closest('a[href="contact.html"], [data-open-contact]');
    if (a) { e.preventDefault(); document.getElementById("menu").classList.remove("open"); openModal(); return; }
    if (e.target.closest("[data-close]")) closeModal();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !modal.hidden) closeModal(); });
}

// ===== Idioma =====
const PAGE = window.PAGE_DICT || { pt:{}, en:{} };
let currentLang = "pt";
function setLang(lang){
  const d = Object.assign({}, COMMON[lang], PAGE[lang]);
  currentLang = lang;
  document.documentElement.lang = lang === "en" ? "en" : "pt-BR";
  if (d.page_title) document.title = d.page_title;
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const k = el.dataset.i18n;
    if (d[k] !== undefined) el.textContent = d[k];
  });
  document.querySelectorAll(".lang button").forEach(b => b.classList.toggle("on", b.dataset.lang === lang));
  document.querySelectorAll(".wa-link").forEach(a => a.href = "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(d.wa_text));
  try { localStorage.setItem("aurea_lang", lang); } catch(e) {}
}
let start = "pt";
try {
  const saved = localStorage.getItem("aurea_lang");
  if (saved) start = saved;
  else if (!(navigator.language || "").toLowerCase().startsWith("pt")) start = "en";
} catch(e) {}
const urlLang = new URLSearchParams(location.search).get("lang");
if (urlLang === "en" || urlLang === "pt") start = urlLang;
setLang(start);
document.querySelectorAll(".lang button").forEach(b => b.addEventListener("click", () => {
  setLang(b.dataset.lang);
  if (window.gtag) { gtag("set", "user_properties", { site_lang: b.dataset.lang }); gtag("event", "language_change", { site_lang: b.dataset.lang }); }
}));

// ===== Menu do celular e cabeçalho ao rolar =====
const menu = document.getElementById("menu");
document.getElementById("burger").addEventListener("click", () => menu.classList.toggle("open"));
menu.querySelectorAll("a").forEach(a => a.addEventListener("click", () => menu.classList.remove("open")));
// Submenu "Serviços": abre e fecha no clique; fecha ao clicar fora ou com Esc
(function () {
  const li = document.getElementById("nav-svc"); if (!li) return;
  const bt = li.querySelector(".sub-toggle");
  const set = on => { li.classList.toggle("open", on); bt.setAttribute("aria-expanded", on ? "true" : "false"); };
  bt.addEventListener("click", e => { e.stopPropagation(); set(!li.classList.contains("open")); });
  document.addEventListener("click", e => { if (!li.contains(e.target)) set(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && li.classList.contains("open")) { set(false); bt.focus(); } });
})();
const header = document.querySelector("header");
const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 10);
window.addEventListener("scroll", onScroll); onScroll();

// ===== Envio: PT abre o WhatsApp, EN envia por e-mail (Web3Forms). Os dois terminam em thanks.html =====
const MSG = {
  pt: { missing:"Preencha nome, e-mail, telefone e mensagem.",
        intro:"Olá! Vim pelo site da Aurea.", name:"Nome", email:"E-mail", phone:"Telefone", msg:"Mensagem" },
  en: { missing:"Please fill in name, email, phone and message.", sending:"Sending...",
        error:"Something went wrong. Please try again or email us at info@aureafi.com." }
};
document.querySelectorAll(".contact-form").forEach(form => {
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const m = MSG[currentLang] || MSG.pt;
    const v = n => form.elements[n].value.trim();
    const status = form.querySelector(".form-status");
    const first = v("first"), last = v("last"), email = v("email"), phone = v("phone"), msg = v("message");
    if (!first || !email || !phone || !msg) { status.textContent = m.missing; return; }

    if (currentLang === "en") {
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true; status.textContent = m.sending;
      try {
        const res = await fetch("https://api.web3forms.com/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({
            access_key: WEB3FORMS_KEY,
            subject: "New contact from the Aurea website (English)",
            from_name: "Aurea website",
            name: (first + " " + last).trim(), email, phone, message: msg
          })
        });
        const data = await res.json();
        if (data.success) { location.href = "thanks.html?via=email"; return; }
        status.textContent = m.error;
      } catch (err) { status.textContent = m.error; }
      btn.disabled = false;
      return;
    }

    const text = m.intro + "\n\n" +
      m.name + ": " + (first + " " + last).trim() + "\n" +
      m.email + ": " + email + "\n" +
      m.phone + ": " + phone + "\n\n" +
      m.msg + ": " + msg;
    window.open("https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(text), "_blank", "noopener");
    location.href = "thanks.html?via=whatsapp";
  });
});

// ===== Instagram (Behold) =====
const insta = document.getElementById("insta-feed");
if (insta && BEHOLD_FEED_ID) {
  insta.innerHTML = '<behold-widget feed-id="' + BEHOLD_FEED_ID + '"></behold-widget>';
  const s = document.createElement("script");
  s.type = "module"; s.src = "https://w.behold.so/widget.js";
  document.head.append(s);
}

// ===== Depoimentos (aparecem só quando houver depoimentos em window.TESTIMONIALS) =====
const tWrap = document.getElementById("testimonials");
if (tWrap && Array.isArray(window.TESTIMONIALS) && window.TESTIMONIALS.length) {
  const list = tWrap.querySelector(".t-list");
  window.TESTIMONIALS.forEach(t => {
    const fig = document.createElement("figure");
    fig.className = "t-item";
    fig.innerHTML = '<blockquote><span data-show="pt"></span><span data-show="en"></span></blockquote><figcaption><b></b><span></span></figcaption>';
    fig.querySelector('[data-show="pt"]').textContent = "“" + t.pt + "”";
    fig.querySelector('[data-show="en"]').textContent = "“" + (t.en || t.pt) + "”";
    fig.querySelector("b").textContent = t.name;
    fig.querySelector("figcaption span").textContent = t.company || "";
    list.append(fig);
  });
  tWrap.hidden = false;
}

/* ---------- Foto do calendário que muda com a estação (img com data-sazonal="calendario") ----------
   Datas no horário de Chicago (CT), todo ano:
   18/12 a 31/12 → natal (uma semana antes do Natal) · 01/01 a 19/03 → inverno
   20/03 a 21/09 → primavera · 22/09 a 17/12 → outono (é a foto que já vem no HTML) */
(function () {
  const imgs = document.querySelectorAll('img[data-sazonal="calendario"]');
  if (!imgs.length) return;
  let m, d;
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "numeric", day: "numeric" }).formatToParts(new Date());
    m = +p.find(x => x.type === "month").value; d = +p.find(x => x.type === "day").value;
  } catch (e) { const h = new Date(); m = h.getMonth() + 1; d = h.getDate(); }
  const md = m * 100 + d;   // ex.: 18/12 → 1218
  const estacao = md >= 1218 ? "natal" : md < 320 ? "inverno" : md < 922 ? "primavera" : "outono";
  imgs.forEach(img => { img.src = "img/calendario-" + estacao + ".jpg"; });
})();

/* ---------- Clima de Natal: luzes penduradas logo abaixo do menu ----------
   Aparece de 01/12 a 30/12 (horário de Chicago), em todas as páginas que usam este cabeçalho.
   Para ver antes da data: abra qualquer página com ?natal=1 no fim do endereço. */
(function () {
  const header = document.querySelector("body > header, header");
  if (!header) return;
  let m, d;
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "numeric", day: "numeric" }).formatToParts(new Date());
    m = +p.find(x => x.type === "month").value; d = +p.find(x => x.type === "day").value;
  } catch (e) { const h = new Date(); m = h.getMonth() + 1; d = h.getDate(); }
  const previa = /[?&]natal=1\b/.test(location.search);
  if (!previa && !(m === 12 && d <= 30)) return;

  const CORES = ["#D9A441", "#EBC46E"];   // dois tons de dourado, alternados
  const PASSO = 46;
  const BOLAS = [["#E8C46A", "#9C7424"], ["#B8283A", "#6E1220"], ["#F3DC9A", "#B8924F"]];   // dourada, vermelha, dourada clara                                               // distância entre as lâmpadas (px)
  const fio = document.createElement("div");
  fio.className = "xmas"; fio.setAttribute("aria-hidden", "true");
  header.appendChild(fio);
  function montar() {
    const n = Math.ceil(window.innerWidth / PASSO) + 1;
    let html = "";
    for (let i = 0; i < n; i++) {
      const cor = CORES[i % CORES.length];
      html += `<i style="left:${i * PASSO + PASSO / 2}px;--c:${cor};animation-delay:${((i * 7) % 11) * 0.23}s"></i>`;
      // bolas de Natal: uma a cada 3 vãos, presas nos pontos altos do fio, com fios de comprimentos diferentes
      if (i % 3 === 1) {
        const k = (i - 1) / 3;
        const bola = BOLAS[k % BOLAS.length], fioPx = [10, 20, 14, 24][k % 4];
        html += `<b class="bola" style="left:${i * PASSO}px;--fio:${fioPx}px;--c1:${bola[0]};--c2:${bola[1]};animation-delay:${(k % 5) * 0.7}s"></b>`;
      }
    }
    fio.innerHTML = html;
  }
  montar();
  let t; window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(montar, 150); });

  // Duas meias de Natal penduradas nas pontas do logo: no rabo do primeiro A e na perna do R.
  // Posições em % da imagem do logo, então acompanham o logo quando ele encolhe ao rolar.
  const brand = header.querySelector(".brand");
  if (brand) {
    // meia com presentes saindo pela boca; o laço de pendurar fica no canto esquerdo da barra (x=14 de 60)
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
    [["6.3%", "95.2%", "-6deg"], ["72.7%", "92.3%", "4deg"]].forEach(([x, y, r], i) => {
      const m = document.createElement("span");
      m.className = "meia"; m.setAttribute("aria-hidden", "true");
      m.style.left = x; m.style.top = y; m.style.setProperty("--r", r); m.style.animationDelay = (i * 1.3) + "s";
      m.innerHTML = MEIA; brand.appendChild(m);
    });
  }
})();

/* ---------- Aviso de cookies ----------
   Aparece até a pessoa escolher. "Aceitar" carrega o Google Analytics; "Recusar" não carrega nada.
   O link "Preferências de cookies" no rodapé abre o aviso de novo. */
(function () {
  const ck = document.getElementById("ck");
  if (!ck) return;
  const abrir = () => { ck.hidden = false; };
  if (!escolhaCookies()) abrir();
  ck.addEventListener("click", e => {
    const b = e.target.closest("[data-ck]"); if (!b) return;
    const v = b.dataset.ck;
    try { localStorage.setItem(COOKIES_KEY, v); } catch (err) {}
    ck.hidden = true;
    if (v === "sim") carregarMedicao();
    else if (medicaoCarregada) {
      // quem tinha aceitado e agora recusou: apaga os cookies do Analytics deste site
      document.cookie.split(";").map(c => c.trim().split("=")[0]).filter(n => /^_ga/.test(n)).forEach(n => {
        document.cookie = n + "=; Max-Age=0; path=/; domain=." + location.hostname.replace(/^www\./, "");
        document.cookie = n + "=; Max-Age=0; path=/";
      });
    }
  });
  document.querySelectorAll(".ck-open").forEach(b => b.addEventListener("click", abrir));
})();
