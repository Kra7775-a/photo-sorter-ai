/// <reference lib="dom" />
import { describe, expect, test } from "bun:test";

import { setupComponentTest } from "../ui/component-test";
import { moveReviewFocus } from "./keyboard";

await setupComponentTest();
document.addEventListener("keydown", moveReviewFocus);

function at(rows: HTMLButtonElement[], index: number): HTMLButtonElement {
  return rows[index];
}

function makeRows(tops: number[]): HTMLButtonElement[] {
  document.body.replaceChildren();

  return tops.map((top, index) => {
    const button = document.createElement("button");
    button.dataset.reviewRow = "";
    button.textContent = `row ${index}`;
    Object.defineProperty(button, "offsetTop", { value: top, configurable: true });
    document.body.append(button);
    return button;
  });
}

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

function active(): Element {
  const element = document.activeElement;
  if (element === null) {
    throw new Error("No focused element");
  }
  return element;
}

function focused(): string | null {
  return active().textContent;
}

describe("moveReviewFocus", () => {
  test("moves left and right between visible rows", () => {
    const rows = makeRows([0, 0, 0]);
    at(rows, 0).focus();

    expect(press(at(rows, 0), "ArrowRight").defaultPrevented).toBe(true);
    expect(focused()).toBe("row 1");
    press(active(), "ArrowRight");
    expect(focused()).toBe("row 2");
    press(active(), "ArrowLeft");
    expect(focused()).toBe("row 1");
  });

  test("moves up and down by the columns sharing the focused row's top", () => {
    const rows = makeRows([0, 0, 100, 100]);
    at(rows, 1).focus();

    press(at(rows, 1), "ArrowDown");
    expect(focused()).toBe("row 3");
    press(active(), "ArrowUp");
    expect(focused()).toBe("row 1");
  });

  test("skips rows that are not visible", () => {
    const rows = makeRows([0, 0, 0]);
    Object.defineProperty(at(rows, 1), "getClientRects", { value: () => [], configurable: true });
    at(rows, 0).focus();

    press(at(rows, 0), "ArrowRight");
    expect(focused()).toBe("row 2");
  });

  test("leaves form controls, dialogs and other keys alone", () => {
    const rows = makeRows([0]);
    at(rows, 0).focus();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const dialogButton = document.createElement("button");
    dialog.append(dialogButton);
    document.body.append(dialog);

    for (const selector of ["input", "select", "textarea"]) {
      const control = document.createElement(selector);
      document.body.append(control);
      expect(press(control, "ArrowRight").defaultPrevented).toBe(false);
      expect(focused()).toBe("row 0");
    }
    expect(press(dialogButton, "ArrowDown").defaultPrevented).toBe(false);
    expect(focused()).toBe("row 0");
    expect(press(at(rows, 0), "Enter").defaultPrevented).toBe(false);
    expect(press(at(rows, 0), " ").defaultPrevented).toBe(false);
    expect(press(at(rows, 0), "ArrowRight", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press(at(rows, 0), "ArrowRight", { altKey: true }).defaultPrevented).toBe(false);
    expect(press(at(rows, 0), "ArrowRight", { metaKey: true }).defaultPrevented).toBe(false);
    expect(press(document, "ArrowRight").defaultPrevented).toBe(false);
    const plain = document.createElement("button");
    document.body.append(plain);
    expect(press(plain, "ArrowRight").defaultPrevented).toBe(false);
    expect(focused()).toBe("row 0");
  });

  test("ignores a focused row that is not in the visible row list", () => {
    const rows = makeRows([0, 0]);
    const hidden = document.createElement("button");
    hidden.dataset.reviewRow = "";
    Object.defineProperty(hidden, "getClientRects", { value: () => [], configurable: true });
    document.body.append(hidden);
    at(rows, 0).focus();

    expect(press(hidden, "ArrowRight").defaultPrevented).toBe(false);
    expect(focused()).toBe("row 0");
  });

  test("vertical movement uses the count of rows sharing the focused top", () => {
    const rows = makeRows([0, 100, 200]);
    at(rows, 0).focus();

    press(at(rows, 0), "ArrowDown");
    expect(focused()).toBe("row 1");
  });

  test("does nothing at the ends of the row list", () => {
    const rows = makeRows([0, 0]);
    at(rows, 0).focus();

    expect(press(at(rows, 0), "ArrowLeft").defaultPrevented).toBe(false);
    at(rows, 1).focus();
    expect(press(at(rows, 1), "ArrowRight").defaultPrevented).toBe(false);
    expect(focused()).toBe("row 1");
  });
});
