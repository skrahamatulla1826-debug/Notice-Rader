/**
 * NoticeRadar rule engine
 * Deterministic, dependency-free notice splitting, classification,
 * deadline extraction, ranking, digest building and calendar export.
 */

const DAY_MS = 86_400_000;
const MAX_YEAR = 2200;
const MIN_YEAR = 1900;

const MONTH_INDEX = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const MONTH_PATTERN =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

const CATEGORY_META = {
  urgent: {
    id: "urgent",
    label: "Urgent",
    detail: "Exams & fees",
    base: 60,
  },
  placement: {
    id: "placement",
    label: "Placements",
    detail: "Jobs & drives",
    base: 46,
  },
  changes: {
    id: "changes",
    label: "Holidays & changes",
    detail: "Schedule shifts",
    base: 34,
  },
  general: {
    id: "general",
    label: "General",
    detail: "Everything else",
    base: 18,
  },
};

const CATEGORY_RULES = {
  urgent: [
    { label: "exam fee", re: /\bexam(?:ination)?\s+(?:fee|fees|form|forms|registration)\b/i, weight: 9 },
    { label: "hall ticket", re: /\b(?:hall\s*ticket|admit\s*card|exam\s*centre|exam\s*center)\b/i, weight: 8 },
    { label: "revaluation", re: /\b(?:revaluation|re-?checking|photocopy\s+of\s+answer|answer\s+script)\b/i, weight: 7 },
    { label: "exam", re: /\bexam(?:ination)?s?\b/i, weight: 5 },
    { label: "fee", re: /\bfees?\b/i, weight: 5 },
    { label: "arrear", re: /\b(?:arrears?|backlogs?|supplementary|compartment|re-?exam)\b/i, weight: 5 },
    { label: "semester", re: /\b(?:semester|internal\s+(?:assessment|marks?)|viva|practical\s+exam)\b/i, weight: 3 },
    { label: "result", re: /\b(?:results?|grade\s+card|marksheet)\b/i, weight: 2 },
    { label: "exam rules", re: /\b(?:malpractice|question\s+paper|invigilator)\b/i, weight: 2 },
  ],
  placement: [
    { label: "campus drive", re: /\b(?:campus\s+(?:drive|placement|recruitment)|placement\s+drive|recruitment\s+drive)\b/i, weight: 10 },
    { label: "placement", re: /\bplacements?\b/i, weight: 7 },
    { label: "pre-placement talk", re: /\bpre[-\s]?placement\s+talk\b/i, weight: 7 },
    { label: "internship", re: /\bintern(?:ship|ship)?s?\b/i, weight: 6 },
    { label: "interview", re: /\b(?:interviews?|aptitude\s+test|group\s+discussion|hr\s+round|technical\s+round)\b/i, weight: 5 },
    { label: "recruitment", re: /\b(?:recruitment|recruiters?|hiring|hiring\s+drive)\b/i, weight: 5 },
    { label: "resume", re: /\b(?:resume|curriculum\s+vitae|cv)\b/i, weight: 4 },
    { label: "walk-in", re: /\bwalk[-\s]?in\b/i, weight: 4 },
    { label: "job", re: /\b(?:jobs?|offer\s+letter|appointment\s+letter|package|lpa)\b/i, weight: 3 },
    { label: "company", re: /\b(?:company|companies|corporate)\b/i, weight: 2 },
  ],
  changes: [
    { label: "holiday", re: /\b(?:holidays?|vacation|festival\s+break|day\s+off)\b/i, weight: 6 },
    { label: "rescheduled", re: /\b(?:rescheduled?|postponed?|cancelled?|canceled?|preponed?)\b/i, weight: 6 },
    { label: "timetable", re: /\b(?:time\s*table|schedule|timings?)\b/i, weight: 5 },
    { label: "no classes", re: /\b(?:no\s+classes|classes?\s+suspended|suspended\s+classes|working\s+day)\b/i, weight: 6 },
    { label: "closed", re: /\b(?:college|institution|campus|library|office)\s+(?:will\s+)?(?:remain\s+)?clos(?:ed|ure)\b/i, weight: 5 },
    { label: "schedule change", re: /\b(?:change\s+in|revised|revised?\s+(?:schedule|timing|timetable)|shifted|venue\s+change)\b/i, weight: 5 },
    { label: "venue", re: /\b(?:venue|room\s+no|location)\b/i, weight: 2 },
    { label: "festival", re: /\b(?:diwali|deepavali|pongal|eid|christmas|new\s+year|independence\s+day|republic\s+day|holi|onam)\b/i, weight: 3 },
  ],
};

