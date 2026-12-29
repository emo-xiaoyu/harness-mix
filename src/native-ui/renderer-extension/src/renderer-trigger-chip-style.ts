/**
 * Shared, host-independent "chip" chrome for the small trailing-cluster
 * trigger buttons we own (Model, Permission mode, Credits, Usage).
 *
 * Codex's own composer button class names are private and can change between
 * Desktop releases, which would silently strip all chrome from these
 * controls. Our own stylesheet keeps the look stable: the base class carries
 * the pseudo-class behavior (`:hover`, `:disabled`, `[data-state="open"]`)
 * that inline styles cannot express; each control still sets inline
 * height/padding/font-size to size itself.
 */
const STYLE_ATTRIBUTE = "data-harnessmix-trigger-chip-style";
export const TRIGGER_CHIP_CLASS = "harnessmix-trigger-chip";

export function ensureRendererTriggerChipStyle(ownerDocument: Document): void {
  if (ownerDocument.querySelector(`style[${STYLE_ATTRIBUTE}]`)) return;
  const style = ownerDocument.createElement("style");
  style.setAttribute(STYLE_ATTRIBUTE, "true");
  style.textContent = `
    .${TRIGGER_CHIP_CLASS} {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      border: 1px solid rgba(127, 127, 127, 0.16);
      border-radius: 9px;
      background: rgba(127, 127, 127, 0.055);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
      color: inherit;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 130ms ease, border-color 130ms ease;
      /* Lets the chip ellipsize inside the shrinkable trailing host instead of
         pushing the native voice/stop cluster out of the composer card. */
      min-width: 0;
      flex-shrink: 1;
    }
    .${TRIGGER_CHIP_CLASS}:hover:not(:disabled) {
      background: rgba(16, 163, 127, 0.1);
      border-color: rgba(16, 163, 127, 0.32);
    }
    .${TRIGGER_CHIP_CLASS}:active:not(:disabled) {
      background: rgba(16, 163, 127, 0.16);
    }
    .${TRIGGER_CHIP_CLASS}[data-state="open"] {
      background: rgba(16, 163, 127, 0.14);
      border-color: rgba(16, 163, 127, 0.42);
    }
    .${TRIGGER_CHIP_CLASS}:disabled {
      cursor: not-allowed;
      opacity: 0.4;
    }
  `;
  (ownerDocument.head ?? ownerDocument.documentElement).append(style);
}
