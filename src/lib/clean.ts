/**
 * Rules for the List Cleaner: sort a messy list of emails into groups worth
 * keeping and groups to drop. Pure and offline. It judges how an address is
 * written; it cannot tell whether the mailbox exists.
 */

export type Group = "business" | "personal" | "team" | "typo" | "throwaway" | "broken";

export interface CleanRow {
  email: string;
  /** Corrected address, for the "typo" group. */
  fix?: string;
  /** What is wrong with it, for the "broken" group. */
  why?: string;
}

export interface CleanResult {
  groups: Record<Group, CleanRow[]>;
  /** Repeats that were dropped, ignoring upper and lower case. */
  duplicates: number;
}

const words = (s: string) => s.trim().split(/\s+/);

// --- Misspelled domains -----------------------------------------------------
// A wrong "correction" sends mail to a stranger, so these rules stay narrow:
// only one-key slips in the big providers' names, and endings that don't exist.

const PROVIDERS: Record<string, string[]> = {
  gmail: ["com"],
  googlemail: ["com"],
  icloud: ["com"],
  protonmail: ["com"],
  yahoo: ["com", "co.uk", "co.in", "ca", "de", "es", "fr", "it"],
  hotmail: ["com", "co.uk", "de", "es", "fr", "it"],
  outlook: ["com", "de", "es", "fr", "it"],
};

/** Slips the generator below doesn't cover: a neighbouring key or a swapped sound. */
const OTHER_SLIPS: Record<string, string> = {
  "gnail.com": "gmail.com", "gmaik.com": "gmail.com", "gmaul.com": "gmail.com", "gmsil.com": "gmail.com",
  "gemail.com": "gmail.com", "gamail.com": "gmail.com", "gimail.com": "gmail.com",
  "hotnail.com": "hotmail.com", "hotmaul.com": "hotmail.com", "hotmsil.com": "hotmail.com",
  "outlock.com": "outlook.com", "iclould.com": "icloud.com", "iclound.com": "icloud.com", "yahho.com": "yahoo.com",
};

/** Lookalikes on ordinary mailbox hosting, so real people may use them. Never "correct"
 *  these. Every name the rules produce was looked up in DNS in December 2026. */
const REAL_LOOKALIKES = words(
  `gail.com gmqil.com iclod.com icould.com iloud.com outlool.com protomail.com uotlook.com
  homail.es homail.it hootmail.it hotmai.de hotmaiil.co.uk hotmial.fr ouutlook.es`,
);

/** Endings that don't exist (checked in DNS), so whatever was meant, it wasn't this. */
const WRONG_ENDINGS = new Map(Object.entries({
  con: "com", cmo: "com", ocm: "com", comm: "com", vom: "com", xom: "com", cpm: "com", clm: "com", coom: "com", cim: "com", conm: "com",
  nte: "net", ney: "net", nett: "net", ogr: "org", orgg: "org",
}));

const MISSPELLED = new Map<string, string>(Object.entries(OTHER_SLIPS));
for (const [name, endings] of Object.entries(PROVIDERS)) {
  const slips = new Set<string>();
  for (let i = 0; i < name.length; i++) {
    // Not the first letter: that turns gmail.com into mail.com, a real provider.
    if (i > 0) slips.add(name.slice(0, i) + name.slice(i + 1));
    slips.add(name.slice(0, i) + name[i] + name.slice(i));
    if (i < name.length - 1) slips.add(name.slice(0, i) + name[i + 1] + name[i] + name.slice(i + 2));
  }
  slips.delete(name); // swapping the two o's in yahoo changes nothing
  for (const end of endings) {
    for (const slip of slips) MISSPELLED.set(`${slip}.${end}`, `${name}.${end}`);
    MISSPELLED.set(name + end.replace(".", ""), `${name}.${end}`); // gmailcom
  }
  for (const end of ["cm", "om"]) MISSPELLED.set(`${name}.${end}`, `${name}.com`);
  // These only exist as .com. Yahoo and the others have country versions, so
  // "yahoo" or "yahoo.co" could mean several of them.
  if (endings.length === 1) for (const cut of ["", ".co", ".c"]) MISSPELLED.set(name + cut, `${name}.com`);
}
for (const real of REAL_LOOKALIKES) MISSPELLED.delete(real);