const PRIORITY_RULES = [
  { label: "last date", re: /\blast\s+date\b/i, weight: 11 },
  { label: "deadline", re: /\bdead\s?line\b/i, weight: 11 },
  { label: "final reminder", re: /\bfinal\s+(?:reminder|notice)\b/i, weight: 10 },
  { label: "due date", re: /\bdue\s+date\b/i, weight: 9 },
  { label: "on or before", re: /\bon\s+or\s+before\b/i, weight: 8 },
  { label: "no later than", re: /\b(?:no|not)\s+later\s+than\b/i, weight: 8 },
  { label: "urgent", re: /\burgent(?:ly)?\b/i, weight: 7 },
  { label: "immediately", re: /\bimmediately\b/i, weight: 7 },
  { label: "late fee", re: /\blate\s+(?:fee|fine|penalty)\b/i, weight: 7 },
  { label: "today", re: /\btoday\b/i, weight: 6 },
  { label: "tomorrow", re: /\btomorrow\b/i, weight: 5 },
  { label: "mandatory", re: /\b(?:mandatory|compulsory)\b/i, weight: 5 },
  { label: "register", re: /\b(?:register|registration)\b/i, weight: 4 },
  { label: "submit", re: /\b(?:submit|upload|send|apply|payment)\b/i, weight: 4 },
  { label: "limited seats", re: /\blimited\s+(?:seats|slots)\b/i, weight: 4 },
  { label: "penalty", re: /\b(?:penalty|fine)\b/i, weight: 3 },
  { label: "important", re: /\b(?:important|attention|note)\b/i, weight: 1 },
];

const DEADLINE_CUES = [
  {
    re: /\b(?:last\s+date|last\s+day|closing\s+date|final\s+date|deadline|due\s+date)\b/gi,
    label: "Last date",
    weight: 12,
  },
  {
    re: /\b(?:on\s+or\s+before|no\s+later\s+than|not\s+later\s+than|latest\s+by|due\s+(?:on|by))\b/gi,
    label: "Due date",
    weight: 11,
  },
  {
    re: /\b(?:submit|register|apply|pay|upload|send|complete|renew|confirm|respond)\b[^.\n]{0,38}?\b(?:by|before)\b/gi,
    label: "Due date",
    weight: 10,
  },
  {
    re: /\b(?:is|are)\s+(?:the\s+)?(?:last\s+date|deadline|due)\b/gi,
    label: "Last date",
    weight: 10,
  },
  {
    re: /\b(?:by|before)\s*$/gi,
    label: "Due date",
    weight: 8,
  },
];

const EVENT_CUES = [
  /\b(?:will\s+be\s+held|is\s+scheduled|are\s+scheduled|scheduled\s+on|held\s+on)\b/gi,
  /\b(?:exam(?:ination)?s?|classes|event|drive|interview|workshop|seminar|meeting)\b[^.\n]{0,24}?\b(?:on|from|starts?|begins?)\b/gi,
  /\b(?:holiday|closed|closure|commences?|begins?|starts?)\s+(?:on|from)\b/gi,
  /\b(?:effective|valid|applicable|with\s+effect)\s+from\b/gi,
];

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "by", "for",
  "from", "has", "have", "in", "is", "it", "its", "of", "on", "or", "our",
  "please", "students", "student", "that", "the", "their", "this", "to",
  "was", "were", "will", "with", "you", "your", "all", "dear", "kindly",
  "forwarded", "forward", "notice", "circular", "regards", "thanks", "thank",
]);

const FORWARD_LINE_RE =
  /^\s*[\[(]?\s*(?:forwarded(?:\s+(?:as\s+received|many\s+times|\d+\s+times))?|fw|fwd)\s*[\])]?\s*:?\s*$/i;

const WHATSAPP_PREFIX_RE =
  /^\s*\[?(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}),?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\]?\s*(?:-\s*)?[^:\n]{1,80}:\s*/i;

/**
 * Split a notice dump into individual notices.
 * Blank lines or separator lines are treated as notice boundaries. WhatsApp
 * export headers are understood. A single dense block is heuristically split
 * when most lines independently look like notices.
 */
