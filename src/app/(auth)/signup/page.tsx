import { connection } from "next/server";
import { isOwnerSignupEnabled } from "@/lib/auth/owner-signup";
import SignupForm from "./signup-form";

export default async function SignupPage() {
  await connection();
  return <SignupForm ownerSignupEnabled={isOwnerSignupEnabled()} />;
}
