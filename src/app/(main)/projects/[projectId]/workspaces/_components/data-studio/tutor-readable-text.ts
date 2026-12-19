/** Make internal references in tutor replies readable without altering stored messages or links. */
export function tutorReadableText(text: string, streaming = false): string {
  return text
    .split(/(https?:\/\/[^\s)]+)/g)
    .map((part, index) => {
      if (index % 2 === 1) return part;
      const cleaned = part
        .replace(/\bprotocol-[a-f0-9]{6,}(?:@\d+)?\b/gi, "the review protocol")
        .replace(/\bp-[a-f0-9]{6,}(?:@\d+)?\b/gi, "a study")
        .replace(
          /\b(?:question|hypothesis|decision|finding|sourcecard|screeningdecision|run|pattern|critique|input)[-:][a-f0-9-]{6,}(?:@\d+)?\b/gi,
          "a recorded item",
        )
        .replace(/\b[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(?:@\d+)?\b/gi, "a recorded item");
      return streaming
        ? cleaned.replace(
            /\b(?:protocol|p|question|hypothesis|decision|finding|sourcecard|screeningdecision|run|pattern|critique|input)[-:][a-f0-9-]*$/i,
            "",
          )
        : cleaned;
    })
    .join("");
}
