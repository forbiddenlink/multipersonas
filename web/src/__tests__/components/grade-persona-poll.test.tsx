import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GradePersonaPoll } from "@/components/grade-persona-poll";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("stops polling at the server deadline and offers a manual refresh", () => {
  vi.useFakeTimers();
  render(<GradePersonaPoll remainingMs={13_000} />);
  expect(screen.getByRole("status")).toHaveTextContent(/AI visitor is exploring/);

  act(() => vi.advanceTimersByTime(13_000));
  expect(screen.getByRole("status")).toHaveTextContent(/did not return a result/);
  expect(router.refresh).toHaveBeenCalledTimes(3);

  act(() => vi.advanceTimersByTime(30_000));
  expect(router.refresh).toHaveBeenCalledTimes(3);

  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(router.refresh).toHaveBeenCalledTimes(4);
});