export function splitNotices(raw) {
  if (typeof raw !== "string") return [];
  let text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").trim();
  if (!text) return [];

  // Handle pasted WhatsApp chat exports by splitting at message headers.
  const waLines = text.split("\n");
  const waCount = waLines.filter((line) => WHATSAPP_PREFIX_RE.test(line)).length;
  if (waCount >= 1) {
    const messages = [];
    let current = null;
    for (const line of waLines) {
      const match = line.match(WHATSAPP_PREFIX_RE);
      if (match) {
        if (current) messages.push(current.join("\n"));
        current = [line.slice(match[0].length)];
      } else if (current) {
        current.push(line);
      }
    }
    if (current) messages.push(current.join("\n"));
    if (messages.length) text = messages.join("\n\n");
  }

  text = text
    .split("\n")
    .filter((line) => !FORWARD_LINE_RE.test(line))
    .join("\n")
    .replace(/^\s*(?:fw|fwd|forwarded)\s*:\s*/i, "")
    .replace(/\n\s*[-=_*]{3,}\s*\n/g, "\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!text) return [];

  let blocks = text.split(/\n\s*\n+/).map(cleanChunk).filter(Boolean);
  if (blocks.length > 1) return blocks;

  const lines = blocks[0]
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length <= 1) return blocks;

  const noticeLike = lines.filter((line) => {
    return (
      /^(?:[•●▪◦*]|\d{1,2}[.)-])\s+/.test(line) ||
      /^(?:notice|circular|urgent|reminder|update|important)\b/i.test(line) ||
      /\b(?:last\s+date|deadline|exam|placement|holiday|fee|timetable|reschedul|postpon|interview)\b/i.test(line) ||
      extractDateCandidates(line, new Date()).length > 0
    );
  }).length;

  if (noticeLike >= 2 && noticeLike / lines.length >= 0.6) {
    return lines.map(cleanChunk).filter(Boolean);
  }

  return blocks;
}

function cleanChunk(chunk) {
  let value = chunk
    .replace(/\r/g, "")
    .split("\n")
    .filter((line) => !FORWARD_LINE_RE.test(line))
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .trim();

  // Strip repeated forward labels from the beginning of the chunk.
  value = value.replace(/^(?:\s*(?:fw|fwd|forwarded)\s*:\s*)+/i, "");
  value = value.replace(/^\[?\s*forwarded\s+as\s+received\s*\]?\s*:?\s*/i, "");
  return value.trim();
}

/**
 * Remove exact and near-duplicate forwards. Different explicit dates are
 * treated as different notices even if the surrounding text is similar.
 */
export function dedupeNotices(chunks, now = new Date()) {
  const unique = [];
  const seen = new Set();
  let duplicateCount = 0;

  for (const chunk of chunks) {
    const normalized = normalizeForDuplicate(chunk);
    if (!normalized) continue;

    const tokens = tokenise(normalized);
    const dateKeys = [...new Set(extractDateCandidates(chunk, now).map((d) => d.dateKey))].sort().join("|");

    let isDuplicate = seen.has(normalized);

    if (!isDuplicate && tokens.size >= 4) {
      for (const item of unique) {
        if (item.dateKeys && dateKeys && item.dateKeys !== dateKeys) continue;

        const intersection = [...tokens].filter((token) => item.tokens.has(token)).length;
        if (!intersection) continue;

        const union = tokens.size + item.tokens.size - intersection;
        const jaccard = intersection / union;
        const containment = intersection / Math.min(tokens.size, item.tokens.size);
        const ratio = Math.max(tokens.size, item.tokens.size) / Math.min(tokens.size, item.tokens.size);

        if (
          jaccard >= 0.9 ||
          (containment >= 0.94 && Math.min(tokens.size, item.tokens.size) >= 8 && ratio <= 1.35)
        ) {
          isDuplicate = true;
          break;
        }
      }
    }

    if (isDuplicate) {
      duplicateCount += 1;
    } else {
      seen.add(normalized);
      unique.push({ text: chunk, tokens, dateKeys });
    }
  }

  return { notices: unique.map((item) => item.text), duplicateCount };
}

function normalizeForDuplicate(text) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\b(?:forwarded(?:\s+(?:as\s+received|many\s+times))?|fw|fwd)\b/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenise(normalized) {
  return new Set(
    normalized
      .split(" ")
      .filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
  );
}

/**
 * Run the full analysis pipeline.
 */
export function analyzeNotices(raw, options = {}) {
  const now = validDate(options.now) ? options.now : new Date();
  const chunks = splitNotices(raw);
  const deduped = dedupeNotices(chunks, now);

  const notices = deduped.notices.map((text, index) => classifyNotice(text, now, index));
  const sorted = sortNotices(notices, "smart");
  const stats = buildStats(sorted, deduped.duplicateCount, chunks.length, now);

  return {
    notices: sorted,
    stats,
    scannedAt: now.toISOString(),
    inputCount: chunks.length,
  };
}

function classifyNotice(text, now, index) {
  const cleanText = text.replace(/\s+/g, " ").trim();
  const category = detectCategory(cleanText);
  const signals = detectSignals(cleanText);
  const deadline = extractDeadline(text, now);

  const categoryMeta = CATEGORY_META[category.id];
  const priorityCueScore = Math.min(22, signals.priority.reduce((sum, item) => sum + item.weight, 0));
  const categorySignalScore = Math.min(18, category.score);
  const dateBoost = deadline ? getDateBoost(deadline) : 0;
  const priorityScore = categoryMeta.base + categorySignalScore + priorityCueScore + dateBoost;

  const signalLabels = buildSignalLabels(category.matches, signals.priority);
  const priorityLevel =
    priorityScore >= 100 ? "High" : priorityScore >= 70 ? "Medium" : "Low";

  const title = extractTitle(text);
  const content = extractContent(text, title);
  const id = `n-${hashString(cleanText)}-${index}`;

  return {
    id,
    text: text.trim(),
    content,
    title,
    category: category.id,
    categoryLabel: categoryMeta.label,
    categoryDetail: categoryMeta.detail,
    categoryScore: category.score,
    priorityScore,
    priorityLevel,
    signals: signalLabels,
    matchedCategories: category.matches.map((m) => m.label),
    deadline,
    isImportant: category.id !== "general" || Boolean(deadline),
  };
}

