// Settings dialog shell: a shadow-DOM <dialog> with brand header, sectioned
// sidebar navigation and a page host. Pages mount into a fresh page scope per
// activation; the shell never lets a broken page block navigation.
import settingsCss from "./shell.css";
import accountsCss from "./accounts.css";
import skinMarketCss from "./skin-market.css";
import petMarketCss from "./pet-market.css";
import codexRefinedCss from "./codex-refined.css";
import {
  RendererSettingsNavigationState,
  RendererSettingsPageScope,
  createRendererSettingsPageRegistry,
  type RendererSettingsPageDefinition,
  type RendererSettingsPageRegistry,
} from "./core.js";
import { createRendererSettingsBrandIcon, createRendererSettingsIcon } from "./icons.js";
import {
  DEFAULT_RENDERER_SETTINGS_MESSAGES,
  type RendererSettingsMessages,
} from "./localization.js";
import { HARNESSMIX_GITHUB_REPOSITORY_URL, createDefaultRendererSettingsRegistry } from "./pages.js";

export const SETTINGS_SHELL_ATTRIBUTE = "data-harnessmix-settings-shell";
export const RENDERER_SETTINGS_COLOR_SCHEME = "inherit";

export interface RendererSettingsShell {
  readonly root: HTMLElement;
  readonly dialog: HTMLDialogElement;
  readonly registry: RendererSettingsPageRegistry;
  readonly supported: boolean;
  readonly activePageId: string;
  readonly open: boolean;
  openSettings(opener?: HTMLElement, pageId?: string): boolean;
  close(): void;
  dispose(): void;
}

declare global {
  interface Window {
    __harnessmixSettingsShellV1?: RendererSettingsShell;
  }
}

export function isRendererSettingsDialogSupported(
  dialog: Pick<HTMLDialogElement, "showModal" | "close">,
): boolean {
  return typeof dialog.showModal === "function" && typeof dialog.close === "function";
}

