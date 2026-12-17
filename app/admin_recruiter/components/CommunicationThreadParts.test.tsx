// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EmailComposeForm } from "./CommunicationThreadParts";
const base = { toName: "QA worker", subject: "QA subject", body: "QA body", sending: false, sendError: null, sendSuccess: null, composeReady: true, editableTo: true, onSubjectChange: vi.fn(), onBodyChange: vi.fn(), onToEmailChange: vi.fn() };
it.each(["not-an-email", "qa@", "qa@localhost", "qa@@brasshr.com"])("blocks malformed recipient %s before sending", email => {
  const send = vi.fn();
  render(<EmailComposeForm {...base} toEmail={email} onSend={send} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid recipient email.");
  const button = screen.getByRole("button", { name: "Send", exact: true });
  expect(button).toBeDisabled(); fireEvent.click(button); expect(send).not.toHaveBeenCalled();
});
it("allows a valid recipient and clears the inline error after correction", () => {
  const send = vi.fn();
  const { rerender } = render(<EmailComposeForm {...base} toEmail="not-an-email" onSend={send} />);
  rerender(<EmailComposeForm {...base} toEmail="qa+test@brasshr.com" onSend={send} />);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
});
it("continues blocking reserved example recipients", () => {
  render(<EmailComposeForm {...base} toEmail="qa@example.com" onSend={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("reserved example domain");
});