function detectCategory(text) {
  const scores = {};
  const matches = {};

  for (const [categoryId, rules] of Object.entries(CATEGORY_RULES)) {
    let score = 0;
    const hits = [];
    for (const rule of rules) {
      if (rule.re.test(text)) {
        score += rule.weight;
        hits.push({ label: rule.label, weight: rule.weight });
      }
    }
    scores[categoryId] = score;
    matches[categoryId] = hits.sort((a, b) => b.weight - a.weight);
  }

  // Urgent wins ties, followed by placements and schedule changes.
  const order = ["urgent", "placement", "changes"];
  let winner = "general";
  let best = 0;
  for (const categoryId of order) {
    if (scores[categoryId] > best) {
      best = scores[categoryId];
      winner = categoryId;
    }
  }

  return {
    id: winner,
    score: winner === "general" ? 0 : best,
    matches: winner === "general" ? [] : matches[winner],
  };
}

function detectSignals(text) {
  const priority = PRIORITY_RULES.filter((rule) => rule.re.test(text))
    .map(({ label, weight }) => ({ label, weight }))
    .sort((a, b) => b.weight - a.weight);
  return { priority };
}

function buildSignalLabels(categoryMatches, priorityMatches) {
  const labels = [];

  // Avoid redundant labels such as "exam", "fee" when "exam fee" already hit.
  for (const match of [...categoryMatches].sort((a, b) => b.weight - a.weight)) {
    const lower = match.label.toLowerCase();
    const covered = labels.some((existing) => {
      const existingLower = existing.toLowerCase();
      return existingLower.includes(lower) && existingLower !== lower;
    });
    if (!covered) labels.push(match.label);
  }

  for (const match of priorityMatches) {
    if (!labels.some((label) => label.toLowerCase() === match.label.toLowerCase())) {
      labels.push(match.label);
    }
  }

  return labels.slice(0, 4);
}

function getDateBoost(deadline) {
  if (deadline.kind === "event") {
    return deadline.daysUntil >= 0 && deadline.daysUntil <= 7 ? 4 : 0;
  }

  const days = deadline.daysUntil;
  if (days < 0) return -6;
  if (days === 0) return 26;
  if (days === 1) return 24;
  if (days <= 3) return 20;
  if (days <= 7) return 14;
  if (days <= 14) return 8;
  return 3;
}

