// Pure rules for the simulated «Secretaria» inbox: invented mails, a suggested group with a
// short reason, and a local draft reply. Nothing here reads or changes a movement, a receipt
// status, a confirmation or a total, and nothing is sent anywhere.
import { normalize } from "./matching";

export type MailCategory = "quotes" | "altes" | "consultes" | "revisar";

export const MAIL_CATEGORY_LABELS: Record<MailCategory, string> = {
  quotes: "Quotes i justificants",
  altes: "Altes i renovacions",
  consultes: "Consultes i activitats",
  revisar: "Per revisar",
};

export const MAIL_CATEGORY_ORDER: MailCategory[] = ["quotes", "altes", "consultes", "revisar"];

/** An invented mail. `receiptId` names a simulated receipt, never a real attachment. */
export interface Mail {
  id: string;
  /** ISO yyyy-mm-dd */
  date: string;
  sender: string;
  subject: string;
  body: string;
  receiptId: string | null;
}

/** What the secretary changed by hand. A missing key means "use the suggestion". */
export interface MailEdit {
  category?: MailCategory;
  draft?: string;
}

export interface MailSuggestion {
  category: MailCategory;
  reason: string;
}

export interface MailView {
  mail: Mail;
  suggestion: MailSuggestion;
  category: MailCategory;
  categoryEdited: boolean;
  draft: string;
  draftEdited: boolean;
}

// Invented senders and texts. No real people, addresses, links, attachments or bank data.
const SAMPLE_MAILS: Mail[] = [
  {
    id: "COR-001",
    date: "2026-10-20",
    sender: "Família Mas (fictícia)",
    subject: "Justificant de la quota AFA de la Clara Mas Ribas, 1r A",
    body: "Bon dia. Us faig arribar el justificant de la transferència de la quota de l'AFA de la Clara Mas Ribas, de 1r A. Ja consta com a pagada? Gràcies.",
    receiptId: "JUS-004",
  },
  {
    id: "COR-002",
    date: "2026-10-23",
    sender: "Família Grau (fictícia)",
    subject: "Com ens podem fer socis de l'AFA?",
    body: "Hola. Som una família nova a l'escola i ens voldríem donar d'alta a l'AFA aquest curs. Quins passos hem de seguir?",
    receiptId: null,
  },
  {
    id: "COR-003",
    date: "2026-10-27",
    sender: "Família Oliva (fictícia)",
    subject: "Extraescolar de robòtica",
    body: "Bona tarda. Queden places a l'extraescolar de robòtica dels dimarts? Quin horari té?",
    receiptId: null,
  },
  {
    id: "COR-004",
    date: "2026-11-03",
    sender: "Remitent sense identificar (fictici)",
    subject: "Pagament fet",
    body: "Hola, ja vaig fer el pagament l'altre dia. Em podeu confirmar que tot està bé? Gràcies. Una mare de l'escola.",
    receiptId: null,
  },
  {
    id: "COR-005",
    date: "2026-11-05",
    sender: "Família Soler (fictícia)",
    subject: "Renovació per al curs vinent",
    body: "Bon dia. Volem renovar com a socis de l'AFA per al curs vinent. Cal que fem alguna cosa?",
    receiptId: null,
  },
  {
    id: "COR-006",
    date: "2026-11-09",
    sender: "Família Tomàs (fictícia)",
    subject: "Dubte sobre l'acollida",
    body: "Hola. No sabem si la quota ja inclou l'acollida del matí o si ens hi hem d'inscriure a part. Ens ho podeu aclarir?",
    receiptId: null,
  },
];

export function buildSampleMails(): Mail[] {
  return SAMPLE_MAILS.map((m) => ({ ...m }));
}

/** Adds only mails whose id is not loaded yet: syncing twice never duplicates. */
export function mergeMails(current: Mail[], incoming: Mail[]): { mails: Mail[]; added: number } {
  const seen = new Set(current.map((m) => m.id));
  const mails = [...current];
  for (const m of incoming) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    mails.push(m);
  }
  return { mails, added: mails.length - current.length };
}

const TOPIC_WORDS: Record<Exclude<MailCategory, "revisar">, string[]> = {
  quotes: ["quota", "quotes", "justificant", "pagament", "pagar", "pagada", "pagat", "transferencia", "rebut", "bizum"],
  altes: ["alta", "altes", "soci", "socis", "socia", "renovar", "renovacio", "inscriure", "inscripcio", "baixa"],
  consultes: ["extraescolar", "extraescolars", "activitat", "activitats", "robotica", "horari", "places", "acollida", "casal", "taller"],
};

