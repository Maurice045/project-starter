export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: {
    className?: string;
    text?: string;
    attrs?: Record<string, string>;
  } = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className) {
    node.className = options.className;
  }
  if (options.text !== undefined) {
    node.textContent = options.text;
  }
  if (options.attrs) {
    for (const [key, value] of Object.entries(options.attrs)) {
      node.setAttribute(key, value);
    }
  }
  for (const child of children) {
    node.append(child);
  }
  return node;
}

export function field(label: string, control: HTMLElement, hint?: HTMLElement): HTMLElement {
  const wrapper = el("div", { className: "field" });
  const labelNode = el("label", { text: label });
  if (control.id) {
    labelNode.htmlFor = control.id;
  }
  wrapper.append(labelNode, control);
  if (hint) {
    wrapper.append(hint);
  }
  return wrapper;
}

export function banner(message: string, kind: "info" | "error"): HTMLElement {
  return el("div", {
    className: kind === "error" ? "banner error" : "banner",
    text: message,
    attrs: { role: kind === "error" ? "alert" : "status" },
  });
}

export function fixButton(text: string, attrs: Record<string, string>): HTMLElement {
  return el("button", { className: "secondary fix", text, attrs: { type: "button", ...attrs } });
}