function extractTitle(text) {
  const lines = text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (!lines.length) return "Untitled notice";

  const isGreeting = (line) =>
    /^(?:dear|hello|hi|greetings)\b/i.test(line) &&
    line.replace(/[^a-z ]/gi, "").split(/\s+/).length <= 5;

  let title = lines.find((line) => !isGreeting(line)) || lines[0];

  title = title
    .replace(/^[\s>*•●▪◦\-–—]+/, "")
    .replace(/^(?:fw|fwd|forwarded)\s*:\s*/i, "")
    .replace(/^(?:urgent\s+)?(?:notice|circular|reminder|update|announcement)\s*[:\-–—]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (title.length < 28 && lines.length > 1) {
    const next = lines.find((line) => line !== lines[0] && !isGreeting(line));
    if (next && !/^(?:regards|thanks|thank you)\b/i.test(next)) {
      title = `${title} — ${next}`;
    }
  }

  if (title.length > 128) {
    title = `${title.slice(0, 125).replace(/\s+\S*$/, "")}…`;
  }

  return title || "Untitled notice";
}

function extractContent(text, title) {
  const lines = text.split("\n");
  if (lines.length <= 1) return text.trim();

  const firstContentLine = lines.findIndex((line) => line.trim());
  if (firstContentLine === -1) return text.trim();

  const remaining = lines.slice(firstContentLine + 1).join("\n").trim();
  return remaining || text.trim();
}

/**
 * Extract the most relevant deadline/date from a notice.
 */
export function extractDeadline(text, now = new Date()) {
  const candidates = extractDateCandidates(text, now);
  if (!candidates.length) return null;

  const usable = candidates.filter((candidate) => {
    if (!candidate.yearlessNumeric) return true;
    return candidate.cue.score > 0;
  });
  if (!usable.length) return null;

  usable.sort((a, b) => {
    if (b.cue.score !== a.cue.score) return b.cue.score - a.cue.score;
    if (a.cue.score > 0 && a.dateKey !== b.dateKey) return a.dateKey - b.dateKey;
    return a.start - b.start;
  });

  const chosen = usable[0];
  return buildDeadline(chosen, now);
}

/**
 * Find all parsable date candidates with context scoring.
 */
export function extractDateCandidates(text, now = new Date()) {
  const base = validDate(now) ? now : new Date();
  const today = startOfDay(base);
  const candidates = [];
  const source = String(text || "");

  const addCandidate = (match, year, month, day, options = {}) => {
    const parsed = makeDateParts(year, month, day, options.yearless, today);
    if (!parsed) return;

    const start = match.index ?? 0;
    const end = start + match[0].length;
    const cue = scoreDateContext(source, start, end, options.forcedCue);

    candidates.push({
      ...parsed,
      start,
      end,
      yearlessNumeric: Boolean(options.yearlessNumeric),
      cue,
    });
  };

  const patterns = [
    {
      re: /\b(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})\b/g,
      parse: (m) => ({ year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) }),
    },
    {
      re: /\b(\d{1,2})(?:st|nd|rd|th)?\s*[\/.-]\s*(\d{1,2})(?:st|nd|rd|th)?\s*[\/.-]\s*(\d{2,4})\b/gi,
      parse: (m) => {
        const first = Number(m[1]);
        const second = Number(m[2]);
        let day = first;
        let month = second - 1;
        // Prefer DD/MM, but accept unambiguous US-style MM/DD.
        if (first <= 12 && second > 12) {
          day = second;
          month = first - 1;
        }
        return { year: Number(m[3]), month, day };
      },
    },
    {
      re: new RegExp(
        `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PATTERN})\\.?(?:\\s*,?\\s*['’]?(\\d{2,4}))?\\b`,
        "gi",
      ),
      parse: (m) => ({
        day: Number(m[1]),
        month: parseMonth(m[2]),
        year: m[3] ? Number(m[3]) : null,
      }),
    },
    {
      re: new RegExp(
        `\\b(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*['’]?(\\d{2,4}))?\\b`,
        "gi",
      ),
      parse: (m) => ({
        month: parseMonth(m[1]),
        day: Number(m[2]),
        year: m[3] ? Number(m[3]) : null,
      }),
    },
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern.re)) {
      const parts = pattern.parse(match);
      if (!parts || parts.month == null) continue;
      addCandidate(match, parts.year, parts.month, parts.day, {
        yearless: parts.year == null,
      });
    }
  }

  // Numeric day/month without a year only when a nearby deadline cue makes it credible.
  const yearlessNumericRe = /(^|[^\d/.\-])(\d{1,2})[\/.-](\d{1,2})(?![\/.\-]?\d)/g;
  for (const match of source.matchAll(yearlessNumericRe)) {
    const prefixLength = match[1]?.length || 0;
    const first = Number(match[2]);
    const second = Number(match[3]);
    if (first < 1 || first > 31 || second < 1 || second > 12) continue;

    const synthetic = {
      index: (match.index || 0) + prefixLength,
      0: `${match[2]}/${match[3]}`,
      length: `${match[2]}/${match[3]}`.length,
    };
    addCandidate(synthetic, null, second - 1, first, {
      yearless: true,
      yearlessNumeric: true,
    });
  }

  // Relative dates.
  const relativeRe = /\b(day\s+after\s+tomorrow|tomorrow|today)\b/gi;
  for (const match of source.matchAll(relativeRe)) {
    const word = match[1].toLowerCase().replace(/\s+/g, " ");
    const offset = word === "today" ? 0 : word === "tomorrow" ? 1 : 2;
    const target = addDays(today, offset);
    const start = match.index ?? 0;
    const end = start + match[0].length;
    candidates.push({
      ...toParts(target),
      start,
      end,
      yearlessNumeric: false,
      cue: scoreDateContext(source, start, end, {
        kind: "deadline",
        label: offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : "In 2 days",
        score: 12,
      }),
    });
  }

  const withinRe = /\bwithin\s+(\d{1,3})\s+(days?|weeks?)\b/gi;
  for (const match of source.matchAll(withinRe)) {
    const amount = Number(match[1]);
    if (!amount || amount > 365) continue;
    const days = match[2].toLowerCase().startsWith("week") ? amount * 7 : amount;
    const target = addDays(today, days);
    const start = match.index ?? 0;
    const end = start + match[0].length;
    candidates.push({
      ...toParts(target),
      start,
      end,
      yearlessNumeric: false,
      cue: scoreDateContext(source, start, end, {
        kind: "deadline",
        label: "Due date",
        score: 11,
      }),
    });
  }

  // Weekdays with a deadline cue ("by Friday", "last date is Monday").
  const weekdayRe =
    /\b(?:(?:by|before|on\s+or\s+before|no\s+later\s+than|due\s+(?:on|by)|last\s+date\s*(?:is|:)?|deadline\s*(?:is|:)?)\s*)(?:(this|next)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;
  for (const match of source.matchAll(weekdayRe)) {
    const target = weekdayDate(match[2], match[1], today);
    if (!target) continue;
    const start = match.index ?? 0;
    const end = start + match[0].length;
    candidates.push({
      ...toParts(target),
      start,
      end,
      yearlessNumeric: false,
      cue: {
        kind: "deadline",
        label: "Due date",
        score: 10,
        cue: match[0].replace(/\s+/g, " ").trim(),
      },
    });
  }

  return dedupeDateCandidates(candidates);
}

