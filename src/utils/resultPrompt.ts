/**
 * Splits a measurement prompt such as `v(R11)=       lit` into the label before the value and
 * the unit after it, so the printed form can leave a real blank for the hand-written value.
 * Returns null for prompts that ask for no value (`-` or empty).
 */
export function parseResultPrompt(prompt: string): { label: string; unit: string } | null {
  const trimmed = prompt.trim();
  if (!trimmed || /^[-–—]+$/.test(trimmed)) return null;

  const eq = trimmed.lastIndexOf('=');
  if (eq === -1) {
    return { label: trimmed.replace(/[\s._…]+$/, ''), unit: '' };
  }
  return {
    label: trimmed.slice(0, eq + 1).trim(),
    // Drop placeholder dots/underscores typed to suggest a blank
    unit: trimmed.slice(eq + 1).replace(/^[\s._…]+/, '').trim(),
  };
}
