import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/i18n";
import OtpCodeInput from "./OtpCodeInput";

function Harness({ onComplete }: { onComplete: (c: string) => void }) {
  const [v, setV] = useState("");
  return (
    <>
      <OtpCodeInput value={v} onChange={setV} onComplete={onComplete} label="Código" />
      <output>{v}</output>
    </>
  );
}
const box = (i: number) => screen.getByLabelText(`Dígito ${i} de 6`);

describe("OtpCodeInput", () => {
  it("auto-advances, ignores letters, completes once", async () => {
    const done = vi.fn();
    render(<Harness onComplete={done} />);
    expect(box(1)).toHaveFocus();
    await userEvent.keyboard("1a2b3456");
    expect(document.querySelector("output")!.textContent).toBe("123456");
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith("123456");
  });
  it("backspace clears and moves back; arrows move; paste with spaces/dashes", async () => {
    const done = vi.fn();
    render(<Harness onComplete={done} />);
    await userEvent.keyboard("12");
    await userEvent.keyboard("{Backspace}");
    expect(document.querySelector("output")!.textContent).toBe("1");
    expect(box(2)).toHaveFocus();
    await userEvent.keyboard("{Backspace}");
    expect(box(1)).toHaveFocus();
    expect(document.querySelector("output")!.textContent).toBe("");
    await userEvent.keyboard("{ArrowRight}");
    expect(box(2)).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(box(1)).toHaveFocus();
    await userEvent.paste("98-76 54");
    expect(document.querySelector("output")!.textContent).toBe("987654");
    expect(done).toHaveBeenCalledWith("987654");
  });
  it("one-time-code autofill dumps the whole code into one box", async () => {
    const done = vi.fn();
    render(<Harness onComplete={done} />);
    await userEvent.type(box(1), "246810", { initialSelectionStart: 0 });
    expect(done).toHaveBeenCalledWith("246810");
  });
  it("disabled while verifying", () => {
    render(<OtpCodeInput value="" onChange={vi.fn()} verifying label="Código" />);
    expect(box(1)).toBeDisabled();
    expect(screen.getByText("Verificando…")).toBeInTheDocument();
  });
});
