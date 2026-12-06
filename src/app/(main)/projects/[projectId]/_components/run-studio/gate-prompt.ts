export type ParsedGatePrompt = {
  paragraphs: string[];
  bullets: string[];
  preview: string;
  isLong: boolean;
};

const BULLET_PREFIX = /^\s*[-•*]\s+/;
const LABELLED_LINE = /^[A-Z][A-Za-z ]{2,40}:\s/;
const PREVIEW_MAX_LENGTH = 210;

function trimPreview(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= PREVIEW_MAX_LENGTH) return normalized;

  const sentences = normalized.split(/(?<=[.!?])\s+/);
  let collected = "";
  for (const sentence of sentences) {
    const next = collected ? `${collected} ${sentence}` : sentence;
    if (next.length > PREVIEW_MAX_LENGTH) break;
    collected = next;
  }
  if (collected) return collected;

  const slice = normalized.slice(0, PREVIEW_MAX_LENGTH);
  const boundary = slice.lastIndexOf(" ");
  const clipped = boundary > 120 ? slice.slice(0, boundary) : slice;
  return `${clipped.replace(/[,:;.\s]+$/, "")}…`;
}

/** Splits a raw gate prompt into lead paragraphs, bullet notes, and a concise summary preview. */
export function parseGatePrompt(raw?: string | null): ParsedGatePrompt {
  const text = raw?.replace(/\r\n?/g, "\n").trim() ?? "";
  if (!text) return { paragraphs: [], bullets: [], preview: "", isLong: false };

  const paragraphs: string[] = [];
  const bullets: string[] = [];
  let currentParagraph = "";
  let inBullet = false;

  const flushParagraph = () => {
    const trimmed = currentParagraph.trim();
    if (trimmed) paragraphs.push(trimmed);
    currentParagraph = "";
  };

  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      inBullet = false;
      continue;
    }

    if (BULLET_PREFIX.test(line)) {
      flushParagraph();
      const item = trimmed.replace(BULLET_PREFIX, "").trim();
      if (item) {
        bullets.push(item);
        inBullet = true;
      }
      continue;
    }

    // a line that opens with its own label ("Why this reading: …") is a note of its own, not the tail of the bullet above
    if (inBullet && bullets.length > 0 && LABELLED_LINE.test(trimmed)) {
      bullets.push(trimmed);
      continue;
    }

    if (inBullet && bullets.length > 0) {
      bullets[bullets.length - 1] = `${bullets[bullets.length - 1]} ${trimmed}`;
      continue;
    }

    currentParagraph = currentParagraph ? `${currentParagraph} ${trimmed}` : trimmed;
  }

  flushParagraph();

  const previewSource = paragraphs[0] ?? bullets[0] ?? text;
  const preview = trimPreview(previewSource);
  const isLong =
    text.length > 900 ||
    bullets.length >= 6 ||
    (bullets.length >= 4 && text.length > 600) ||
    (paragraphs.length >= 4 && text.length > 650);

  return { paragraphs, bullets, preview, isLong };
}

/** Extracts an optional short "Label: body" prefix from a bullet for easier scanning. */
export function splitBulletLead(bullet: string): { lead?: string; body: string } {
  const colonIndex = bullet.indexOf(":");
  if (colonIndex < 3 || colonIndex > 52) return { body: bullet };
  const lead = bullet.slice(0, colonIndex).trim();
  const body = bullet.slice(colonIndex + 1).trim();
  if (!lead || !body || /[.(|=]/.test(lead)) return { body: bullet };
  return { lead, body };
}
