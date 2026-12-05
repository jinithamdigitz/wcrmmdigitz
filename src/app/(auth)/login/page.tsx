import { connection } from "next/server";
import { isOwnerSignupEnabled } from "@/lib/auth/owner-signup";
import LoginForm from "./login-form";

export default async function LoginPage() {
  await connection();
  return <LoginForm ownerSignupEnabled={isOwnerSignupEnabled()} />;
}