/** The domain that was probably meant, or null when it looks right as written. */
export function fixDomain(domain: string): string | null {
  const dot = domain.lastIndexOf(".");
  const ending = dot > 0 ? WRONG_ENDINGS.get(domain.slice(dot + 1)) : undefined;
  const known = ending ? domain.slice(0, dot + 1) + ending : domain;
  return MISSPELLED.get(known) ?? (ending ? known : null);
}

// --- Kinds of address -------------------------------------------------------

/** Shared inboxes. Compared with the whole name, so "salesman@" is a person. */
const TEAM = new Set(
  words(`
  info information contact contactus hello hi mail email office team enquiries enquiry inquiries inquiry general
  sales marketing press media pr news newsletter partners partnerships events advertising ads
  support help helpdesk service services customerservice customercare customersupport care feedback complaints
  admin administrator administration webmaster postmaster hostmaster root abuse security it itsupport web website
  noreply donotreply notifications notification alerts mailer mailerdaemon subscribe unsubscribe bounce bounces
  billing accounts accounting accountspayable accountsreceivable finance invoice invoices payments payroll orders order
  purchasing procurement hr humanresources jobs careers career recruitment recruiting legal privacy compliance
  reception frontdesk reservations reservation booking bookings shop store
  kontakt buero vertrieb contacto ventas contato vendas comercial atendimento commercial accueil contatti`),
);

/** Common throwaway inboxes. New ones appear daily, so this can't be complete. */
const THROWAWAY = new Set(
  words(`
  10minutemail.com 10minutemail.net 20minutemail.com 33mail.com anonbox.net burnermail.io byom.de crazymailing.com
  discard.email discardmail.com dispostable.com dropmail.me emailfake.com emailondeck.com fakeinbox.com fakemail.net
  fakemailgenerator.com getairmail.com getnada.com grr.la guerrillamail.biz guerrillamail.com guerrillamail.de
  guerrillamail.info guerrillamail.net guerrillamail.org guerrillamailblock.com harakirimail.com incognitomail.com
  inboxkitten.com jetable.org mail-temp.com mail.tm mailcatch.com maildrop.cc mailexpire.com mailinator.com
  mailinator.net mailinator2.com mailnesia.com mailnull.com mailpoof.com mailsac.com mailtemp.net meltmail.com
  minuteinbox.com mintemail.com moakt.cc moakt.com mohmal.com mt2015.com mytemp.email mytrashmail.com nada.email
  notsharingmy.info owlymail.com pokemail.net sharklasers.com sogetthis.com spam4.me spambog.com spambox.us
  spamgourmet.com spamex.com spamfree24.org spamspot.com temp-mail.io temp-mail.org tempail.com tempemail.net
  tempinbox.com tempmail.com tempmail.dev tempmail.net tempmailaddress.com tempmailo.com tempr.email
  thankyou2010.com throwawaymail.com tmail.ws tmpmail.net tmpmail.org trash-mail.com trashmail.com trashmail.de
  trashmail.me trashmail.net trashymail.com wegwerfemail.de wegwerfmail.de wegwerfmail.net yopmail.com yopmail.fr
  yopmail.net zippymail.info`),
);

/** Personal mailboxes missing from the provider rules, which cover the rest. */
const PERSONAL = words(`
  gmail.com googlemail.com icloud.com me.com mac.com proton.me protonmail.com protonmail.ch pm.me fastmail.com fastmail.fm
  hey.com mail.com email.com zohomail.com tutanota.com tuta.io tuta.com web.de t-online.de msn.com mail.ru ya.ru
  163.com 126.com yeah.net sina.com naver.com daum.net hanmail.net nate.com rediffmail.com comcast.net att.net
  sbcglobal.net cox.net charter.net earthlink.net optonline.net orange.fr wanadoo.fr free.fr libero.it virgilio.it
  uol.com.br bol.com.br terra.com.br seznam.cz wp.pl onet.pl`);
