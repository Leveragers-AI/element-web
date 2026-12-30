/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    buildPresentation,
    parseZipLazyMedia,
    type PresentationData,
    RECOMMENDED_ZIP_LIMITS,
    renderSlide,
    type SlideHandle,
} from "@aiden0z/pptx-renderer";

import { type PdfZoomDirection, parsePdfHostMessage } from "../pdf/protocol";
import { type PptxUsercontentMessage } from "./protocol";

/**
 * Draws a PowerPoint deck inside the usercontent iframe (Leveragers), the same way as the PDF viewer: the
 * app sends the file over a private channel and gets page numbers back. The deck is not trusted. The page
 * has an opaque origin and no network, and no script can start in it once this one has.
 */

/** Applied from script once the bundle has loaded, for the reason given in `pdfUsercontent.ts`. */
const CONTENT_SECURITY_POLICY = [
    "default-src 'none'",
    "script-src 'none'",
    "style-src 'unsafe-inline'",
    "img-src blob: data:",
    "font-src blob: data:",
    "media-src blob:",
    "connect-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
].join("; ");

/** Sizes once unzipped. Larger than the library's own for one entry: a deck can hold a video. */
const ZIP_LIMITS = {
    ...RECOMMENDED_ZIP_LIMITS,
    maxEntryUncompressedBytes: 64 * 1024 * 1024,
    maxTotalUncompressedBytes: 300 * 1024 * 1024,
    maxMediaBytes: 300 * 1024 * 1024,
};

/** Space around the slides; the same value as in `index.pcss`. */
const MARGIN = 16;
const MIN_SCALE = 0.1;
const MAX_SCALE = 4;
const ZOOM_STEP = 1.25;
/** Pixels per wheel unit for each `WheelEvent.deltaMode`: pixel, line, page. */
const WHEEL_DELTA_SCALES = [1, 32, 400];
const WHEEL_ZOOM_SENSITIVITY = 0.0022;

/** What the library writes, in English, where it cannot draw something. */
const PLACEHOLDER =
    /^(Image not found|Missing image reference|No image data|Chart not found|Chart render error|Render Error|Group child error|Unsupported format: .*)$/;

const GENERIC_FONT = /(^|,\s*)(serif|sans-serif|monospace|cursive|fantasy|system-ui)\s*$/i;
const SERIF_FONT = /serif|times|georgia|garamond|cambria|baskerville|palatino|bodoni|didot|playfair|merriweather|lora/i;
const MONOSPACE_FONT = /mono|courier|consolas|menlo/i;

/** The font list with a fallback of the same kind, or the browser falls back to Times for all of them. */
export function withFallbackFont(fontFamily: string): string {
    if (!fontFamily || GENERIC_FONT.test(fontFamily)) return fontFamily;
    if (MONOSPACE_FONT.test(fontFamily)) return `${fontFamily}, monospace`;
    if (SERIF_FONT.test(fontFamily) && !/sans/i.test(fontFamily)) return `${fontFamily}, Georgia, serif`;
    return `${fontFamily}, Arial, Helvetica, sans-serif`;
}

/**
 * Go over what the library drew: fonts get a fallback, and its English placeholders become a plain grey
 * box. Returns whether there was a placeholder, in other words whether something is missing.
 */
export function tidySlide(slide: HTMLElement): boolean {
    let missing = false;
    for (const element of slide.querySelectorAll<HTMLElement>("[style]")) {
        const { fontFamily } = element.style;
        if (fontFamily) element.style.fontFamily = withFallbackFont(fontFamily);

        // The library's placeholders are the only dashed boxes with this text directly inside.
        if (!element.style.border.includes("dashed") || !element.textContent) continue;
        const texts = [element.textContent, ...Array.from(element.children, (child) => child.textContent ?? "")];
        if (!texts.some((text) => PLACEHOLDER.test(text.trim()))) continue;
        missing = true;
        element.replaceChildren();
        element.removeAttribute("title");
        element.style.border = "1px dashed #c4c9d1";
        element.style.backgroundColor = "#f3f4f6";
    }
    return missing;
}

