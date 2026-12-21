/* =====================================================================
   VALORES DO IRS POR ANO, usados pelas ferramentas de aureafi.com/tools
   Atualizar uma vez por ano, quando o IRS publicar a Revenue Procedure de
   inflação (outubro ou novembro) e o SSA publicar o wage base (outubro).

   Fontes conferidas em 18/12/2026:
   - 2026: IRS IR-2025-103 / Rev. Proc. 2025-32; SSA wage base $184,500
   - 2027: IRS IR-2026-133 / Rev. Proc. 2026-35 (05/11/2026); SSA wage base $192,300
   - Self-employment tax: 12,4% Social Security + 2,9% Medicare sobre 92,35% do lucro
   - Additional Medicare Tax 0,9%: limites fixos em lei (não mudam com a inflação)
   - QBI (Section 199A): 20%, permanente pela lei de 2025
   ===================================================================== */
window.TAXAS = {
  2026: {
    ss_wage_base: 184500,
    standard_deduction: { single: 16100, mfj: 32200, hoh: 24150, mfs: 16100 },
    // início de cada faixa (renda tributável): 10%, 12%, 22%, 24%, 32%, 35%, 37%
    brackets: {
      single: [0, 12400, 50400, 105700, 201775, 256225, 640600],
      mfj:    [0, 24800, 100800, 211400, 403550, 512450, 768700],
      hoh:    [0, 17700, 67450, 105700, 201750, 256200, 640600],
      mfs:    [0, 12400, 50400, 105700, 201775, 256225, 384350]
    },
    // vencimentos do estimated tax deste ano (o 4º é em janeiro do ano seguinte)
    vencimentos: ["2026-04-15", "2026-06-15", "2026-09-15", "2027-01-15"]
  },
  2027: {
    ss_wage_base: 192300,
    standard_deduction: { single: 16600, mfj: 33200, hoh: 24925, mfs: 16600 },
    brackets: {
      single: [0, 12800, 52025, 109125, 208325, 264550, 661375],
      mfj:    [0, 25600, 104050, 218250, 416650, 529100, 793650],
      hoh:    [0, 18250, 69650, 109100, 208300, 264550, 661350],
      mfs:    [0, 12800, 52025, 109125, 208325, 264550, 396825]
    },
    // 15/01/2028 cai num sábado e 17/01 é feriado (MLK Day): vence em 18/01/2028
    vencimentos: ["2027-04-15", "2027-06-15", "2027-09-15", "2028-01-18"]
  }
};
// Milhagem (standard mileage rate do IRS, por milha). 2026: 72,5¢ até 30/06 e 76¢ a partir de 01/07 (Announcement 2026-11).
// 2027: o IRS ainda não anunciou; usamos 76¢ como estimativa até sair o valor oficial (normalmente no fim de dezembro).
window.MILHAGEM = {
  2026: { jan_jun: 0.725, jul_dez: 0.76 },
  2027: { jan_jun: 0.76, jul_dez: 0.76, estimativa: true }
};
window.TAXAS_FIXAS = {
  taxas_faixas: [0.10, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37],
  se_fator: 0.9235,
  se_ss: 0.124,
  se_medicare: 0.029,
  add_medicare: 0.009,
  add_medicare_limite: { single: 200000, hoh: 200000, mfj: 250000, mfs: 125000 },
  qbi: 0.20
};
