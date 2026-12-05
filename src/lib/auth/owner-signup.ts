export function isOwnerSignupEnabled(): boolean {
  return process.env.OWNER_SIGNUP_ENABLED === "true";
}
