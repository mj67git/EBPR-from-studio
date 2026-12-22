/** Problems of a form, one message per field, in the order the fields appear on the form */
export type FieldErrors<K extends string> = Partial<Record<K, string>>;

/** The first problem of a form, or undefined when there is none */
export const firstFieldError = <K extends string>(errors: FieldErrors<K>): string | undefined => Object.values<string | undefined>(errors).find(Boolean);
