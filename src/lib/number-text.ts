/**
 * Whole numbers typed in a field. What was typed stays in the field, so "-5" is refused on save
 * instead of quietly becoming 5; only the commas and spaces between thousands are left out.
 */
export const typedDigits = (text: string) => text.replace(/[,\s]/g, "");

/** The text as the field shows it: grouped by thousands while it is a whole number. */
export const groupedDigits = (text: string) => (/^\d+$/.test(text) ? text.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : text);

/** The whole number the text holds, or null when it holds something else. */
export const wholeNumber = (text: string): number | null => (/^\d+$/.test(text) ? Number(text) : null);