/** The scale at which one whole slide fits the panel. */
export function fitScale(slide: { width: number; height: number }, panel: { width: number; height: number }): number {
    const scale = Math.min((panel.width - 2 * MARGIN) / slide.width, (panel.height - 2 * MARGIN) / slide.height);
    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

interface PieSeries {
    type?: string;
    center?: [string | number, string | number];
    radius?: string | number | [string | number, string | number];
}

/** What is used here of an ECharts chart: the library that draws them is not a dependency of ours. */
interface Chart {
    getWidth(): number;
    getHeight(): number;
    getOption(): {
        title?: { text?: string; top?: unknown; textStyle?: { fontSize?: number } }[];
        series?: PieSeries[];
    };
    setOption(option: { animation?: boolean; tooltip?: { show: boolean }; series?: PieSeries[] }): void;
}

/** A length of ECharts in pixels: a number, or a percentage of `whole`. */
function toPixels(length: string | number | undefined, whole: number): number {
    if (typeof length === "number") return length;
    return length?.endsWith("%") ? (Number.parseFloat(length) / 100) * whole : Number.NaN;
}

/** Pies and rings below the chart's title: the library centres them as if there were none, and the title covers them. */
export function piesBelowTitle(chart: Pick<Chart, "getWidth" | "getHeight" | "getOption">): PieSeries[] | undefined {
    const { title, series } = chart.getOption();
    const text = title?.[0]?.text?.trim();
    if (!text || !series?.length || series.some(({ type }) => type !== "pie")) return;

    const height = chart.getHeight();
    const half = Math.min(chart.getWidth(), height) / 2;
    const top = toPixels(title?.[0].top as string | number | undefined, height) || 5;
    const titleBottom = top + (title?.[0].textStyle?.fontSize ?? 18) * 1.3 * text.split("\n").length + 6;

    const circles = series.map(({ center, radius }) => ({
        x: center?.[0] ?? "50%",
        y: toPixels(center?.[1], height),
        radii: (Array.isArray(radius) ? radius : [0, radius]).map((value) => toPixels(value, half)),
    }));
    if (circles.some(({ y, radii }) => !Number.isFinite(y) || radii.some((radius) => !Number.isFinite(radius)))) return;

    const outer = Math.max(...circles.map(({ radii }) => radii[1]));
    const { y } = circles[0];
    const room = (y + outer - titleBottom) / 2;
    if (room >= outer || room < outer / 3) return;
    return circles.map(({ x, radii }) => ({
        center: [x, titleBottom + room],
        radius: [(radii[0] * room) / outer, (radii[1] * room) / outer],
    }));
}

/** The charts of a slide, in their final state at once: a slide is drawn again each time it scrolls into view. */
export class StillCharts extends Set<Chart> {
    public add(chart: Chart): this {
        // The library writes the name of a series into its tooltips as HTML: a deck could send the frame to another site.
        chart.setOption({ animation: false, tooltip: { show: false } });
        const series = piesBelowTitle(chart);
        if (series) chart.setOption({ series });
        return super.add(chart);
    }
}

interface Deck {
    goToPage(page: number): void;
    zoom(direction: PdfZoomDirection): void;
    dispose(): void;
}

function showDeck(
    presentation: PresentationData,
    container: HTMLElement,
    list: HTMLElement,
    post: (message: PptxUsercontentMessage) => void,
): Deck {
    const document = container.ownerDocument;
    const count = presentation.slides.length;
    const listeners = new AbortController();
    const { signal } = listeners;

    let scale = 0;
    let isFitted = true;
    let currentPage = 1;
    let isPartial = false;

    const reportPartial = (): void => {
        if (isPartial) return;
        isPartial = true;
        post({ type: "partial" });
    };

    list.style.setProperty("--slide-width", String(presentation.width));
    list.style.setProperty("--slide-height", String(presentation.height));
    const pages = presentation.slides.map((_, index) => {
        const page = document.createElement("div");
        page.className = "slide";
        page.setAttribute("role", "group");
        page.setAttribute("aria-label", `${index + 1} / ${count}`);
        return page;
    });
    list.replaceChildren(...pages);

    const setCurrentPage = (page: number): void => {
        if (page === currentPage) return;
        currentPage = page;
        post({ type: "page", page });
    };

    const goToPage = (page: number): void => {
        const target = pages[page - 1];
        if (!target) return;
        container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top - MARGIN;
        setCurrentPage(page);
    };

    // Only the slides near the view are drawn.
    const drawn = new Map<Element, SlideHandle>();
    const draw = (page: HTMLDivElement): void => {
        if (drawn.has(page)) return;
        try {
            const handle = renderSlide(presentation, presentation.slides[pages.indexOf(page)], {
                externalMedia: "block",
                onNodeError: reportPartial,
                onNavigate: ({ slideIndex, url }) => {
                    if (slideIndex !== undefined) goToPage(slideIndex + 1);
                    else if (url && /^(https?|mailto):/i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
                },
                chartInstances: new StillCharts() as never,
            });
            drawn.set(page, handle);
            page.replaceChildren(handle.element);
            const tidy = (): void => {
                if (tidySlide(handle.element)) reportPartial();
            };
            tidy();
            // Some images arrive later.
            handle.ready.then(tidy).catch(reportPartial);
        } catch {
            reportPartial();
        }
    };
    const erase = (page: Element): void => {
        drawn.get(page)?.dispose();
        drawn.delete(page);
        page.replaceChildren();
    };
    const observer = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                if (entry.isIntersecting) draw(entry.target as HTMLDivElement);
                else erase(entry.target);
            }
        },
        { root: container, rootMargin: "100% 0px" },
    );

    /** The slide that shows the most. When several are whole, the current one stays, or else the first. */
    const updateCurrentPage = (): void => {
        const view = container.getBoundingClientRect();
        const visible = pages.map((page) => {
            const { top, bottom } = page.getBoundingClientRect();
            return Math.min(bottom, view.bottom) - Math.max(top, view.top);
        });
        const most = Math.max(...visible) - 1;
        if (visible[currentPage - 1] < most) setCurrentPage(visible.findIndex((height) => height >= most) + 1);
    };

    /** Change the scale without moving what is at `point` (the middle of the view by default). */
    const setScale = (next: number, point?: { x: number; y: number }): void => {
        next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
        if (next === scale) return;
        const view = container.getBoundingClientRect();
        const { x, y } = point ?? { x: view.left + view.width / 2, y: view.top + view.height / 2 };
        const page =
            pages.find((candidate) => candidate.getBoundingClientRect().bottom + MARGIN > y) ?? pages[count - 1];
        const before = page.getBoundingClientRect();
        scale = next;
        list.style.setProperty("--scale", String(scale));
        const after = page.getBoundingClientRect();
        if (before.width > 0) {
            container.scrollLeft += after.left + ((x - before.left) / before.width) * after.width - x;
            container.scrollTop += after.top + ((y - before.top) / before.height) * after.height - y;
        }
        post({ type: "scale", scale: scale * 100 });
    };

    const fit = (): number => fitScale(presentation, { width: container.clientWidth, height: container.clientHeight });

    const resize = (): void => {
        if (!isFitted) return;
        // The slide being read stays in place, whatever its new size.
        const page = currentPage;
        setScale(fit());
        goToPage(page);
        updateCurrentPage();
    };

    container.addEventListener("scroll", updateCurrentPage, { passive: true, signal });
    container.addEventListener(
        "wheel",
        (event) => {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            const delta = (event.deltaY || event.deltaX) * (WHEEL_DELTA_SCALES[event.deltaMode] ?? 1);
            if (delta === 0) return;
            isFitted = false;
            setScale(scale * Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY), { x: event.clientX, y: event.clientY });
        },
        { passive: false, signal },
    );

    setScale(fit());
    pages.forEach((page) => observer.observe(page));
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    post({ type: "loaded", pageCount: count, page: 1 });

    return {
        goToPage,
        zoom(direction): void {
            const next = direction === "in" ? scale * ZOOM_STEP : scale / ZOOM_STEP;
            const fitted = fit();
            // With a margin, for rounding.
            const past = direction === "in" ? next >= fitted * 0.99 : next <= fitted * 1.01;
            // Going past the fitted size stops there: it is the only way back to it.
            isFitted = !isFitted && past && (direction === "in" ? scale < fitted : scale > fitted);
            setScale(isFitted ? fitted : next);
        },
        dispose(): void {
            listeners.abort();
            observer.disconnect();
            resizeObserver.disconnect();
            pages.forEach(erase);
        },
    };
}

