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
  { name: "Mar Bosch Sala", course: "P3" },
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
  { date: "2026-11-12", concept: "Quota AFA germans Nil i Mar Bosch Sala", amount: 70, payer: "Marc Bosch Vera" },
];

/**
 * Simulated inbox: invented, already structured receipts. Nothing is fetched from any mailbox.
 * Amounts are in euros here and converted to cents when "synchronised".
 */
export const SAMPLE_RECEIPTS: {
  id: string;
  fullName: string;
  course: string;
  amount: number;
  date: string;
  reference?: string;
  covers?: { fullName: string; course: string }[];
}[] = [
  { id: "JUS-001", fullName: "Martina Soler Vidal", course: "3r A", amount: 35, date: "2026-10-05", reference: "Quota AFA 2026-27" },
  { id: "JUS-002", fullName: "Pol Ferrer Roca", course: "1r B", amount: 35, date: "2026-10-05" },
  { id: "JUS-003", fullName: "Ona Riera Font", course: "P5", amount: 35, date: "2026-11-10", reference: "REF-0003" },
  { id: "JUS-004", fullName: "Clara Mas Ribas", course: "1r A", amount: 35, date: "2026-10-20", reference: "REF-0004" },
  { id: "JUS-005", fullName: "Júlia Prat Molins", course: "3r B", amount: 35, date: "2026-10-21" },
  { id: "JUS-006", fullName: "Família Soler", course: "", amount: 35, date: "2026-10-06" },
  { id: "JUS-007", fullName: "Biel Costa Pons", course: "6è A", amount: 35, date: "2026-11-04" },
  { id: "JUS-008", fullName: "Jan Soler Camps", course: "5è A", amount: 35, date: "2026-10-22", reference: "REF-0008" },
  { id: "JUS-009", fullName: "Jan Soler Camps", course: "5è A", amount: 35, date: "2026-10-22", reference: "REF-0008" },
  { id: "JUS-010", fullName: "Nil Bosch Sala", course: "4t B", amount: 35, date: "2026-11-12", reference: "Germans Bosch Sala" },
  { id: "JUS-011", fullName: "Mar Bosch Sala", course: "P3", amount: 35, date: "2026-11-12", reference: "Germans Bosch Sala" },
  // One single proof of 70 € for both siblings: only usable as a shared receipt, linked by hand.
  {
    id: "JUS-012",
    fullName: "Nil Bosch Sala i Mar Bosch Sala",
    course: "4t B i P3",
    amount: 70,
    date: "2026-11-12",
    reference: "Pagament conjunt germans Bosch Sala",
    covers: [
      { fullName: "Nil Bosch Sala", course: "4t B" },
      { fullName: "Mar Bosch Sala", course: "P3" },
    ],
  },
];