function scoreDateContext(text, start, end, forcedCue = null) {
  const before = text.slice(Math.max(0, start - 120), start);
  const afterRaw = text.slice(end, Math.min(text.length, end + 75));
  const after = afterRaw.split(/[.\n;]/)[0];
  let best = forcedCue ? { ...forcedCue } : { kind: "none", label: "Date found", score: 0, cue: "" };

  for (const rule of DEADLINE_CUES) {
    for (const match of before.matchAll(rule.re)) {
      const distance = before.length - ((match.index ?? 0) + match[0].length);
      const score = rule.weight - Math.min(5, Math.floor(distance / 25));
      if (score > best.score) {
        best = { kind: "deadline", label: rule.label, score, cue: match[0].trim() };
      }
    }
    for (const match of after.matchAll(rule.re)) {
      const distance = match.index ?? 0;
      const score = rule.weight - 1 - Math.min(5, Math.floor(distance / 25));
      if (score > best.score) {
        best = { kind: "deadline", label: rule.label, score, cue: match[0].trim() };
      }
    }
  }

  if (best.kind === "none") {
    const context = `${before}\n${after}`;
    for (const eventRe of EVENT_CUES) {
      for (const match of context.matchAll(eventRe)) {
        if (match.index != null) {
          best = { kind: "event", label: "Event date", score: 2, cue: match[0].trim() };
          break;
        }
      }
      if (best.kind === "event") break;
    }
  }

  return best;
}

function dedupeDateCandidates(candidates) {
  const sorted = [...candidates].sort((a, b) => a.start - b.start);
  const result = [];
  for (const candidate of sorted) {
    const duplicateIndex = result.findIndex(
      (existing) => existing.dateKey === candidate.dateKey && Math.abs(existing.start - candidate.start) < 12,
    );
    if (duplicateIndex === -1) {
      result.push(candidate);
    } else if (candidate.cue.score > result[duplicateIndex].cue.score) {
      result[duplicateIndex] = candidate;
    }
  }
  return result;
}

function makeDateParts(year, month, day, yearless, today) {
  if (month == null || month < 0 || month > 11) return null;
  let resolvedYear = year == null ? today.getFullYear() : normalizeYear(year);
  if (!resolvedYear || resolvedYear < MIN_YEAR || resolvedYear > MAX_YEAR) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;

  if (yearless) {
    let candidate = new Date(resolvedYear, month, day);
    if (!isValidDate(candidate, resolvedYear, month, day)) return null;
    const diff = daysBetween(candidate, today);
    if (diff < -60) {
      resolvedYear += 1;
    }
  }

  const date = new Date(resolvedYear, month, day);
  if (!isValidDate(date, resolvedYear, month, day)) return null;

  return {
    year: resolvedYear,
    month,
    day,
    dateKey: resolvedYear * 10000 + (month + 1) * 100 + day,
    iso: `${resolvedYear}-${pad(month + 1)}-${pad(day)}`,
    date,
  };
}

function buildDeadline(candidate, now) {
  const today = startOfDay(now);
  const daysUntil = daysBetween(candidate.date, today);
  const kind = candidate.cue.kind === "deadline" ? "deadline" : "event";
  const dateFormatter = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const weekdayFormatter = new Intl.DateTimeFormat("en-GB", { weekday: "long" });
  const monthFormatter = new Intl.DateTimeFormat("en-GB", { month: "short" });

  return {
    dateKey: candidate.dateKey,
    iso: candidate.iso,
    year: candidate.year,
    month: candidate.month,
    day: candidate.day,
    kind,
    label: candidate.cue.label || (kind === "deadline" ? "Due date" : "Event date"),
    cue: candidate.cue.cue || "",
    daysUntil,
    isPast: daysUntil < 0,
    displayDate: dateFormatter.format(candidate.date),
    longDate: new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(candidate.date),
    dateBox: {
      day: String(candidate.day).padStart(2, "0"),
      month: monthFormatter.format(candidate.date).toUpperCase(),
      weekday: weekdayFormatter.format(candidate.date),
    },
    countdownLabel: formatCountdown(daysUntil),
    tone: daysUntil < 0 ? "past" : daysUntil === 0 ? "today" : daysUntil <= 3 ? "soon" : "future",
  };
}