/** Providers with a version per country: yahoo.fr, hotmail.co.uk, live.com.au. */
const PERSONAL_FAMILY = /^(yahoo|ymail|rocketmail|hotmail|live|outlook|aol|gmx|yandex)\.(com|net|[a-z]{2}|com?\.[a-z]{2})$/;

// --- One address ------------------------------------------------------------

const NAME = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN = /^([\p{L}\p{N}]([\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+(\p{L}{2,}|xn--[a-z0-9-]+)$/u;
const FILE = /\.(png|jpe?g|gif|webp|svg|css|js)$/; // logo@2x.png, common in scraped lists

function problem(name: string, domain: string, extra: boolean): string | null {
  if (extra) return "More than one @";
  if (!name) return "Nothing before the @";
  if (!domain) return "Nothing after the @";
  if (FILE.test(domain)) return "A file name, not an email";
  if (name.length > 64 || domain.length > 253) return "Too long";
  if (!NAME.test(name)) return /^\.|\.$|\.\./.test(name) ? "Misplaced dot" : "Characters an email can’t have";
  if (!domain.includes(".")) return "No ending, such as .com";
  if (!DOMAIN.test(domain)) return "The part after the @ isn’t valid";
  return null;
}

/** Judge one word from a list. Null means it wasn't meant to be an email. */
export function checkEmail(word: string, personal: Set<string>): (CleanRow & { group: Group }) | null {
  if (!word.includes("@") || word.includes("://") || word.includes("/@")) return null;
  let s = word.toLowerCase();
  s = s.match(/<([^<>]*@[^<>]*)/)?.[1] ?? s; // Jane<jane@acme.com>
  s = s.replace(/^(mailto:|%20|["'“‘`([{])+/, "").replace(/["'”’`)\]}>.!?:]+$/, "");
  if (/^@[^.]*$/.test(s)) return null; // @handle
  const at = s.indexOf("@");
  // Drop a mailto subject, or a password stuck to the address.
  s = s.slice(0, at) + s.slice(at).replace(/[:?].*$/, "");

  const [name, domain = "", ...rest] = s.split("@");
  const fixed = rest.length ? null : fixDomain(domain);
  const why = problem(name, fixed ?? domain, rest.length > 0);
  if (why) return { group: "broken", email: s, why };
  if (fixed) return { group: "typo", email: s, fix: `${name}@${fixed}` };
  if (THROWAWAY.has(domain) || THROWAWAY.has(domain.split(".").slice(-2).join("."))) return { group: "throwaway", email: s };
  if (TEAM.has(name.replace(/\+.*$/, "").replace(/[._-]|\d+$/g, ""))) return { group: "team", email: s };
  if (personal.has(domain) || PERSONAL_FAMILY.test(domain)) return { group: "personal", email: s };
  return { group: "business", email: s };
}

// --- The whole list ---------------------------------------------------------

/**
 * Clean a pasted list or a whole CSV. Words without an @ are ignored, so other
 * columns don't matter. `pause` runs every few milliseconds with the share done
 * (0 to 1); returning a promise lets the page redraw during a big list.
 */
export async function cleanList(
  text: string,
  morePersonal: Iterable<string> = [],
  pause?: (share: number) => Promise<void> | void,
): Promise<CleanResult> {
  const personal = new Set([...PERSONAL, ...morePersonal]);
  const groups: CleanResult["groups"] = { business: [], personal: [], team: [], typo: [], throwaway: [], broken: [] };
  const seen = new Set<string>();
  let duplicates = 0;

  const WORD = /[^\s,;|]+/g;
  let last = performance.now();
  let n = 0;
  for (let m = WORD.exec(text); m; m = WORD.exec(text)) {
    const row = checkEmail(m[0], personal);
    if (row) {
      const { group, ...rest } = row;
      if (seen.has(row.email)) duplicates++;
      else {
        seen.add(row.email);
        groups[group].push(rest);
      }
    }
    if (++n % 1000 === 0 && performance.now() - last > 30) {
      await pause?.(WORD.lastIndex / text.length);
      last = performance.now();
    }
  }

  // Once corrected, a typo can match an address already in the list.
  groups.typo = groups.typo.filter(({ fix }) => {
    if (seen.has(fix!)) return void duplicates++;
    return seen.add(fix!);
  });
  return { groups, duplicates };
}
