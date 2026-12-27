import { notFound } from "next/navigation";
import { PasswordVisibilityTestHarness } from "@/features/auth/password-visibility-test-harness";

export default function PasswordVisibilityTestPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <PasswordVisibilityTestHarness />;
}