/**
 * Sort notices using either the deterministic priority score or date proximity.
 */
export function sortNotices(notices, mode = "smart") {
  const result = [...notices];
  if (mode === "deadline") {
    result.sort((a, b) => {
      const groupA = dateGroup(a.deadline);
      const groupB = dateGroup(b.deadline);
      if (groupA !== groupB) return groupA - groupB;

      if (groupA === 0) {
        return a.deadline.dateKey - b.deadline.dateKey || b.priorityScore - a.priorityScore;
      }
      if (groupA === 2) {
        return b.deadline.dateKey - a.deadline.dateKey || b.priorityScore - a.priorityScore;
      }
      return b.priorityScore - a.priorityScore;
    });
    return result;
  }

  result.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    const groupA = dateGroup(a.deadline);
    const groupB = dateGroup(b.deadline);
    if (groupA !== groupB) return groupA - groupB;
    if (groupA === 0) return a.deadline.dateKey - b.deadline.dateKey;
    return a.title.localeCompare(b.title);
  });
  return result;
}

function dateGroup(deadline) {
  if (!deadline) return 1; // undated after upcoming, before overdue
  return deadline.daysUntil >= 0 ? 0 : 2;
}

function buildStats(notices, duplicateCount, inputCount, now) {
  const counts = { all: notices.length, urgent: 0, placement: 0, changes: 0, general: 0 };
  for (const notice of notices) counts[notice.category] += 1;

  const dated = notices.filter((notice) => notice.deadline);
  const upcoming = dated
    .filter((notice) => notice.deadline.daysUntil >= 0)
    .sort((a, b) => a.deadline.dateKey - b.deadline.dateKey);
  const nextDeadline =
    upcoming.find((notice) => notice.deadline.kind === "deadline")?.deadline ||
    upcoming[0]?.deadline ||
    null;

  return {
    inputCount,
    uniqueCount: notices.length,
    duplicateCount,
    deadlineCount: dated.length,
    upcomingCount: upcoming.length,
    urgentCount: counts.urgent,
    counts,
    nextDeadline,
    scannedAt: now.toISOString(),
  };
}

function formatCountdown(days) {
  if (days < -1) return `${Math.abs(days)} days overdue`;
  if (days === -1) return "1 day overdue";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days <= 60) return `in ${days} days`;
  return `in ${Math.ceil(days / 7)} weeks`;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function toParts(date) {
  return {
    year: date.getFullYear(),
    month: date.getMonth(),
    day: date.getDate(),
    dateKey: date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate(),
    iso: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    date: new Date(date.getFullYear(), date.getMonth(), date.getDate()),
  };
}

function daysBetween(date, today) {
  const a = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const b = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((a - b) / DAY_MS);
}

function normalizeYear(value) {
  if (value == null || Number.isNaN(value)) return null;
  if (value >= 100) return value;
  return 2000 + value;
}

function isValidDate(date, year, month, day) {
  return (
    !Number.isNaN(date.getTime()) &&
    date.getFullYear() === year &&
    date.getMonth() === month &&
    date.getDate() === day
  );
}

function parseMonth(name) {
  const key = String(name).toLowerCase().replace(/\./g, "").slice(0, 3);
  return MONTH_INDEX[key] ?? null;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function weekdayDate(dayName, modifier, today) {
  const target = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].indexOf(
    dayName.toLowerCase(),
  );
  if (target === -1) return null;
  let delta = (target - today.getDay() + 7) % 7;
  if (delta === 0) delta = 0;
  if (modifier && modifier.toLowerCase() === "next" && delta === 0) delta = 7;
  if (modifier && modifier.toLowerCase() === "next" && delta < 7) delta += 7;
  return addDays(today, delta);
}

function validDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/**
 * Build a clean plain-text digest containing important notices only.
 */
