// Pure rules for the simulated «Secretaria» inbox: invented mails, a suggested group with a
// short reason, and a local draft reply. Nothing here reads or changes a movement, a receipt
// status, a confirmation or a total, and nothing is sent anywhere.
import { normalize } from "./matching";

export type MailCategory = "quotes" | "altes" | "consultes" | "centre" | "publicitat" | "revisar";

export const MAIL_CATEGORY_LABELS: Record<MailCategory, string> = {
  quotes: "Quotes i justificants",
  altes: "Altes i renovacions",
  consultes: "Consultes i activitats",
  centre: "Centre",
  publicitat: "Publicitat",
  revisar: "Per revisar",
};

export const MAIL_CATEGORY_ORDER: MailCategory[] = ["quotes", "altes", "consultes", "centre", "publicitat", "revisar"];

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

/** A date, timetable or agenda copied literally from the mail. Never inferred. */
export interface MailHighlight {
  label: string;
  value: string;
}

export interface MailView {
  mail: Mail;
  suggestion: MailSuggestion;
  category: MailCategory;
  categoryEdited: boolean;
  /** Empty when the rules suggest no reply and the secretary has written none. */
  draft: string;
  draftEdited: boolean;
  /** Only for «Centre»: what the mail itself says about date, timetable and agenda. */
  highlights: MailHighlight[];
  /** Only for «Publicitat»: what to do instead of replying. */
  advice: string | null;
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
  {
    id: "COR-007",
    date: "2027-01-11",
    sender: "Secretaria de l'Institut Exemple (fictícia)",
    subject: "Reunió de coordinació AFA–direcció, dimecres 20 de gener de 2027",
    body: "Us convoquem a la reunió trimestral de coordinació. Ordre del dia: ús del gimnàs per a extraescolars, calendari de festes i incidències del menjador. Confirmeu assistència.",
    receiptId: null,
  },
  {
    id: "COR-008",
    date: "2027-01-13",
    sender: "Direcció de l'Institut Exemple (fictícia)",
    subject: "Circular de mostra: jornada intensiva el 22 de gener de 2027",
    body: "Divendres 22 de gener, de 9.00 a 13.30. Us demanem que ho comuniqueu a les famílies sòcies.",
    receiptId: null,
  },
  {
    id: "COR-009",
    date: "2027-01-14",
    sender: "Editorial Exemple (fictícia)",
    subject: "Descompte del 20% en material escolar per a AFA",
    body: "Oferta exclusiva per a associacions de famílies. Només aquesta setmana.",
    receiptId: null,
  },
  {
    id: "COR-010",
    date: "2027-01-15",
    sender: "Assegurances Exemple (fictícia)",
    subject: "Renova l'assegurança de responsabilitat civil de la teva AFA",
    body: "Demana pressupost sense compromís.",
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

type Topic = "quotes" | "altes" | "consultes";

const TOPIC_WORDS: Record<Topic, string[]> = {
  quotes: ["quota", "quotes", "justificant", "pagament", "pagar", "pagada", "pagat", "transferencia", "rebut", "bizum"],
  altes: ["alta", "altes", "soci", "socis", "socia", "renovar", "renovacio", "inscriure", "inscripcio", "baixa"],
  consultes: ["extraescolar", "extraescolars", "activitat", "activitats", "robotica", "horari", "places", "acollida", "casal", "taller"],
};

const TOPIC_NAMES: Record<Topic, string> = {
  quotes: "quota o pagament",
  altes: "alta o renovació",
  consultes: "activitats",
};

const COURSE_RE = /(?<![a-z0-9])(p[345]|[1-6](r|n|t|e))(?![a-z0-9])/;

// A notice from the school or a commercial offer is recognised by its form, before its topic:
// a meeting agenda may mention «extraescolars» without being a family's question.
const CENTRE_WORDS = ["reunio", "convoquem", "convocatoria", "circular", "direccio", "coordinacio"];
const AD_WORDS = ["oferta", "descompte", "promocio", "pressupost", "asseguranca", "exclusiva"];

function mailWords(mail: Mail): Set<string> {
  return new Set(normalize(`${mail.subject} ${mail.body}`).split(" ").filter(Boolean));
}

const has = (words: Set<string>, list: string[]) => list.some((w) => words.has(w));

const MONTHS = "gener|febrer|març|abril|maig|juny|juliol|agost|setembre|octubre|novembre|desembre";
const DATE_RE = new RegExp(
  `(?:(?:dilluns|dimarts|dimecres|dijous|divendres|dissabte|diumenge)\\s+)?\\d{1,2}\\s+(?:de\\s+|d')(?:${MONTHS})\\s+de\\s+\\d{4}`,
  "i",
);
const TIME_RE = /de\s+\d{1,2}[.:]\d{2}\s+a\s+\d{1,2}[.:]\d{2}/i;
const AGENDA_RE = /ordre del dia:\s*([^.]+)\./i;

/** Copies the full date, the timetable and the agenda the mail states. Nothing is deduced. */
export function mailHighlights(mail: Mail): MailHighlight[] {
  const text = `${mail.subject}. ${mail.body}`;
  const out: MailHighlight[] = [];
  const date = DATE_RE.exec(text)?.[0];
  if (date) out.push({ label: "Data", value: date.toLowerCase() });
  const time = TIME_RE.exec(text)?.[0];
  if (time) out.push({ label: "Horari", value: time.toLowerCase() });
  const agenda = AGENDA_RE.exec(text)?.[1];
  if (agenda) out.push({ label: "Ordre del dia", value: agenda.trim() });
  return out;
}

/** Suggests a group from local keyword rules. Anything unclear goes to «Per revisar». */
export function suggestMail(mail: Mail): MailSuggestion {
  const text = normalize(`${mail.subject} ${mail.body}`);
  const words = mailWords(mail);
  const fromCentre = has(words, CENTRE_WORDS);
  const isAd = has(words, AD_WORDS);
  if (fromCentre && isAd) {
    return {
      category: "revisar",
      reason: "Sembla alhora un avís del centre i una oferta comercial: cal llegir-lo.",
    };
  }
  if (isAd) {
    return { category: "publicitat", reason: "És una oferta comercial: no demana cap tràmit de l'AFA." };
  }
  if (fromCentre) {
    const found = mailHighlights(mail).map((h) => h.label.toLowerCase());
    return {
      category: "centre",
      reason:
        found.length > 0
          ? `Avís del centre que indica ${found.join(" i ")}.`
          : "Avís del centre, sense cap data reconeguda al text.",
    };
  }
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
 * One blank line always separates the text from the signature.
 */
function centreDraft(mail: Mail): string {
  const words = mailWords(mail);
  const found = mailHighlights(mail);
  const date = found.find((h) => h.label === "Data")?.value;
  const time = found.find((h) => h.label === "Horari")?.value;
  if (has(words, ["reunio", "convoquem", "convocatoria", "assistencia"])) {
    const when = date ? ` ${/^\d/.test(date) ? "del" : "de"} ${date}` : " [Cal completar: data]";
    return `Hem rebut la convocatòria de la reunió${when}. L'assistència de l'AFA depèn de la disponibilitat de la junta, que encara no s'ha consultat: aquest missatge no confirma l'assistència. Si la junta hi pot assistir, us ho farem saber. [Cal completar: disponibilitat de la junta i qui hi assistiria]`;
  }
  if (has(words, ["circular", "comuniqueu"])) {
    const notice = mail.subject.replace(/^circular[^:]*:\s*/i, "");
    return `Text proposat per a les famílies sòcies, per revisar abans de difondre (fictici, no s'ha difós):\n\n«El centre ens fa arribar aquest avís: ${notice}.${time ? ` Horari: ${time}.` : ""}»\n\n[Cal revisar: comproveu la data i l'horari amb la circular abans de difondre res]`;
  }
  return "Hem rebut la vostra comunicació. La junta de l'AFA la revisarà i us respondrem. [Cal completar: resposta de la junta]";
}

/** For «Publicitat» there is nothing to send: a short note says what to do instead. */
export function buildAdvice(mail: Mail, category: MailCategory): string | null {
  if (category !== "publicitat") return null;
  if (has(mailWords(mail), ["asseguranca", "venciment"])) {
    return "No cal resposta ara. Revisa-ho només si s'acosta el venciment de l'assegurança actual: el correu no en diu cap data i aquí no se'n dedueix cap. No s'ha demanat cap pressupost, ni s'ha arxivat ni enviat res.";
  }
  return "No cal resposta. No s'ha generat cap esborrany, ni s'ha arxivat ni enviat res.";
}

export function buildDraft(mail: Mail, category: MailCategory): string {
  // Advertising gets no reply at all: nothing is generated to send.
  if (category === "publicitat") return "";
  const body: Record<Exclude<MailCategory, "publicitat">, string> = {
    quotes: mail.receiptId
      ? `Hem rebut el justificant que ens heu fet arribar (${mail.receiptId}). Un justificant no acredita l'ingrés: la tresoreria el comprovarà amb l'extracte del banc i us direm alguna cosa quan estigui revisat.`
      : "Hem rebut el vostre missatge sobre la quota. Encara no us podem dir si el pagament consta: la tresoreria ho comprovarà amb l'extracte del banc. Si teniu el justificant, ens el podeu fer arribar.",
    altes:
      "Gràcies per l'interès en l'AFA. Hem pres nota de la vostra petició d'alta o renovació i us respondrem amb els passos a seguir. [Cal completar: passos i terminis]",
    consultes:
      "Gràcies per la consulta. La traslladem a la comissió d'activitats i us respondrem quan tinguem la informació. [Cal completar: resposta de la comissió]",
    centre: centreDraft(mail),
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
      highlights: category === "centre" ? mailHighlights(mail) : [],
      advice: buildAdvice(mail, category),
    };
  });
}