const TOPIC_NAMES: Record<Exclude<MailCategory, "revisar">, string> = {
  quotes: "quota o pagament",
  altes: "alta o renovació",
  consultes: "activitats",
};

const COURSE_RE = /(?<![a-z0-9])(p[345]|[1-6](r|n|t|e))(?![a-z0-9])/;

/** Suggests a group from local keyword rules. Anything unclear goes to «Per revisar». */
export function suggestMail(mail: Mail): MailSuggestion {
  const text = normalize(`${mail.subject} ${mail.body}`);
  const words = new Set(text.split(/[^a-z0-9]+/).filter(Boolean));
  const topics = (Object.keys(TOPIC_WORDS) as (keyof typeof TOPIC_WORDS)[]).filter((t) =>
    TOPIC_WORDS[t].some((w) => words.has(w)),
  );
  if (topics.length === 0) {
    return { category: "revisar", reason: "No s'hi reconeix cap tema: cal llegir-lo." };
  }
  if (topics.length > 1) {
    return {
      category: "revisar",
      reason: `Barreja temes (${topics.map((t) => TOPIC_NAMES[t]).join(" i ")}): cal llegir-lo.`,
    };
  }
  const topic = topics[0];
  if (topic === "quotes") {
    if (mail.receiptId) {
      return {
        category: "quotes",
        reason: `Parla de la quota i porta el justificant simulat ${mail.receiptId}. No prova cap ingrés.`,
      };
    }
    if (!COURSE_RE.test(text)) {
      return {
        category: "revisar",
        reason: "Parla d'un pagament, però no diu alumne, curs ni porta justificant.",
      };
    }
    return { category: "quotes", reason: "Parla de la quota i indica el curs, sense justificant." };
  }
  if (topic === "altes") {
    return { category: "altes", reason: "Demana una alta o una renovació a l'AFA." };
  }
  return { category: "consultes", reason: "Pregunta per una activitat de l'AFA." };
}

export const DRAFT_MARK = "[ESBORRANY SIMULAT · no s'ha enviat]";
const DRAFT_SIGNATURE = "Salutacions,\nSecretaria AFA (demo amb dades inventades)";

/**
 * Short reply from fixed local rules. It never confirms a payment and never states a fact
 * the mail does not give: what the secretary must add is left as a «[Cal completar: …]» gap.
 */
export function buildDraft(mail: Mail, category: MailCategory): string {
  const body: Record<MailCategory, string> = {
    quotes: mail.receiptId
      ? `Hem rebut el justificant que ens heu fet arribar (${mail.receiptId}). Un justificant no acredita l'ingrés: la tresoreria el comprovarà amb l'extracte del banc i us direm alguna cosa quan estigui revisat.`
      : "Hem rebut el vostre missatge sobre la quota. Encara no us podem dir si el pagament consta: la tresoreria ho comprovarà amb l'extracte del banc. Si teniu el justificant, ens el podeu fer arribar.",
    altes:
      "Gràcies per l'interès en l'AFA. Hem pres nota de la vostra petició d'alta o renovació i us respondrem amb els passos a seguir. [Cal completar: passos i terminis]",
    consultes:
      "Gràcies per la consulta. La traslladem a la comissió d'activitats i us respondrem quan tinguem la informació. [Cal completar: resposta de la comissió]",
    revisar:
      "Gràcies pel missatge. Per poder-vos respondre bé, ens podríeu indicar el nom i el curs de l'alumne i de què es tracta exactament? De moment no podem donar per fet cap pagament ni cap tràmit.",
  };
  return `${DRAFT_MARK}\n\nBon dia,\n\n${body[category]}\n\n${DRAFT_SIGNATURE}`;
}

/** Applies the secretary's edits on top of the suggestions. An unedited draft follows the group. */
export function viewMails(mails: Mail[], edits: Record<string, MailEdit>): MailView[] {
  return mails.map((mail) => {
    const suggestion = suggestMail(mail);
    const edit = edits[mail.id];
    const category = edit?.category ?? suggestion.category;
    return {
      mail,
      suggestion,
      category,
      categoryEdited: edit?.category !== undefined && edit.category !== suggestion.category,
      draft: edit?.draft ?? buildDraft(mail, category),
      draftEdited: edit?.draft !== undefined,
    };
  });
}
