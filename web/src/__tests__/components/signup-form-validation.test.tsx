import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const signUp = vi.fn();
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signUp } }) }));
import { SignupForm } from "@/app/auth/signup/signup-form";

afterEach(() => {
  cleanup();
  signUp.mockReset();
});

describe("signup form empty submit", () => {
  it("shows an inline message for every empty required field and focuses the first", () => {
    render(<SignupForm githubEnabled={false} />);
    // Clicking the submit button runs the browser's constraint validation first,
    // so this fails if native `required` swallows the submit.
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    const email = screen.getByLabelText("Email");
    const password = screen.getByLabelText("Password");
    const confirm = screen.getByLabelText("Confirm password");

    expect(screen.getByText(/Email is required/)).toBeTruthy();
    expect(screen.getByText(/Password needs/)).toBeTruthy();
    expect(screen.getByText(/Confirm your password/)).toBeTruthy();

    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(password.getAttribute("aria-invalid")).toBe("true");
    expect(confirm.getAttribute("aria-invalid")).toBe("true");
    expect(email.getAttribute("aria-describedby")).toBe("email-error");
    expect(password.getAttribute("aria-describedby")).toBe("password-error");
    expect(confirm.getAttribute("aria-describedby")).toBe("confirm-error");
    expect(document.activeElement).toBe(email);
    expect(signUp).not.toHaveBeenCalled();
  });
});