function markCurrentNavButton(
  buttons: ReadonlyMap<string, HTMLButtonElement>,
  activePageId: string,
): void {
  for (const [pageId, button] of buttons) {
    if (pageId === activePageId) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

// Builds the static dialog chrome (header, brand, close control) and returns
// the handles the shell controller needs to wire behavior.
function buildDialogChrome(
  ownerDocument: Document,
  messages: RendererSettingsMessages,
): {
  dialog: HTMLDialogElement;
  frame: HTMLDivElement;
  header: HTMLElement;
  brandTitle: HTMLElement;
  closeButton: HTMLButtonElement;
} {
  const dialog = ownerDocument.createElement("dialog");
  dialog.className = "harnessmix-settings-dialog";
  const frame = ownerDocument.createElement("div");
  frame.className = "settings-frame";

  const header = ownerDocument.createElement("header");
  header.className = "settings-header";
  const brand = ownerDocument.createElement("div");
  brand.className = "settings-brand";
  const brandMark = ownerDocument.createElement("span");
  brandMark.className = "settings-brand__mark";
  brandMark.append(createRendererSettingsBrandIcon(32, ownerDocument));
  const brandCopy = ownerDocument.createElement("span");
  brandCopy.className = "settings-brand__copy";
  const brandName = ownerDocument.createElement("span");
  brandName.className = "settings-brand__name";
  brandName.textContent = "Harness Mix";
  const brandTitle = ownerDocument.createElement("span");
  brandTitle.className = "settings-brand__title";
  brandTitle.id = "harnessmix-settings-dialog-title";
  brandTitle.textContent = messages.title;
  brandCopy.append(brandName, brandTitle);
  brand.append(brandMark, brandCopy);

  const headerActions = ownerDocument.createElement("div");
  headerActions.className = "settings-header-actions";
  const closeButton = ownerDocument.createElement("button");
  closeButton.type = "button";
  closeButton.className = "settings-icon-button";
  closeButton.setAttribute("aria-label", messages.close);
  closeButton.title = messages.close;
  closeButton.append(createRendererSettingsIcon("close", 18));
  headerActions.append(closeButton);
  header.append(brand, headerActions);
  frame.append(header);
  return { dialog, frame, header, brandTitle, closeButton };
}

function buildNavButton(
  ownerDocument: Document,
  icon: Parameters<typeof createRendererSettingsIcon>[0],
  label: string,
): HTMLButtonElement {
  const button = ownerDocument.createElement("button");
  button.type = "button";
  button.className = "settings-nav-button";
  button.append(createRendererSettingsIcon(icon, 17));
  const text = ownerDocument.createElement("span");
  text.textContent = label;
  button.append(text);
  return button;
}

export function mountRendererSettingsShell(
  registry?: RendererSettingsPageRegistry,
  ownerDocument: Document = document,
  messages: RendererSettingsMessages = DEFAULT_RENDERER_SETTINGS_MESSAGES,
): RendererSettingsShell {
  const resolvedRegistry = registry ?? createDefaultRendererSettingsRegistry(messages);
  if (!ownerDocument.body) throw new Error("Renderer document body is unavailable");
  if (ownerDocument.querySelector(`[${SETTINGS_SHELL_ATTRIBUTE}]`)) {
    throw new Error("A harnessmix settings shell is already mounted");
  }

  const root = ownerDocument.createElement("div");
  root.setAttribute(SETTINGS_SHELL_ATTRIBUTE, "v1");
  root.lang = messages.locale;
  root.style.colorScheme = RENDERER_SETTINGS_COLOR_SCHEME;
  const shadow = root.attachShadow({ mode: "open" });
  const style = ownerDocument.createElement("style");
  style.textContent = `${settingsCss}\n${accountsCss}\n${skinMarketCss}\n${petMarketCss}\n${codexRefinedCss}`;

  const { dialog, frame, brandTitle, closeButton } = buildDialogChrome(ownerDocument, messages);

  const layout = ownerDocument.createElement("div");
  layout.className = "settings-layout";
  const sidebar = ownerDocument.createElement("aside");
  sidebar.className = "settings-sidebar";
  const navigation = ownerDocument.createElement("nav");
  navigation.className = "settings-nav";
  navigation.setAttribute("aria-label", messages.sectionsLabel);
  const page = ownerDocument.createElement("main");
  page.className = "settings-page";
  const pageContent = ownerDocument.createElement("div");
  pageContent.className = "settings-page__content";
  page.append(pageContent);
  sidebar.append(navigation);
  layout.append(sidebar, page);
  frame.append(layout);
  dialog.append(frame);
  dialog.setAttribute("aria-labelledby", brandTitle.id);
  shadow.append(style, dialog);
  ownerDocument.body.append(root);

  const navigationState = new RendererSettingsNavigationState(resolvedRegistry);
  const navigationButtons = new Map<string, HTMLButtonElement>();
  let activeScope: RendererSettingsPageScope | null = null;
  let activeCleanup: (() => void) | null = null;
  let opener: HTMLElement | null = null;
  let lifecycleGeneration = 0;
  let disposed = false;

  const disposeActivePage = (): void => {
    activeScope?.dispose();
    activeScope = null;
    const cleanup = activeCleanup;
    activeCleanup = null;
    try {
      cleanup?.();
    } catch {
      // A misbehaving contributed page must never break shell teardown.
    }
  };

  const showPageUnavailable = (): void => {
    pageContent.replaceChildren();
    const error = ownerDocument.createElement("div");
    error.className = "settings-page-error";
    error.textContent = messages.pageUnavailable;
    pageContent.append(error);
  };

  const activatePage = (pageId: string): void => {
    const definition = resolvedRegistry.getPage(pageId);
    if (!definition) throw new Error(`Unknown settings page: ${pageId}`);
    navigationState.select(pageId);
    disposeActivePage();
    markCurrentNavButton(navigationButtons, pageId);
    page.scrollTop = 0;
    pageContent.replaceChildren();
    const scope = new RendererSettingsPageScope();
    activeScope = scope;
    try {
      activeCleanup =
        definition.mount({
          content: pageContent,
          signal: scope.signal,
          runLatest: (operation, handlers) => scope.runLatest(operation, handlers),
        }) ?? null;
    } catch {
      scope.dispose();
      activeScope = null;
      showPageUnavailable();
    }
  };

  // Sidebar: "General" leads; a divider labelled "Other" appears before the
  // updates/about entries; the GitHub star link closes the list.
  const appendNavSectionLabel = (label: string): void => {
    const section = ownerDocument.createElement("div");
    section.className = "settings-nav-section-label";
    section.textContent = label;
    navigation.append(section);
  };
  appendNavSectionLabel(messages.generalSection);
  let otherSectionAdded = false;
  for (const definition of resolvedRegistry.pages) {
    if ((definition.id === "updates" || definition.id === "about") && !otherSectionAdded) {
      appendNavSectionLabel(messages.otherSection);
      otherSectionAdded = true;
    }
    const button = buildNavButton(ownerDocument, definition.icon, definition.label);
    button.dataset.pageId = definition.id;
    navigationButtons.set(definition.id, button);
    navigation.append(button);
  }
  const starLink = ownerDocument.createElement("a");
  starLink.className = "settings-nav-button settings-nav-star-link";
  starLink.href = HARNESSMIX_GITHUB_REPOSITORY_URL;
  starLink.target = "_blank";
  starLink.rel = "noopener noreferrer";
  starLink.setAttribute("aria-label", messages.starOnGitHub);
  starLink.title = messages.starOnGitHub;
  starLink.append(createRendererSettingsIcon("star", 17));
  const starLabel = ownerDocument.createElement("span");
  starLabel.textContent = messages.starOnGitHub;
  starLink.append(starLabel);
  navigation.append(starLink);

  const supported = isRendererSettingsDialogSupported(dialog);
  const focusActiveNavigation = (): void => {
    navigationButtons
      .get(navigationState.activePageId)
      ?.focus({ preventScroll: true, focusVisible: false });
  };
  const finishClose = (): void => {
    disposeActivePage();
    navigationState.reset();
    const focusTarget = opener;
    opener = null;
    const closeGeneration = ++lifecycleGeneration;
    // Restore focus asynchronously; skip when a new open already took over.
    const restoreFocus = (): void => {
      if (
        !disposed &&
        closeGeneration === lifecycleGeneration &&
        !dialog.open &&
        focusTarget?.isConnected
      ) {
        focusTarget.focus();
      }
    };
    ownerDocument.defaultView?.setTimeout(restoreFocus, 0);
  };
  const onNavigationClick = (event: MouseEvent): void => {
    const clicked =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>("button[data-page-id]")
        : null;
    const pageId = clicked?.dataset.pageId;
    if (!pageId || pageId === navigationState.activePageId) return;
    activatePage(pageId);
    clicked.focus();
  };
  const onCloseClick = (): void => api.close();
  const onDialogClick = (event: MouseEvent): void => {
    if (event.target === dialog) api.close();
  };
  const onDialogClose = (): void => finishClose();
  navigation.addEventListener("click", onNavigationClick);
  closeButton.addEventListener("click", onCloseClick);
  dialog.addEventListener("click", onDialogClick);
  dialog.addEventListener("close", onDialogClose);

  const api: RendererSettingsShell = {
    root,
    dialog,
    registry: resolvedRegistry,
    supported,
    get activePageId() {
      return navigationState.activePageId;
    },
    get open() {
      return dialog.open;
    },
    openSettings(nextOpener, pageId = resolvedRegistry.defaultPageId) {
      if (disposed || !supported || !resolvedRegistry.getPage(pageId)) return false;
      lifecycleGeneration += 1;
      opener = nextOpener?.isConnected ? nextOpener : null;
      activatePage(pageId);
      try {
        if (!dialog.open) dialog.showModal();
      } catch {
        disposeActivePage();
        opener = null;
        return false;
      }
      queueMicrotask(focusActiveNavigation);
      return true;
    },
    close() {
      if (!disposed && dialog.open) dialog.close();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      opener = null;
      navigation.removeEventListener("click", onNavigationClick);
      closeButton.removeEventListener("click", onCloseClick);
      dialog.removeEventListener("click", onDialogClick);
      dialog.removeEventListener("close", onDialogClose);
      if (dialog.open) dialog.close();
      disposeActivePage();
      root.remove();
    },
  };
  return api;
}

export function installRendererSettingsShell(
  definitions?: readonly RendererSettingsPageDefinition[],
  messages: RendererSettingsMessages = DEFAULT_RENDERER_SETTINGS_MESSAGES,
  ownerDocument: Document = document,
): RendererSettingsShell {
  const registry = definitions
    ? createRendererSettingsPageRegistry(definitions)
    : createDefaultRendererSettingsRegistry(messages);
  const ownerWindow = ownerDocument.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  if (ownerWindow) {
    ownerWindow.__harnessmixSettingsShellV1?.dispose();
  }
  const shell = mountRendererSettingsShell(registry, ownerDocument, messages);
  if (ownerWindow) {
    ownerWindow.__harnessmixSettingsShellV1 = shell;
  }
  // Keep the window bookkeeping in sync with the shell's lifetime.
  const rawDispose = shell.dispose.bind(shell);
  shell.dispose = () => {
    rawDispose();
    if (ownerWindow && ownerWindow.__harnessmixSettingsShellV1 === shell) {
      delete ownerWindow.__harnessmixSettingsShellV1;
    }
  };
  return shell;
}
