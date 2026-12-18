/**
 * Startpakket: vier kant-en-klare varianten zodat een nieuwe campagne meteen kan draaien.
 * Volgens de 5 regels (/playbook): kort, geen zelfintroductie, vraag om een reply, alleen publieke signalen,
 * nooit suggereren dat we hun app getest hebben. Elke variant is in het CRM aan te passen.
 * Geen {{vibe_hook}}: ze draaien zonder handwerk. Wil je een persoonlijke hook, maak dan een variant met "vereist hook".
 */
export type StarterStep = { channel: string; delayDays: number; body: string };
export type StarterVariant = {
  key: string; name: string; hypothesis: string; subject: string; format: string;
  angle: string; offer: string; roles: string[]; tiers: string[]; testedVariable: string; steps: StarterStep[];
};

const visit: StarterStep = { channel: "linkedin_visit", delayDays: 0, body: "" };
const connect: StarterStep = {
  channel: "linkedin_connect", delayDays: 2,
  body: "Hoi {{first_name}}, ik mailde je net over security van apps die snel gebouwd worden. Mag ik hier ook connecten?",
};
const dmScan: StarterStep = {
  channel: "linkedin_dm", delayDays: 2,
  body: "Hoi {{first_name}}, voor als het handig is: hier vraag je de gratis pre-scan aan waar ik over mailde. Domein invullen, wij kijken mee met wat een browser ook ziet, en je krijgt binnen een werkdag een kort rapport. Iets voor jullie?\n\n{{scan_link}}",
};
const breakup: StarterStep = {
  channel: "email", delayDays: 4,
  body: "{{first_name}}, laatste mail hierover, beloofd.\n\nSpeelt security nu gewoon niet bij {{company}}? Helemaal prima, laat het even weten en ik laat je met rust. Of ligt het bij iemand anders?",
};

export const STARTER_VARIANTS: StarterVariant[] = [
  {
    key: "A", name: "Founder · klant of investeerder vraagt erom", format: "nine_word", angle: "due_diligence", offer: "vraag",
    roles: ["founder"], tiers: [], testedVariable: "angle",
    hypothesis: "Founders reageren op de zakelijke vraag (klant/investeerder wil een rapport), niet op techniek.",
    subject: "vraag over {{company}}",
    steps: [
      visit,
      { channel: "email", delayDays: 1, body: "Hoi {{first_name}},\n\nGrote klanten en investeerders vragen vroeg of laat: is jullie app ooit door iemand van buiten bekeken?\n\nWat antwoorden jullie dan nu: een rapport, of een eerlijk \"nog niet\"?" },
      connect,
      { channel: "email", delayDays: 3, body: "{{first_name}}, nog één gedachte: de meeste teams die we spreken parkeren dit bij \"na de volgende release\". Begrijpelijk.\n\nZal ik je de link sturen voor een gratis pre-scan? Kort rapport binnen een werkdag, en je hebt iets om te laten zien als die vraag komt." },
      dmScan,
      breakup,
    ],
  },
  {
    key: "B", name: "CTO · snel gebouwd, wie kijkt mee?", format: "nine_word", angle: "snel_gebouwd", offer: "zelfscan",
    roles: ["tech"], tiers: [], testedVariable: "angle",
    hypothesis: "Tech-mensen reageren op de eerlijke vraag wie er naast het bouwen naar security kijkt.",
    subject: "wie kijkt er mee bij {{company}}?",
    steps: [
      visit,
      { channel: "email", delayDays: 1, body: "Hoi {{first_name}},\n\nEerlijke vraag: wie kijkt er bij {{company}} naar security als er een feature in een middag live gaat?\n\nJij, naast al het andere, of iemand van buiten?" },
      connect,
      { channel: "email", delayDays: 3, body: "{{first_name}}, veel teams bouwen nu deels met AI (Cursor, Lovable, Copilot). Snel, maar dingen als row-level security of een key in de frontend glippen er dan makkelijk tussendoor.\n\nZal ik je de link sturen voor een gratis pre-scan? We kijken alleen naar wat een browser ook ziet, en je krijgt een kort rapport." },
      dmScan,
      breakup,
    ],
  },
  {
    key: "D", name: "CTO · pre-scan-link direct", format: "teardown", angle: "snel_gebouwd", offer: "zelfscan",
    roles: ["tech"], tiers: [], testedVariable: "link",
    hypothesis: "Zelfde vraag als B, maar met de pre-scan-link meteen erbij: levert dat meer warme leads op, of juist minder replies?",
    subject: "wie kijkt er mee bij {{company}}?",
    steps: [
      visit,
      { channel: "email", delayDays: 1, body: "Hoi {{first_name}},\n\nEerlijke vraag: wie kijkt er bij {{company}} naar security als er een feature in een middag live gaat?\n\nWil je weten waar je staat: hier vraag je een gratis pre-scan aan, met binnen een werkdag een kort rapport.\n{{scan_link}}\n\nOf is dat al geregeld?" },
      connect,
      { channel: "email", delayDays: 3, body: "{{first_name}}, nog interesse in die gratis pre-scan? Als je hem aanvraagt, lopen we de uitkomst daarna samen in een kwartier door." },
      { channel: "linkedin_dm", delayDays: 2, body: "Hoi {{first_name}}, ik mailde je over de gratis pre-scan. Speelt security nu gewoon niet, ook prima. Laat je het even weten?" },
      breakup,
    ],
  },
  {
    key: "C", name: "Mailcheck · gratis DNS-fix", format: "bad_review", angle: "mail_spoof", offer: "fix",
    roles: ["founder"], tiers: [], testedVariable: "offer",
    hypothesis: "Iets concreets en controleerbaars weggeven (de DNS-fix) levert meer replies op dan een vraag.",
    subject: "{{domain}} en jullie mail",
    steps: [
      visit,
      { channel: "email", delayDays: 1, body: "Hoi {{first_name}},\n\nKleine, maar wel handig om te weten: {{mail_finding}}. Dat staat gewoon in de publieke DNS, en het maakt het makkelijker om mail te sturen die van @{{domain}} lijkt te komen.\n\nZal ik je de regels sturen die dat dichtzetten?" },
      connect,
      { channel: "email", delayDays: 3, body: "{{first_name}}, zal ik ze gewoon sturen? Wie jullie DNS beheert, heeft het in tien minuten gefixt.\n\nWe doen ook de vibe check van apps zelf, maar dat is voor later." },
      dmScan,
      breakup,
    ],
  },
  {
    key: "E", name: "security.txt · waar meld je een lek?", format: "bad_review", angle: "geen_meldpunt", offer: "fix",
    roles: ["tech", "founder_tech"], tiers: [], testedVariable: "angle",
    hypothesis: "Een ontbrekende of verlopen security.txt is concreet, controleerbaar en raakt precies de vibe check: werkt beter bij de CTO dan een algemene vraag.",
    subject: "lek melden bij {{company}}?",
    steps: [
      visit,
      { channel: "email", delayDays: 1, body: "Hoi {{first_name}},\n\nKleine check: {{securitytxt_finding}}.\n\nDat is een bestandje van een paar regels op jullie domein (security.txt, het NCSC raadt het aan). Zal ik je een voorbeeld sturen dat je zo kunt plaatsen?" },
      connect,
      { channel: "email", delayDays: 3, body: "{{first_name}}, zal ik hem gewoon sturen? Vijf minuten werk.\n\nEn als je wilt weten wat iemand die gaat zoeken als eerste vindt in jullie app: daar doen we de vibe check voor." },
      dmScan,
      breakup,
    ],
  },
];
