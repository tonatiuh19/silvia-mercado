import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useStepScroll } from "./useStepScroll";

/** A wizard whose top sits `top` px from the viewport (or its scroll panel). */
function Wizard({ top = -600, startKey = 0 as number | null }: { top?: number; startKey?: number | null }) {
  const [step, setStep] = useState<number | null>(startKey);
  const ref = useStepScroll<HTMLDivElement>(step);
  return (
    <div
      ref={(el) => {
        (ref as { current: HTMLDivElement | null }).current = el;
        if (el) el.getBoundingClientRect = () => ({ top, bottom: top + 500, left: 0, right: 0, width: 0, height: 500, x: 0, y: top, toJSON: () => ({}) });
      }}
    >
      <h2 data-step-title>Paso {String(step)}</h2>
      <button onClick={() => setStep((s) => (s ?? 0) + 1)}>Siguiente</button>
      <button onClick={() => setStep(0)}>Cargado</button>
    </div>
  );
}

let scrollTo: ReturnType<typeof vi.fn>;
const motion = (reduce: boolean) =>
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));

beforeEach(() => {
  scrollTo = vi.fn();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  Object.defineProperty(window, "scrollY", { value: 1400, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });
  motion(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("useStepScroll", () => {
  it("never scrolls on first render (landing on the page)", () => {
    render(<Wizard />);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("next step: smooth scroll to the wizard's top, below the sticky header, and focus the step title", () => {
    const header = document.createElement("header");
    header.className = "site-header";
    Object.defineProperty(header, "offsetHeight", { value: 80 });
    document.body.appendChild(header);
    render(<Wizard top={-600} />);
    fireEvent.click(screen.getByText("Siguiente"));
    // 1400 (current) − 600 (wizard above) − 80 (header) − 16 (gap)
    expect(scrollTo).toHaveBeenCalledWith({ top: 704, behavior: "smooth" });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Paso 1" }));
    expect(screen.getByRole("heading")).toHaveAttribute("tabindex", "-1");
  });

  it("wizard top already comfortably visible: no scroll, just focus", () => {
    render(<Wizard top={60} />);
    fireEvent.click(screen.getByText("Siguiente"));
    expect(scrollTo).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("heading"));
  });

  it("wizard far down the screen also scrolls (brings it up)", () => {
    render(<Wizard top={700} />);
    fireEvent.click(screen.getByText("Siguiente"));
    expect(scrollTo).toHaveBeenCalledWith({ top: 1400 + 700 - 16, behavior: "smooth" });
  });

  it("reduced motion: jumps instead of animating", () => {
    motion(true);
    render(<Wizard />);
    fireEvent.click(screen.getByText("Siguiente"));
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "auto" }));
  });

  it("inside a scrolling panel (account / admin portal) it scrolls the panel, not the window", () => {
    const panel = document.createElement("main");
    panel.style.overflowY = "auto";
    Object.defineProperty(panel, "scrollHeight", { value: 3000 });
    Object.defineProperty(panel, "clientHeight", { value: 800 });
    panel.scrollTop = 900;
    panel.getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 0, width: 0, height: 800, x: 0, y: 0, toJSON: () => ({}) });
    const panelScroll = vi.fn();
    panel.scrollTo = panelScroll as unknown as typeof panel.scrollTo;
    document.body.appendChild(panel);
    render(<Wizard top={-400} />, { container: panel.appendChild(document.createElement("div")) });
    fireEvent.click(screen.getByText("Siguiente"));
    expect(panelScroll).toHaveBeenCalledWith({ top: 900 - 400 - 16, behavior: "smooth" });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("while data is loading (key null) nothing happens; the first real key doesn't scroll either", () => {
    render(<Wizard startKey={null} />);
    fireEvent.click(screen.getByText("Cargado"));
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Siguiente"));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});