/** Lock the iframe down, then wait for the app to send a deck. */
export function startPptxUsercontent(win: Window = window): void {
    const { document } = win;
    const meta = document.createElement("meta");
    meta.httpEquiv = "Content-Security-Policy";
    meta.content = CONTENT_SECURITY_POLICY;
    document.head.append(meta);

    // Opened directly rather than embedded.
    if (win.parent === win) return;

    const container = document.getElementById("container");
    const list = document.getElementById("deck");
    if (!container || !list) throw new Error("PowerPoint usercontent markup is missing");

    // A private channel: the app gets one end, and everything after `ready` travels over it.
    const { port1: port, port2 } = new MessageChannel();
    const post = (message: PptxUsercontentMessage): void => port.postMessage(message);

    let isLoading = false;
    let deck: Deck | undefined;
    const load = async (data: ArrayBuffer): Promise<void> => {
        const files = await parseZipLazyMedia(data, ZIP_LIMITS);
        const presentation = buildPresentation(files, { lazySlides: true });
        if (presentation.slides.length === 0) throw new Error("The deck has no slide");
        deck = showDeck(presentation, container, list, post);
    };

    port.onmessage = (event: MessageEvent): void => {
        const message = parsePdfHostMessage(event.data);
        switch (message?.type) {
            case "load":
                if (isLoading) return;
                isLoading = true;
                load(message.data).catch((error: unknown) => {
                    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
                });
                break;
            case "go_to_page":
                deck?.goToPage(message.page);
                break;
            case "zoom":
                deck?.zoom(message.direction);
                break;
        }
    };

    win.addEventListener("pagehide", () => {
        deck?.dispose();
        port.close();
    });

    // Leveragers: the app leaves full screen with it.
    win.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !event.defaultPrevented) post({ type: "escape" });
    });

    // Only the origin this page was served by may receive the port.
    const ready: PptxUsercontentMessage = { type: "ready" };
    win.parent.postMessage(ready, win.location.origin, [port2]);
}
