/**
 * Make tutor replies readable without altering stored messages or links: the tutor cites the
 * record by id for traceability, but the researcher reads prose, so citations and ids are hidden.
 */

/** A record id: `datasetversion-92c5…`, `verification-863a…~19fd…-90a`, `record:6125`, a UUID. */
const ID =
  /`?(?:\b[a-z][a-z_]*[-:](?=[a-f0-9]*[a-f])(?=[a-f0-9]*\d)[a-f0-9]{6,}(?:[~-][a-z0-9]+)*(?:@\d+)?\b|\brecord:\d+\b|\b[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(?:@\d+)?\b)`?/gi;
const ID_TEST = new RegExp(ID.source, "i");

/** `[Study record: id]`, `[Verification: id]`, `[record:6125; a recorded item]` (not a markdown link). */
const CITATION = /\s*\[([^[\]\n]{1,240})\](?!\()/g;

const PROTOCOL = /`?\bprotocol-[a-f0-9]{6,}(?:@\d+)?\b`?/gi;
const STUDY = /`?\bp-[a-f0-9]{6,}(?:@\d+)?\b`?/gi;

function clean(part: string): string {
  return (
    part
      .replace(CITATION, (whole, inner: string) =>
        ID_TEST.test(inner) || /^\s*(?:study record|record|verification|source|ref)\b/i.test(inner) ? "" : whole,
      )
      .replace(PROTOCOL, "the review protocol")
      .replace(STUDY, "a study")
      .replace(/\s*\(\s*(?:see|id|ref)?:?\s*`?[^()\s`]*`?\s*\)/gi, (whole) => (ID_TEST.test(whole) ? "" : whole))
      .replace(ID, "a recorded item")
      // what removing a citation leaves behind
      .replace(/\(\s*\)/g, "")
      .replace(/[ \t]+([.,;:!?])/g, "$1")
      .replace(/[ \t]{2,}/g, " ")
  );
}

export function tutorReadableText(text: string, streaming = false): string {
  const readable = text
    .split(/(https?:\/\/[^\s)]+)/g)
    .map((part, index) => (index % 2 === 1 ? part : clean(part)))
    .join("");
  if (!streaming) return readable;
  // a citation or an id still being written: hide it until it is whole
  return readable.replace(/\s*\[[^\]\n]*$/, "").replace(/`?\b[a-z][a-z_]*[-:][a-f0-9~-]*$/i, "");
}