export function buildDigest(result, now = new Date()) {
  const notices = result?.notices || [];
  if (!notices.length) return "";

  const important = notices.filter((notice) => notice.isImportant);
  const chosen = important.length ? important : notices.slice(0, 5);
  const categoryOrder = ["urgent", "placement", "changes", "general"];
  const sections = [];

  for (const categoryId of categoryOrder) {
    const items = chosen.filter((notice) => notice.category === categoryId);
    if (!items.length) continue;

    const meta = CATEGORY_META[categoryId];
    const lines = [`${meta.label.toUpperCase()} — ${meta.detail.toUpperCase()}`];

    items.forEach((notice, index) => {
      lines.push(`${index + 1}. ${notice.title}`);
      if (notice.deadline) {
        const prefix = notice.deadline.kind === "deadline" ? "Due" : "Date";
        const overdue = notice.deadline.daysUntil < 0 ? " · OVERDUE" : ` · ${notice.deadline.countdownLabel}`;
        lines.push(`   ${prefix}: ${notice.deadline.displayDate}${overdue}`);
      }
      const excerpt = digestExcerpt(notice);
      if (excerpt) lines.push(`   ${excerpt}`);
      lines.push("");
    });

    sections.push(lines.join("\n").trim());
  }

  const stats = result.stats || {};
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(now);

  const header = [
    "NOTICERADAR — CLEAN DIGEST",
    `${chosen.length} important notice${chosen.length === 1 ? "" : "s"} · ${stats.uniqueCount ?? notices.length} unique scanned · ${stats.duplicateCount ?? 0} duplicate${stats.duplicateCount === 1 ? "" : "s"} removed`,
    dateLabel,
    "=".repeat(58),
  ].join("\n");

  const footer = [
    "",
    "—",
    "Generated locally by NoticeRadar · deterministic keyword + date rules",
  ].join("\n");

  return `${header}\n\n${sections.join("\n\n")}${footer}\n`;
}

function digestExcerpt(notice) {
  let content = (notice.content || notice.text || "")
    .replace(/\s+/g, " ")
    .replace(/^(?:dear|hello)\b[^.!?]{0,40}[,.!]?\s*/i, "")
    .trim();
  if (!content || content === notice.title) return "";
  if (content.length > 260) {
    const slice = content.slice(0, 257);
    content = `${slice.replace(/\s+\S*$/, "")}…`;
  }
  return content;
}

/**
 * Build an RFC 5545 calendar with one all-day event and reminder per deadline.
 */
export function buildICS(notices, now = new Date()) {
  const future = (notices || [])
    .filter((notice) => notice.deadline && notice.deadline.daysUntil >= 0)
    .sort((a, b) => a.deadline.dateKey - b.deadline.dateKey);

  const stamp = toUtcStamp(validDate(now) ? now : new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NoticeRadar//Notice Priority Sorter//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:NoticeRadar Deadlines",
    "X-WR-CALDESC:Important college notice deadlines extracted locally by NoticeRadar.",
  ];

  for (const notice of future) {
    const deadline = notice.deadline;
    const endDate = dateKeyToDate(deadline.dateKey);
    endDate.setDate(endDate.getDate() + 1);
    const uid = `noticeradar-${hashString(`${notice.title}|${deadline.iso}|${notice.id}`)}@local`;
    const category = `${notice.categoryLabel}: ${notice.categoryDetail}`;
    const description = [
      notice.text || notice.content || "",
      "",
      `${deadline.kind === "deadline" ? "Deadline" : "Date"}: ${deadline.longDate}`,
      `Priority: ${notice.priorityLevel}`,
      `Category: ${category}`,
      "Extracted by NoticeRadar.",
    ].join("\n");

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${deadline.iso.replace(/-/g, "")}`);
    lines.push(
      `DTEND;VALUE=DATE:${endDate.getFullYear()}${pad(endDate.getMonth() + 1)}${pad(endDate.getDate())}`,
    );
    lines.push(`SUMMARY:${escapeICS(`[${notice.categoryLabel}] ${notice.title}`)}`);
    lines.push(`DESCRIPTION:${escapeICS(description.slice(0, 1400))}`);
    lines.push(`CATEGORIES:${escapeICS(category)}`);
    lines.push(`X-NOTICERADAR-PRIORITY:${notice.priorityLevel.toUpperCase()}`);
    lines.push("STATUS:CONFIRMED");
    lines.push("TRANSP:TRANSPARENT");
    lines.push("BEGIN:VALARM");
    lines.push("ACTION:DISPLAY");
    lines.push(`DESCRIPTION:${escapeICS(`NoticeRadar: ${notice.title}`)}`);
    lines.push("TRIGGER:-PT15H");
    lines.push("END:VALARM");
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldICSLine).join("\r\n")}\r\n`;
}

function dateKeyToDate(dateKey) {
  const year = Math.floor(dateKey / 10000);
  const month = Math.floor((dateKey % 10000) / 100) - 1;
  const day = dateKey % 100;
  return new Date(year, month, day);
}

function escapeICS(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function foldICSLine(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 74) return line;

  const output = [];
  let current = "";
  let currentBytes = 0;

  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (currentBytes + bytes > 73) {
      output.push(current);
      current = ` ${char}`;
      currentBytes = 1 + bytes;
    } else {
      current += char;
      currentBytes += bytes;
    }
  }
  if (current) output.push(current);
  return output.join("\r\n");
}

function toUtcStamp(date) {
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(
    date.getUTCHours(),
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function countNotices(raw) {
  return splitNotices(raw).length;
}

export const CATEGORY_INFO = CATEGORY_META;
