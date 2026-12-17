/** Finds a required element and fails loudly when the template is wrong. */
export function pick<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
}

/** Shows one `[data-view]` child and hides the others. */
export function showView(root: ParentNode, name: string): void {
  root.querySelectorAll<HTMLElement>('[data-view]').forEach((el) => {
    el.hidden = el.dataset.view !== name;
  });
}
