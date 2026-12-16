// Invented data for the demo. No real people, accounts or payments.
export const SAMPLE_QUOTA_EUROS = 35;

export const SAMPLE_STUDENTS: { name: string; course: string }[] = [
  { name: "Martina Soler Vidal", course: "3r A" },
  { name: "Pol Ferrer Roca", course: "1r B" },
  { name: "Aina Puig Serra", course: "P4" },
  { name: "Jan Soler Camps", course: "5è A" },
  { name: "Laia Vila Martí", course: "2n B" },
  { name: "Biel Costa Pons", course: "6è A" },
  { name: "Ona Riera Font", course: "P5" },
  { name: "Nil Bosch Sala", course: "4t B" },
  { name: "Clara Mas Ribas", course: "1r A" },
  { name: "Arnau Font Girbau", course: "2n A" },
];

export const SAMPLE_MOVEMENTS: {
  date: string;
  concept: string;
  amount: number;
  payer: string;
}[] = [
  { date: "2026-10-05", concept: "Transferència rebuda Quota AFA Martina Soler Vidal 3r A", amount: 35, payer: "Jordi Soler Camps" },
  { date: "2026-10-05", concept: "Quota AFA Pol Ferrer Roca 1B", amount: 35, payer: "Marta Roca Pla" },
  { date: "2026-10-06", concept: "Quota AFA família Soler", amount: 35, payer: "Núria Vidal Coll" },
  { date: "2026-10-07", concept: "AFA Laia Vila 2n A", amount: 35, payer: "" },
  { date: "2026-10-08", concept: "Transferència a favor vostre", amount: 35, payer: "Carme Pons Giralt" },
  { date: "2026-10-09", concept: "Bizum rebut", amount: 35, payer: "" },
  { date: "2026-10-12", concept: "Ingrés venda samarretes festa de tardor", amount: 180, payer: "" },
  { date: "2026-10-15", concept: "Subvenció municipal activitats", amount: 600, payer: "Ajuntament de Vilafictícia" },
  { date: "2026-10-31", concept: "Comissió manteniment compte", amount: -12, payer: "" },
  { date: "2026-11-02", concept: "Comissió transferència", amount: -0.6, payer: "" },
  { date: "2026-11-03", concept: "Factura material extraescolars Papereria Inventada", amount: -86.45, payer: "" },
  { date: "2026-11-04", concept: "Quota AFA Biel Costa Pons 6è A", amount: 35, payer: "Anna Pons Mir" },
  { date: "2026-11-04", concept: "Quota AFA Biel Costa Pons 6è A", amount: 35, payer: "Anna Pons Mir" },
  { date: "2026-11-10", concept: "Quota AFA Ona Riera Font P5", amount: 35, payer: "Pere Riera Sans" },
];
